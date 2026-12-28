"""FK1 (istem 58, 05-12) — SABİT DÜZLEM kipinde AYAR GÜDÜMLÜ fantom + tümör tespiti.

NEDEN (FK1 c, FK0 kaydı 238 kare — ÖLÇÜLDÜ): sahibin tezgâh fantomu (krem silikon, kedi başı biçimli 128 × 73 × 30 mm, üst yüzde 3 düz
mavi dolgu tümör Ø 12–16 mm, aralar 38–58 mm) hocanın v2'sinin varsayımlarına uymuyor: tümörlerde siyah çekirdek YOK (core_frac 0) →
`_merge_cluster` ikinci / üçüncü tümörü kümeye katmıyor, düşük kontrast yedeği `_largest` ile tek bileşen tutuyor → "fantom" = tek
tümörün çevresi (~21 × 20 mm); v1 HSV yedeği ise gövdeyi halka / zeminle birleştiriyor (246 × 202 mm, P1'de 306 × 270). Sonuç: P1 / P2
durağan karelerin HİÇBİRİNDE hedef yok (`fantom_boyu_farkli`) — fantom AI Pro akışı bu fantomda hiç çalışmıyordu.

YÖNTEM (yalnız sabit düzlem kalibrasyonu + fantom ayarı varken; ArUco / halka kipi ve hocanın yapılı v2 sonucu DEĞİŞMEZ):
  1. Lacivert / mavi maske (hocanın `navy_mask` eşikleri) → bileşenler (hocanın `_cluster_candidates`'ı: ince / uzun şerit elenir).
  2. Tümör adayı = KOMPAKT (≥ `KOMPAKTLIK_EN_AZ`) ve üst yüz düzleminde eşdeğer çapı `TUMOR_CAP_MM` aralığında olan bileşen (ölçek
     piksel değil MİLİMETRE — kalibrasyonun düzlem haritasından, tümörün kendi yerinde).
  3. Küme = en yüksek skorlu adaydan fantomun ayardaki UZUN KENARI kadar uzaktaki adaylar (bir fantomun tümörleri birbirine fantom
     boyundan uzak olamaz).
  4. Gövde = kümeden tohumlanan GrabCut (FK0 `fantom_olcu.grabcut_fantom` yöntemi, mm ölçekli): küme kesin ön plan, küme zarfı
     `ZARF_PAYI_MM` olası ön plan, zarfın uzun kenarın yarısı kadar dışı olası arka plan, ötesi kesin arka plan.
Kararı yine hattın denetimleri verir (DEĞİŞMEDİ): tümörler gövdeden koyu (`fantom_degil`), gövde boyu ayara ±%20 (`fantom_boyu_farkli`),
kör bölge, sabit sahne. Boş kabinde tek mavi leke (etiket rakamı) gövde boyunu tutturamaz → hedef YOK (fail-closed).
"""

from __future__ import annotations

import cv2
import numpy as np

from .color_segment import HEALTHY, TUMOR
from .tumor_detect import (
    TumorDetectCfg,
    TumorDetectResult,
    _cluster_candidates,
    _fill_holes,
    _phantom_detection,
    _region,
    core_mask,
    navy_mask,
)

#: Tümör adayının dışbükey zarfa oranı (hocanın adaylarında ölçüldü: tümörler 0,93–0,97; etiket rakamları / kablo 0,54–0,70).
KOMPAKTLIK_EN_AZ = 0.85
#: Üst yüz düzleminde tümör eşdeğer çapı (mm): FK0 tümörleri 11,6–15,6 mm; hocanın fantomu ~10–20 mm.
TUMOR_CAP_MM = (5.0, 30.0)
#: Küme zarfının OLASI ön plan payı (mm). FK1 taraması (FK0 kaydı 31 kare, 8 / 20 / 32 mm): 8 → P1 gövdesi eksik (sol kanat), 32 → zemin / gölge katılır; 20 en iyisi (açma 2 mm ile).
ZARF_PAYI_MM = 20.0
#: Gövde maskesinin açma yarıçapı (mm): kablo / gölge şeridi koparılır.
ACMA_MM = 2.0
#: GrabCut'ın çalıştığı en büyük ROI kenarı (px; hız — hocanın `_grabcut_phantom`'ı 400).
GRABCUT_KENAR_PX = 480
GRABCUT_YINELEME = 6
#: Y782: KISA olcumde (yavas bilgisayar, AI Pro surusu) gövde kabaca bulunur — tümör konumu GrabCut'tan GELMEZ (küme maskesinden), gövde
#: yalnız denetimlere (boy ±%20, koyuluk) girer. Ölçüm: `DENETIM\SURUM-244.md` DS4.
KISA_GRABCUT_KENAR_PX = 240
KISA_GRABCUT_YINELEME = 3
GRABCUT_TOHUM = 0
#: GrabCut renk uzayı: Lab, parlaklık × `PARLAKLIK_AGIRLIGI`, renk (a*, b*) × `RENK_AGIRLIGI` — krem silikon gri zeminden RENKLE (b*
#: 7–9 ↔ 2–3, FK1 ölçümü), gölgeden PARLAKLIKLA ayrılır. FK1 taraması (31 kare): BGR → P2 5 / 12, Lab 0,5 / 3 → 11 / 12 ve P1 10 / 10.
PARLAKLIK_AGIRLIGI = 0.5
RENK_AGIRLIGI = 3.0


def _renk_agirlikli(bgr):
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    lab[..., 0] *= PARLAKLIK_AGIRLIGI
    lab[..., 1:] = (lab[..., 1:] - 128.0) * RENK_AGIRLIGI + 128.0
    return np.clip(lab, 0, 255).astype(np.uint8)


def yerel_mm_px(harita, px, y_mm: float, olcek: float = 1.0) -> float | None:
    """Düzeltilmiş karede `px` noktasında üst yüz düzleminin (Y = `y_mm`) ölçeği: 1 px kaç mm. Kesişim yoksa None."""
    from ...cv_ortak.sabit_duzlem import KesisimGecersiz

    x, y = float(px[0]), float(px[1])
    try:
        a = harita.kabin_noktasi((x / olcek, y / olcek), y_mm, kabin_siniri=False)
        b = harita.kabin_noktasi(((x + 20.0) / olcek, y / olcek), y_mm, kabin_siniri=False)
        c = harita.kabin_noktasi((x / olcek, (y + 20.0) / olcek), y_mm, kabin_siniri=False)
    except KesisimGecersiz:
        return None
    mm = 0.5 * (float(np.linalg.norm(b - a)) + float(np.linalg.norm(c - a))) / 20.0
    return mm if np.isfinite(mm) and mm > 0 else None


def _govde(img, kume, zarf_pay_px: float, dis_pay_px: float, acma_px: float, kisa: bool = False):
    """Kümeden tohumlanan GrabCut (ROI + küçültme) → gövde maskesi (tam kare boyutu) ya da None."""
    h, w = kume.shape
    ys, xs = np.nonzero(kume)
    pad = int(np.ceil(dis_pay_px)) + 4
    rx0, ry0 = max(0, int(xs.min()) - pad), max(0, int(ys.min()) - pad)
    rx1, ry1 = min(w, int(xs.max()) + pad + 1), min(h, int(ys.max()) + pad + 1)
    roi = _renk_agirlikli(img[ry0:ry1, rx0:rx1])
    s = min(1.0, (KISA_GRABCUT_KENAR_PX if kisa else GRABCUT_KENAR_PX) / float(max(roi.shape[:2])))
    roi_s = cv2.resize(roi, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    kume_s = cv2.resize(kume[ry0:ry1, rx0:rx1], (roi_s.shape[1], roi_s.shape[0]), interpolation=cv2.INTER_NEAREST)
    if not kume_s.any():  # küçültmede küme kayboldu (çok küçük leke, çok büyük ROI) → gövde kurulamaz
        return None
    zarf = np.zeros_like(kume_s)
    cv2.fillConvexPoly(zarf, cv2.convexHull(cv2.findNonZero(kume_s)), 255)
    gm = np.full(roi_s.shape[:2], cv2.GC_BGD, np.uint8)
    gm[cv2.dilate(zarf, _daire(dis_pay_px * s)) > 0] = cv2.GC_PR_BGD
    gm[cv2.dilate(zarf, _daire(zarf_pay_px * s)) > 0] = cv2.GC_PR_FGD
    gm[kume_s > 0] = cv2.GC_FGD
    bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
    cv2.setRNGSeed(GRABCUT_TOHUM)  # GrabCut'ın GMM başlangıcı OpenCV RNG'sine bağlı → aynı karede AYNI sonuç (ölçüldü: tohumsuz ±%5 boy)
    try:
        yineleme = KISA_GRABCUT_YINELEME if kisa else GRABCUT_YINELEME
        cv2.grabCut(roi_s, gm, None, bgd, fgd, yineleme, cv2.GC_INIT_WITH_MASK)
    except cv2.error:  # arka plan örneği yok (ROI'nin tamamı olası ön plan — fantom görüntü kenarında / kare küçük) → fail-closed
        return None
    on = (((gm == cv2.GC_FGD) | (gm == cv2.GC_PR_FGD)).astype(np.uint8)) * 255
    # ince çıkıntılar (sensör kablosu, gölge şeridi) gövdeye katılmasın: açma yarıçapı mm cinsinden (kablo ~3 mm, gövde ≥ 60 mm)
    on = cv2.morphologyEx(on, cv2.MORPH_OPEN, _daire(acma_px * s))
    on[kume_s > 0] = 255  # küme gövdede KALIR (açma küçük tümörü koparmasın) → kümeyi taşıyan bileşen her zaman var
    _n, lab, _st, _ = cv2.connectedComponentsWithStats(on)
    i = int(np.bincount(lab[kume_s > 0]).argmax())  # kümeyi taşıyan bileşen (en büyüğü değil — yansıma ayrı kalsın)
    govde_s = _fill_holes((lab == i).astype(np.uint8) * 255)
    govde = np.zeros((h, w), np.uint8)
    govde[ry0:ry1, rx0:rx1] = cv2.resize(govde_s, (rx1 - rx0, ry1 - ry0), interpolation=cv2.INTER_NEAREST)
    return govde | kume


def _daire(r: float) -> np.ndarray:
    k = max(3, int(round(2 * r)) | 1)
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))


def tespit(img, harita, ust_y_mm: float, boy_mm, olcek: float = 1.0, cfg: TumorDetectCfg | None = None,
           kisa: bool = False) -> TumorDetectResult | None:
    """Ayar güdümlü tespit (modül belgesi). `img` düzeltilmiş kare, `harita` `DuzlemHaritasi`, `ust_y_mm` fantom üst yüzü (taban + kalınlık),
    `boy_mm` ayardaki (uzun, kısa) boy. Tümör kümesi bulunamazsa None (çağıran hocanın yoluna devam eder)."""
    cfg = cfg or TumorDetectCfg()
    navy = navy_mask(img, cfg)
    adaylar = []
    for c in _cluster_candidates(navy, core_mask(img, cfg), cfg):
        if c["compact"] < KOMPAKTLIK_EN_AZ:
            continue
        mm_px = yerel_mm_px(harita, c["centroid"], ust_y_mm, olcek)
        if mm_px is None:
            continue
        cap_mm = 2.0 * np.sqrt(c["area"] / np.pi) * mm_px
        if TUMOR_CAP_MM[0] <= cap_mm <= TUMOR_CAP_MM[1]:
            adaylar.append((c, mm_px, cap_mm))
    if not adaylar:
        return None
    en_iyi, mm_px, _ = max(adaylar, key=lambda a: a[0]["score"])
    uzun = float(max(boy_mm))
    bx, by = en_iyi["centroid"]
    secilen = [a for a in adaylar if np.hypot(a[0]["centroid"][0] - bx, a[0]["centroid"][1] - by) * mm_px <= uzun]
    kume = np.zeros(navy.shape, np.uint8)
    for c, _m, _d in secilen:
        kume |= c["mask"]
    govde = _govde(img, kume, ZARF_PAYI_MM / mm_px, 0.5 * uzun / mm_px, ACMA_MM / mm_px, kisa)
    if govde is None:
        return None
    tumorler = [r for r in (_region(c["mask"], TUMOR, "tumor") for c, _m, _d in secilen) if r is not None]
    saglikli = [r for r in [_region(govde & ~cv2.dilate(kume, np.ones((5, 5), np.uint8)), HEALTHY, "healthy")] if r]
    r_px = float(np.mean([d / mm_px / 2.0 for _c, _m, d in secilen]))
    return TumorDetectResult(
        True,
        phantom=_phantom_detection(govde, len(tumorler), float(en_iyi["score"])),
        tumors=tumorler,
        healthy=saglikli,
        tumor_cores_px=[r.centroid_px for r in tumorler],
        split_method="kd_ayar_gudumlu",
        cluster_score=float(en_iyi["score"]),
        n_cluster_candidates=len(adaylar),
        tumor_radius_px=round(r_px, 1),
        tumor_mask=kume,
        warnings=[f"kd_ayar_gudumlu: {len(tumorler)} tumor, sabit duzlem + fantom ayariyla bulundu (v2 yapisi yok)"],
    )

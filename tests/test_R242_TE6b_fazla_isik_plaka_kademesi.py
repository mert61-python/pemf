# -*- coding: utf-8 -*-
"""TE-6b (istem 120 R3 · Y541 + Y542, sahip 18-12) — FAZLA IŞIKTA / YANSIMADA PETRİ PLAKASI (Doğrula + AI Pro).

KÖK (ölçüldü, `DENETIM\\ZINCIR\\R242\\r3\\te6b\\`): fazla ışıkta besiyeri (pembe sıvı) DOYGUNLUĞUNU kaybeder → varsayılan sıvı maskesi plakanın
bir parçasına iner (alt sıra / bir sütun soluk) → 24 kuyu o parçaya sığdırılır → geometri kapısı (KA KP1) HAKLI olarak reddeder ve plaka
"bulunamaz" (09-12 gerçek P kareleri: kalite kapısından geçen 62 karenin 16'sı). Düzeltme: varsayılan maskeli ızgara kapıdan geçmezse pembe
eşiği adım adım gevşetilip ızgara yeniden kurulur (`plate_grid.PEMBE_KADEMESI`); kabul YALNIZ AYNI kapıdan (boyut ± %10 · açı ± 8° · skor
≥ 0,12; AI Pro'da ayrıca kuyu aralığı ölçeği) geçen ızgaradır — kapı GEVŞEMEZ. Normal ışıkta ilk kademe geçer → ek kademe koşmaz.
Kareler GERÇEK tezgâh kareleri (`tests/fikstur/ka/`, 09-12 kamera_veri; GT BENIOKU, profil çıkıntısından cm), kalibrasyon KA1 REF pozu.
DOĞRU = köşe 1 ve 3'ün GT'ye en büyük hatası ≤ 12,5 mm (KA1 ölçütü).
"""

from __future__ import annotations

import ka_fikstur_yardimci as fy
import numpy as np
import pytest

#: GT (BENIOKU — profil çıkıntısından cm; köşe 1 = ön-sol, köşe 3 = arka-sağ)
GT = {
    "06": ((20.1, 23.5), (33.1, 31.5)),
    "11": ((6.8, 22.2), (18.6, 31.2)),
    "12": ((19.0, 22.4), (32.0, 30.2)),
}
#: Gerçek P (bütün laboratuvar ışıkları) kareleri — 2.4.1 / ed2f3b73'te ikisi de geometri kapısında REDDEDİLİYORDU (kısmi dörtgen).
P_KARELER = ("06_plaka_orta_P__b_odak_150", "12_plaka_halkakenari_P__b_odak_150")
#: Plakasız gerçek P kareleri (boş kabin · peluş kedi): gevşek maske SAHTE plaka üretmemeli.
PLAKASIZ_P = ("02_bos_P__b_odak_150", "15_kedi_yan_orta_P__b_odak_150")
DOGRU_MM = 12.5


def _sd():
    from ai_hub.cv_ortak import sabit_duzlem

    return sabit_duzlem


def _gt_hatasi(kose_px, kod: str) -> float:
    sd, hm = _sd(), fy.harita("ref")
    C = np.array(
        [
            hm.kabin_noktasi(p, hm.duzlem_y_mm, duzeltilmis=True, kabin_siniri=False)[[0, 2]]
            for p in np.asarray(kose_px, float)
        ]
    )
    g1 = sd.kabin_noktasi_mm(*GT[kod][0], 0.0, hm.ext_cm)[[0, 2]]
    g3 = sd.kabin_noktasi_mm(*GT[kod][1], 0.0, hm.ext_cm)[[0, 2]]
    return float(max(np.linalg.norm(C[0] - g1), np.linalg.norm(C[2] - g3)))


def _dogrula_karesi(ad: str):
    """Doğrula yolu (`kalibrasyon_karesi`nin ızgara adımı): kare → `_kare_isle(…, geometri=True)`, kalibrasyon haritası REF."""
    from servers import kabin_kalibrasyonu as kk

    return kk._kare_isle([fy.kare(ad)], fy.intr(), _sd(), fy.harita("ref"), geometri=True)


def _hat(tmp_path):
    """AI Pro petri hattı (sabit düzlem kalibrasyonu REF, YOLO yalnız ipucu → Hough + ECC; KP1 testinin hattı)."""
    from test_KD_sabit_duzlem_kalibrasyonu import _petri

    _sd().kaydet(tmp_path, fy.kal_sozlugu("ref"))
    duz = _sd().yukle(tmp_path)
    assert duz[0] is not None, duz
    return _petri(duz, tmp_path, kamera_indeksi=0)


def _hat_koseleri(res):
    sd = _sd()
    ideal = [(c * 19.3, r * 19.3) for r in range(4) for c in range(6)]
    return sd.konum_hazirla(np.asarray(res.plate["H_img_from_plate"], float), ideal, sd.PLAKA_DIS_MM[24])["kose_px"]


# ── davranış: gerçek P karesinde DOĞRU plaka (önce-KIRMIZI: ed2f3b73'te geometri:boyut reddi) ─────────────────────────────────────
@pytest.mark.parametrize("ad", P_KARELER)
def test_KRITIK_fazla_isikta_DOGRULA_yolu_DOGRU_plakayi_bulur(ad):
    _und, konum, neden, n, red = _dogrula_karesi(ad)
    assert konum is not None and neden is None and n == 1, (ad, neden, red)
    hata = _gt_hatasi(konum["kose_px"], ad[:2])
    assert hata <= DOGRU_MM, f"{ad}: bulunan plaka GT'den {hata:.1f} mm uzak (> {DOGRU_MM}) — YANLIŞ plaka kabul edildi"


@pytest.mark.parametrize("ad", P_KARELER)
def test_KRITIK_fazla_isikta_AI_PRO_hatti_DOGRU_plakayi_bulur(tmp_path, ad):
    res, _ctx = _hat(tmp_path).process_image(fy.kare(ad))
    assert res.error != "plate_geometry" and res.plate["geometri"]["gecti"] is True, (
        ad,
        res.error,
        res.plate.get("geometri"),
    )
    hata = _gt_hatasi(_hat_koseleri(res), ad[:2])
    assert hata <= DOGRU_MM, f"{ad}: AI Pro ızgarası GT'den {hata:.1f} mm uzak (> {DOGRU_MM})"


# ── güvenlik: kapı gevşemez — plakasız karede SAHTE plaka yok, kapıdan geçmeyen ızgara kabul edilmez ─────────────────────────────
@pytest.mark.parametrize("ad", PLAKASIZ_P)
def test_KRITIK_plakasiz_P_karesinde_SAHTE_plaka_YOK_iki_yolda(tmp_path, ad):
    _und, konum, _neden, n, _red = _dogrula_karesi(ad)
    assert konum is None and n == 0, f"{ad}: plakasız karede Doğrula plaka buldu"
    res, _ctx = _hat(tmp_path).process_image(fy.kare(ad))
    assert not res.wells and not (res.plate or {}).get("geometri", {}) or not res.plate["geometri"].get("gecti"), (
        f"{ad}: plakasız karede AI Pro ızgarası kapıdan geçti ({res.error})"
    )
    assert res.success is False, (ad, res.error)


def test_KRITIK_kademe_KAPIDAN_gecmeyeni_KABUL_ETMEZ_varsayilan_sonuc_AYNEN(monkeypatch):
    """Hiçbir kademe kapıdan geçmezse VARSAYILAN eşikli sonuç (bugünkü neden / ölçü) döner; her kademe AYNI kapıya sorulur."""
    from ai_hub.inference_petri_dish.petri_cv_v2 import plate_grid

    und = fy.duzelt(fy.kare(P_KARELER[0]))
    cagri, sorulan, on_denetimler = [], [], []
    asil = plate_grid.detect_plate_wells

    def _say(*a, **k):
        cagri.append(k.get("pembe_esigi"))
        on_denetimler.append(k.get("on_denetim"))
        return asil(*a, **k)

    monkeypatch.setattr(plate_grid, "detect_plate_wells", _say)

    def _red(g):
        sorulan.append(g.pembe_kademesi)
        return False

    def _on(H, kuyu):
        return True

    g = plate_grid.detect_plate_wells_kademeli(und, 24, yolo=None, kabul=_red, on_kabul=_on)
    assert cagri == list(plate_grid.PEMBE_KADEMESI), cagri
    # ön denetim YALNIZ gevşek kademelerde: varsayılan (ilk) kademe 2.4.1 ile AYNI yoldan (süzgeçsiz) kurulur
    assert on_denetimler == [None] + [_on] * (len(plate_grid.PEMBE_KADEMESI) - 1), on_denetimler
    assert g.pembe_kademesi == 0, "kapıdan geçen yokken VARSAYILAN (ilk) kademenin sonucu dönmeli"
    varsayilan = asil(und, 24, yolo=None)
    assert (
        g.success == varsayilan.success and g.plate_quad_px == varsayilan.plate_quad_px and g.error == varsayilan.error
    )
    assert sorulan == [i for i, _e in enumerate(plate_grid.PEMBE_KADEMESI)][: len(sorulan)] and sorulan, sorulan


def test_kademe_ILK_kademe_gecerse_EK_KADEME_KOSMAZ_normal_isik_AYNEN(monkeypatch):
    from ai_hub.inference_petri_dish.petri_cv_v2 import plate_grid

    und = fy.duzelt(fy.kare(fy.DOGRU[0]))
    cagri = []
    asil = plate_grid.detect_plate_wells
    monkeypatch.setattr(plate_grid, "detect_plate_wells", lambda *a, **k: cagri.append(1) or asil(*a, **k))
    g = plate_grid.detect_plate_wells_kademeli(und, 24, yolo=None, kabul=lambda _g: True, on_kabul=lambda H, k: False)
    assert len(cagri) == 1 and g.pembe_kademesi == 0 and g.success is True


def test_esik_ve_kademe_PINLERI_varsayilan_maske_DEGISMEDI():
    """Sabit değerler (modülden okunmaz): varsayılan pembe eşiği 2.4.1 ile aynı; kademe yalnız GEVŞER (doygunluk / parlaklık azalır)."""
    import inspect

    from ai_hub.inference_petri_dish.petri_cv_v2 import plate_grid

    assert plate_grid.PEMBE_ESIGI == (35, 90)
    assert plate_grid.PEMBE_KADEMESI == ((35, 90), (25, 70), (18, 60), (12, 50))
    assert inspect.signature(plate_grid.detect_plate_wells).parameters["pembe_esigi"].default == (35, 90)
    assert inspect.signature(plate_grid.medium_mask).parameters["esik"].default == (35, 90)
    # boya (mavi / mor) eşiği kademeyle DEĞİŞMEZ: yalnız pembe kısmı gevşer
    hsv = np.zeros((1, 3, 3), np.uint8)
    hsv[0, 0] = (120, 50, 50)  # boya: geçer (her kademede)
    hsv[0, 1] = (170, 30, 100)  # soluk pembe: varsayılanda YOK, 2. kademede VAR
    hsv[0, 2] = (60, 200, 200)  # yeşil bobin: hiçbir kademede YOK
    import cv2

    bgr = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
    assert plate_grid.medium_mask(bgr)[0].tolist() == [255, 0, 0]
    assert plate_grid.medium_mask(bgr, (25, 70))[0].tolist() == [255, 255, 0]
    assert plate_grid.medium_mask(bgr, (12, 50))[0, 2] == 0


def test_KRITIK_kalibrasyonsuz_elle_akista_KADEME_YOK_yalniz_skor():
    """Haritasız (elle kalibrasyon) akışta boyut / açı denetlenemez → kademe UYGULANMAZ (yalnız skorla gevşek maske kabul edilmesin)."""
    from servers import kabin_kalibrasyonu as kk

    konum, neden, geo = kk._plaka_bul(fy.duzelt(fy.kare(P_KARELER[0])), _sd(), None, geometri=True, kademe=True)
    assert konum is None and neden == "geometri:skor" and geo["uzun_mm"] is None, (neden, geo)


# ── TE-6b ön denetim: gevşek kademe plakasız / yanlış dörtgenli karede pahalı ızgarayı KURMAZ (AI Pro tur süresi → 8 sn tolerans STOP'u) ──
# Ölçüldü (`ZINCIR/R242/r3/te6b/sonuc/sure_*.json`): ön denetimsiz kademe plakasız karede ızgarayı 4 kez kuruyordu (bu PC ortanca
# 0,7 → 3,0 sn, en kötü 5,8 → 21,9 sn); tolerans STOP'u tur sonunda denetlendiği için plaka çekilince STOP gecikirdi (KP8 / FK2p geri gelirdi).
def _pahali_adim_sayaci(monkeypatch):
    from ai_hub.inference_petri_dish.petri_cv_v2 import plate_grid

    sayac = []
    asil = plate_grid._ransac_refine
    monkeypatch.setattr(plate_grid, "_ransac_refine", lambda *a, **k: sayac.append(1) or asil(*a, **k))
    return sayac


@pytest.mark.parametrize("ad", PLAKASIZ_P)
def test_KRITIK_plakasiz_karede_GEVSEK_KADEME_IZGARA_KURMAZ_iki_yolda(monkeypatch, tmp_path, ad):
    hat = _hat(tmp_path)
    sayac = _pahali_adim_sayaci(monkeypatch)
    _dogrula_karesi(ad)
    assert len(sayac) <= 1, (
        f"{ad}: Doğrula yolunda pahalı ızgara {len(sayac)} kez kuruldu (yalnız varsayılan kademe beklenir)"
    )
    sayac.clear()
    res, _ctx = hat.process_image(fy.kare(ad))
    assert res.success is False and len(sayac) <= 1, (
        f"{ad}: AI Pro hattında pahalı ızgara {len(sayac)} kez kuruldu — tur uzar, 8 sn tolerans STOP'u gecikir"
    )


def test_KRITIK_on_denetim_REDDEDINCE_pahali_adim_KOSMAZ_ve_ILK_homografiyi_alir(monkeypatch):
    from ai_hub.inference_petri_dish.petri_cv_v2 import plate_grid

    und = fy.duzelt(fy.kare(fy.DOGRU[0]))
    sayac = _pahali_adim_sayaci(monkeypatch)
    gorulen = []
    r = plate_grid.detect_plate_wells(und, 24, yolo=None, on_denetim=lambda H, k: gorulen.append((H, k)) or False)
    assert r.success is False and r.error == "plate_geometry" and sayac == [], (r.error, sayac)
    H, kuyu = gorulen[0]
    assert np.asarray(H).shape == (3, 3) and len(kuyu) == 24
    # aynı kare ön denetim geçince izgara AYNEN kurulur (süzgeç sonucu değiştirmez)
    r2 = plate_grid.detect_plate_wells(und, 24, yolo=None, on_denetim=lambda H, k: True)
    r0 = plate_grid.detect_plate_wells(und, 24, yolo=None)
    assert r2.success is True and r2.plate_quad_px == r0.plate_quad_px and r2.fit_score == r0.fit_score


def test_KRITIK_on_olcu_BANDI_pinleri_ve_sinirlar():
    """Bant (±%20, açı ≤ 15°) ölçümle seçildi; değiştirilirse gerekçe + yeni ölçüm. Ölçü yoksa (harita / kesişim yok) gevşek kademe KURULMAZ."""
    sd = _sd()
    assert sd.PLAKA_ON_OLCU_ORANI == 0.20 and sd.PLAKA_ON_OLCU_ACI_DERECE == 15.0
    U, K = sd.PLAKA_DIS_MM[24]
    ok = sd.plaka_on_olcusu_makul
    assert ok({"uzun_mm": U, "kisa_mm": K, "aci_sapma": 0.0})
    assert ok({"uzun_mm": U * 1.2, "kisa_mm": K * 0.8, "aci_sapma": 15.0}), "tam sınır geçer"
    assert not ok({"uzun_mm": U * 1.21, "kisa_mm": K, "aci_sapma": 0.0})
    assert not ok({"uzun_mm": U, "kisa_mm": K * 0.79, "aci_sapma": 0.0})
    assert not ok({"uzun_mm": U, "kisa_mm": K, "aci_sapma": 15.1})
    assert not ok({"uzun_mm": None, "kisa_mm": None, "aci_sapma": None, "neden": "kesisim"})

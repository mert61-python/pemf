# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI3 (istem 98 · Y436 "ayarla açılan") — DİJİTAL İKİZE CANLI KABİN KAMERASI (sözleşme v2 §9 `pemf.ikiz.kamera`).

Uçlar KİMLİKLİ (`/api/ikiz/kamera/*` — `/ikiz/` ve `/simulator` kimliksiz statik köklerinin altında DEĞİL). Arayüz yalnız Ayarlar'daki
"Dijital ikize canlı kamera görüntüsü" anahtarı AÇIK (varsayılan KAPALI), Simülasyon sekmesi görünür ve ikiz `kamera` yeteneğini istemişken
çağırır (`frontend/ui/src/hooks/useTwinCamera.ts`):
  * `POST baslat` — seçili kabin kamerasının canlı oturumuna `ikiz` tüketicisi olarak katılır (açık değilse açar; TEK `VideoCapture`).
    AI Pro kamerayı tutuyorsa kamera AÇILMAZ (`aiPro`): kare AI Pro döngüsünün paylaştığı yuvadan okunur (öncelik AI Pro'da).
  * `GET kare` — son kare ≤ 640×480, kabin kalibrasyonu varsa lens bozulması giderilmiş (`duzeltilmis`), JPEG base64 (ileti ≤ 120 KB) +
    kameranın kabin pozu (`poz`; kalibrasyon yoksa null). Durumlar: tamam · kapali · secilmedi · aiPro · bekliyor · hata.
  * `POST durdur` — `ikiz` tüketicisi ayrılır; oturumu YALNIZ ikiz tutuyorsa kamera kapanır (petri / fantom önizlemesininki kapanmaz).
    Arayüz durduramazsa (sekme çöktü) oturum `cabin_camera.CANLI_ZAMAN_ASIMI_SN` sonra kendiliğinden kapanır.
KAYIT YOK: kare yalnız bellekte; diske / veritabanına / günlüğe yazılmaz (günlükte yalnız hata türü).

POZ: kabin çerçevesi (+X önden bakanın SOLU, +Y yukarı, +Z arkaya, mm — `twin_data.cerceve` ve `fixed_plane.kabin_noktasi_mm` ile aynı).
`R` kabin → kamera dönmesi, `konumMm` kamera merkezi (`DuzlemHaritasi.C`), `ic` düzeltilmiş karenin iç parametreleri (`K_yeni`) BU KARE
boyutuna ölçekli: `c = R · (P − konumMm)`, `u = fx · c.x / c.z + cx`, `v = fy · c.y / c.z + cy`.
"""

from __future__ import annotations

import base64
import logging
import threading
import time

from fastapi import APIRouter, Depends, HTTPException, Request

from pemf_backend.security.module_gate import access_required

router = APIRouter(prefix="/api/ikiz/kamera", tags=["ikiz"])
logger = logging.getLogger(__name__)

#: `cabin_camera` canlı oturum tüketici adı.
TUKETICI = "ikiz"
#: Sözleşme v2 §9: kare ≤ 640×480 (kenar oranı korunur, büyütülmez).
AZAMI_BOYUT = (640, 480)
#: JPEG kalitesi — ilki tipik; ileti sınırı aşılırsa sırayla düşürülür.
JPEG_KALITELERI = (70, 55, 40, 25)
#: Sözleşme v2 §9 / §10: ileti ≤ 120 KB → base64 kare verisi en çok bu kadar (ileti zarfı / poz için 2 KB pay).
AZAMI_BASE64 = 118_000
#: AI Pro'nun paylaştığı kare bundan eskiyse AI Pro kare almıyor sayılır (`aiPro`).
PAYLASIM_TAZELIK_SN = 1.0
#: Kare kenar oranı kalibrasyonunkinden bu kadar farklıysa K ölçeklenmez (başka görüş alanı) → düzeltme / poz YOK.
KENAR_ORANI_TOLERANSI = 0.01


def _durum(durum: str) -> dict:
    return {"durum": durum, "duzeltilmis": False, "poz": None, "zaman": time.time()}


def _ai_mesgul() -> bool:
    from pemf_backend.api.settings_router import _ai_kamerasi_mesgul

    return _ai_kamerasi_mesgul()


def _kamera_kalibrasyonu() -> dict | None:
    """Kabin (sabit düzlem) kalibrasyonu — yoksa / bozuksa None (kare düzeltilmeden, pozsuz gider; ikiz tahmin etmez)."""
    from pemf_backend.ai.ai_pro_target import duzlem_durumu

    kal, _hata = duzlem_durumu()
    return kal


_harita_kilit = threading.Lock()
_harita_onbellek: dict = {}


def _duzeltme(kal: dict, kaynak: tuple[int, int], cikis: tuple[int, int]):
    """(harita1, harita2, K_yeni çıkış boyutunda, DuzlemHaritasi) — kenar oranı kalibrasyonunkinden farklıysa None. Haritalar kalibrasyon +
    boyut başına bir kez kurulur (kare başına yalnız `remap`)."""
    import cv2
    import numpy as np
    from pemf_ai.cv_common import fixed_plane as sd

    kw, kh = int(kal["kamera"]["genislik"]), int(kal["kamera"]["yukseklik"])
    w, h = kaynak
    if abs((float(w) / float(h)) / (float(kw) / float(kh)) - 1.0) > KENAR_ORANI_TOLERANSI:
        return None
    anahtar = (kal.get("butunluk"), kw, kh, cikis)
    with _harita_kilit:
        hazir = _harita_onbellek.get(anahtar)
    if hazir is not None:
        return hazir
    hm = sd.DuzlemHaritasi(kal)
    ow, oh = cikis
    olcek = np.diag([ow / float(kw), oh / float(kh), 1.0])
    K_cikis = olcek @ hm.K
    K_yeni_cikis = olcek @ hm.K_yeni
    h1, h2 = cv2.initUndistortRectifyMap(K_cikis, hm.D, None, K_yeni_cikis, (ow, oh), cv2.CV_16SC2)
    sonuc = (h1, h2, K_yeni_cikis, hm)
    with _harita_kilit:
        _harita_onbellek.clear()
        _harita_onbellek[anahtar] = sonuc
    return sonuc


def _poz(kal: dict, hm, K_yeni_cikis) -> dict:
    kimlik = str(kal.get("butunluk") or "")[:16] or None
    return {
        "kalibrasyon": kimlik,
        "konumMm": [round(float(v), 1) + 0.0 for v in hm.C],
        "R": [[round(float(v), 6) + 0.0 for v in satir] for satir in hm.R],
        "ic": {
            "fx": round(float(K_yeni_cikis[0, 0]), 2),
            "fy": round(float(K_yeni_cikis[1, 1]), 2),
            "cx": round(float(K_yeni_cikis[0, 2]), 2),
            "cy": round(float(K_yeni_cikis[1, 2]), 2),
        },
    }


def ikiz_karesi(kare_bgr, zaman_mono: float, kal: dict | None) -> dict:
    """`pemf.ikiz.kamera` gövdesi (durum `tamam`). Kaynak kare DEĞİŞTİRİLMEZ (AI Pro'nun karesi olabilir): küçültme / düzeltme yeni dizi
    üretir. Kodlanan kare ileti sınırına sığmazsa durum `hata`."""
    import cv2

    h, w = kare_bgr.shape[:2]
    olcek = min(1.0, AZAMI_BOYUT[0] / float(w), AZAMI_BOYUT[1] / float(h))
    ow, oh = max(1, round(w * olcek)), max(1, round(h * olcek))
    kucuk = kare_bgr if (ow, oh) == (w, h) else cv2.resize(kare_bgr, (ow, oh), interpolation=cv2.INTER_AREA)
    duz = _duzeltme(kal, (w, h), (ow, oh)) if kal is not None else None
    poz = None
    if duz is not None:
        h1, h2, K_yeni_cikis, hm = duz
        kucuk = cv2.remap(kucuk, h1, h2, cv2.INTER_LINEAR)
        poz = _poz(kal, hm, K_yeni_cikis)
    veri = None
    for kalite in JPEG_KALITELERI:
        basarili, tampon = cv2.imencode(".jpg", kucuk, [cv2.IMWRITE_JPEG_QUALITY, kalite])
        if not basarili:
            break
        b64 = base64.b64encode(tampon.tobytes()).decode("ascii")
        if len(b64) <= AZAMI_BASE64:
            veri = b64
            break
    if veri is None:
        return _durum("hata")
    return {
        "durum": "tamam",
        "kare": {
            "bicim": "jpeg",
            "veri": veri,
            "genislik": int(ow),
            "yukseklik": int(oh),
            "yasMs": int(max(0.0, time.monotonic() - zaman_mono) * 1000),
        },
        "duzeltilmis": duz is not None,
        "poz": poz,
        "zaman": time.time(),
    }


@router.post("/baslat", dependencies=[Depends(access_required(module="simulasyon"))])
def ikiz_kamera_baslat(request: Request) -> dict:
    """İkiz canlı oturuma katılır / açar. AI Pro kamerayı tutuyorsa kamera açılmaz (`aiPro` — kare AI Pro'nun yuvasından): denetim
    `canli_baslat` içinde başlatma KİLİDİ ALTINDA (`KameraMesgul`) — istek girişte geçip AI Pro bu arada kamerayı alsa da açılmaz.
    D5 (basit POST): yalnız `Content-Type: application/json` — başka sayfadan ön-uçuşsuz istek kamerayı AÇAMAZ (415)."""
    from pemf_backend.cabin import cabin_camera as kk

    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail={"kod": "jsonGerekli", "alan": ""})
    try:
        d = kk.canli_baslat(mesgul=_ai_mesgul, sahip=TUKETICI)
    except kk.KameraSecilmedi:
        return _durum("secilmedi")
    except kk.KameraMesgul:
        return _durum("aiPro")
    except Exception as e:
        logger.warning("ikiz kamerasi baslatilamadi (%s)", type(e).__name__)
        return _durum("hata")
    return _durum("tamam" if d else "hata")


@router.get("/kare")
def ikiz_kamera_karesi() -> dict:
    """Son kare (sözleşme v2 §9 gövdesi). AI Pro sürerken YALNIZ paylaşılan yuvadan (kamera ikinci kez açılmaz)."""
    from pemf_backend.cabin import cabin_camera as kk

    try:
        if _ai_mesgul():
            p = kk.paylasilan_kare(PAYLASIM_TAZELIK_SN)
            if p is None:
                return _durum("aiPro")
        else:
            p = kk.canli_son_kare()
            if p is None:
                return _durum("kapali")
            if p[0] is None:
                return _durum("bekliyor")
        return ikiz_karesi(p[0], p[1], _kamera_kalibrasyonu())
    except Exception as e:
        # Kare / ayrıntı günlüğe YAZILMAZ (kayıt yok) — yalnız hata türü.
        logger.warning("ikiz kamera karesi hazirlanamadi (%s)", type(e).__name__)
        return _durum("hata")


@router.post("/durdur")
def ikiz_kamera_durdur(request: Request) -> dict:
    """İkiz tüketicisi ayrılır — oturumu yalnız ikiz tutuyorsa kamera kapanır. D5: yalnız JSON (415) — başka sayfa ikizin akışını kesemez;
    arayüz durduramazsa oturum `CANLI_ZAMAN_ASIMI_SN` sonra kendiliğinden kapanır."""
    from pemf_backend.cabin import cabin_camera as kk

    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail={"kod": "jsonGerekli", "alan": ""})
    kk.canli_birak(TUKETICI)
    return _durum("kapali")

# -*- coding: utf-8 -*-
"""FK1 c — `phantom_cv_v3/config_driven.py` birim kapısı (sentetik kare + sahte düzlem haritası; sahte EN ALT katta: yalnız
`kabin_noktasi` — piksel × sabit mm / px). Gerçek kareler: `test_FK1_phantom_config_driven_real_FK0_frames.py`.

SÖZLEŞME: çekirdeksiz, birbirinden 38–58 mm uzak üç mavi tümör TEK fantomda bulunur, gövde fantom boyunda · fantom boyundan uzak mavi
leke kümeye girmez · ince / uzun (kablo) ve tümör boyunu aşan mavi tümör DEĞİL · kesişim yok / ölçek yok / gövde kurulamıyor → None
(hocanın yolu) · fantom ayarı (kalınlık) yok ya da geçersiz → ayar güdümlü tespit ÇALIŞMAZ. Test kendi sayılarını taşır.
"""

from __future__ import annotations

from types import SimpleNamespace

import numpy as np
import pytest

MM_PX = 0.3  # sahte harita: 1 px = 0,3 mm
TUMOR_BGR = (
    115,
    75,
    45,
)  # gerçek FK0 tümör ortancası BGR (80, 68, 56) ile aynı lacivert ton ailesi; siyah çekirdek YOK
GOVDE_BGR = (170, 195, 205)  # krem silikon (b* ~ +14)
ZEMIN_BGR = (175, 180, 180)  # gri cam (b* ~ +3)
BOY = (128.0, 73.0)
TUMOR_MM = [(-29.0, -15.0), (30.0, -14.0), (0.0, 10.0)]  # FK0 P2 düzenine benzer: aralar 38–59 mm


class _Harita:
    def __init__(self, *, hata=False, sabit=False):
        self.hata, self.sabit = hata, sabit

    def kabin_noktasi(self, px, y_mm, kabin_siniri=True):
        if self.hata:
            from pemf_ai.cv_common.fixed_plane import KesisimGecersiz

            raise KesisimGecersiz("isin hedef duzlemine paralel")
        if self.sabit:
            return np.array([0.0, float(y_mm), 0.0])
        return np.array([float(px[0]) * MM_PX, float(y_mm), float(px[1]) * MM_PX])


def _px(mm):
    return int(round(mm / MM_PX))


def _kare(w=1000, h=700, merkez=(500, 350), tumorler=TUMOR_MM, ek=None):
    import cv2

    img = np.full((h, w, 3), ZEMIN_BGR, np.uint8)
    cv2.ellipse(img, merkez, (_px(BOY[0] / 2), _px(BOY[1] / 2)), 0, 0, 360, GOVDE_BGR, -1)
    for x, z in tumorler:
        cv2.circle(img, (merkez[0] + _px(x), merkez[1] + _px(z)), _px(7.0), TUMOR_BGR, -1)
    if ek:
        ek(img)
    return img


def _ag():
    from pemf_ai.inference_em_phantom.phantom_cv_v3 import config_driven

    return config_driven


def test_KRITIK_FK1_cekirdeksiz_ARALIKLI_uc_tumor_TEK_fantomda_govde_FANTOM_boyunda():
    d = _ag().tespit(_kare(), _Harita(), -145.0, BOY)
    assert d is not None and d.success and d.split_method == "kd_ayar_gudumlu"
    assert len(d.tumors) == 3, len(d.tumors)
    x, y, w, h = d.phantom.bbox_px
    assert abs(w * MM_PX / BOY[0] - 1) < 0.10 and abs(h * MM_PX / BOY[1] - 1) < 0.10, (w * MM_PX, h * MM_PX)
    assert d.phantom.n_blue_inside == 3 and d.healthy and d.warnings[0].startswith("kd_ayar_gudumlu")


def test_KARSIT_FK1_hocanin_v2si_ayni_karede_UC_tumoru_TEK_fantomda_TOPLAYAMAZ():
    """Bulgu belgesi: siyah çekirdeksiz ve aralıklı tümörlerde v2 kümesi tek tümör → gövde tümör boyunda."""
    from pemf_ai.inference_em_phantom.phantom_cv_v3.tumor_detect import detect_phantom_tumors

    det = detect_phantom_tumors(_kare())
    assert not det.success or len(det.tumors) < 3 or det.phantom.bbox_px[2] * MM_PX < 0.5 * BOY[0]


def test_KRITIK_FK1_fantom_boyundan_UZAK_mavi_leke_KUMEYE_girmez():
    import cv2

    def ek(img):
        cv2.circle(img, (500 + _px(200.0), 350), _px(7.0), TUMOR_BGR, -1)  # 200 mm uzakta (etiket rakamı benzeri)

    d = _ag().tespit(_kare(w=1400, ek=ek), _Harita(), -145.0, BOY)
    assert len(d.tumors) == 3 and all(abs(t.centroid_px[0] - 500) < _px(BOY[0]) for t in d.tumors)


def test_KRITIK_FK1_ince_KABLO_ve_tumor_boyunu_ASAN_mavi_TUMOR_degil():
    import cv2

    def ek(img):
        cv2.line(img, (500, 350 + _px(40.0)), (500 + _px(60.0), 690), TUMOR_BGR, 9)  # kablo (~3 mm)

    assert len(_ag().tespit(_kare(ek=ek), _Harita(), -145.0, BOY).tumors) == 3
    buyuk = np.full((700, 1000, 3), ZEMIN_BGR, np.uint8)
    cv2.circle(buyuk, (500, 350), _px(25.0), TUMOR_BGR, -1)  # Ø 50 mm mavi alan
    assert _ag().tespit(buyuk, _Harita(), -145.0, BOY) is None


def test_KRITIK_FK1_etiket_rakami_gibi_KOMPAKT_OLMAYAN_mavi_TUMOR_degil():
    """Kâğıt etiketteki mavi kalem rakamı (FK0 karelerinde "1" / "2": dışbükey zarfa oran 0,54–0,70, ince / uzun DEĞİL) tümör boyunda
    olsa da kümeye girmez."""
    import cv2

    def ek(img):
        cv2.ellipse(
            img, (500 - _px(90.0), 350), (_px(8.0), _px(8.0)), 0, 40, 320, TUMOR_BGR, _px(4.0)
        )  # "C" biçimi, Ø 16 mm

    d = _ag().tespit(_kare(ek=ek), _Harita(), -145.0, BOY)
    assert len(d.tumors) == 3 and all(t.centroid_px[0] > 500 - _px(64.0) for t in d.tumors), [
        t.centroid_px for t in d.tumors
    ]


def test_KRITIK_FK1_kesisim_YOK_ya_da_olcek_YOK_tespit_YOK():
    ag = _ag()
    assert ag.yerel_mm_px(_Harita(hata=True), (10, 10), -145.0) is None
    assert ag.yerel_mm_px(_Harita(sabit=True), (10, 10), -145.0) is None
    assert ag.yerel_mm_px(_Harita(), (10, 10), -145.0) == pytest.approx(MM_PX)
    assert ag.tespit(_kare(), _Harita(hata=True), -145.0, BOY) is None


def test_KRITIK_FK1_govde_KURULAMAZSA_tespit_YOK(monkeypatch):
    ag = _ag()
    kume = np.zeros((700, 1000), np.uint8)
    kume[1, 1] = 255  # tek piksel, küçültmenin (×0,48, en yakın komşu) örneklemediği konumda → küme kaybolur
    assert ag._govde(_kare(), kume, 5.0, 1000.0, 1.0) is None  # ROI = kare (1000 px) → ×0,48
    kucuk = np.full((40, 40, 3), GOVDE_BGR, np.uint8)
    k2 = np.zeros((40, 40), np.uint8)
    k2[18:22, 18:22] = 255
    assert ag._govde(kucuk, k2, 200.0, 300.0, 1.0) is None  # ROI'nin tamamı olası ön plan → arka plan örneği yok
    monkeypatch.setattr(ag, "_govde", lambda *a, **k: None)
    assert ag.tespit(_kare(), _Harita(), -145.0, BOY) is None


@pytest.mark.parametrize("ayar", [{}, {"kalinlik_mm": "yok"}, {"kalinlik_mm": 0.0}, {"kalinlik_mm": float("nan")}])
def test_KARSIT_FK1_hat_fantom_KALINLIGI_yok_ya_da_gecersiz_AYAR_GUDUMLU_calismaz(ayar):
    from pemf_ai.inference_em_phantom.phantom_cv_v3 import PhantomCvPipeline, load_cabin_config

    pl = PhantomCvPipeline(load_cabin_config(None), manual_fallback=False)
    kd = SimpleNamespace(
        kal={"fantom": ayar}, harita=SimpleNamespace(taban_y_mm=-175.0, kabin_noktasi=_Harita().kabin_noktasi)
    )
    assert pl._ayar_gudumlu(kd, _kare(), (1000, 700)) is None


def test_KRITIK_FK1_hat_BOY_girilmezse_TEZGAH_fantomu_varsayilani_ile_bulur():
    from pemf_ai.inference_em_phantom.phantom_cv_v3 import PhantomCvPipeline, load_cabin_config

    pl = PhantomCvPipeline(load_cabin_config(None), manual_fallback=False)
    kd = SimpleNamespace(
        kal={"fantom": {"kalinlik_mm": 30.0}},
        harita=SimpleNamespace(taban_y_mm=-175.0, kabin_noktasi=_Harita().kabin_noktasi),
    )
    d = pl._ayar_gudumlu(kd, _kare(), (1000, 700))
    assert d is not None and len(d.tumors) == 3

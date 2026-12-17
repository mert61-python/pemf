# -*- coding: utf-8 -*-
"""KA KP6 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — ORTA BÖLGE: KUYU ARALIĞI ENGELİ + DOĞRU NEDEN.

KÖK NEDEN (KA1): FK2p'de plaka iki halkanın birleştiği orta bölgede kuyular görülürken "Konum ölçülemedi — Kamera oynamış olabilir ya da
taban yüksekliği ayarı yanlış". Engelin iki kaynağından biri kuyu aralığıydı (%3, son 5 ölçümün ortancası): köşeleri DOĞRU 166 karede
aralık sapması ortanca %2,1, %90'lık %3,4, en çok %7,1 → 26 / 166 (%16) %3'ü aşıyor, %8'i aşan YOK.
SÖZLEŞME: %3–%8 yalnız UYARI; > %8 ENGEL kendi koduyla (`kuyu_araligi_sapti`, FİZİKSEL — koşulsuzda da keser) ve sapmayı + eylemi
söyler; `kamera_oynamis` yalnız sabit sahne ve "ne sahne ne aralık ölçülemedi" için; `kameraOynamis` metninden yanıltıcı "taban
yüksekliği" çıktı.
"""

from __future__ import annotations

import i18n_yardimci as iy
import ka_fikstur_yardimci as fy
import pytest
import sabit_duzlem_sahne as sh
from test_KD_sabit_duzlem_kalibrasyonu import _petri, _sentetik_kayit, sentetik  # noqa: F401  sentetik kabin


def _sd():
    from ai_hub.cv_ortak import sabit_duzlem

    return sabit_duzlem


def test_KRITIK_esik_PINLERI():
    assert (_sd().KUYU_ARALIGI_TOLERANSI, _sd().KUYU_ARALIGI_ENGEL_TOLERANSI) == (0.03, 0.08)


def _sahte_aralik(monkeypatch, sapma):
    sd = _sd()

    def _ka(harita, H, satir, sutun, aralik, y, *, tolerans):
        return {
            "sutun_mm": 19.3 * (1 + sapma),
            "satir_mm": 19.3 * (1 + sapma),
            "beklenen_mm": 19.3,
            "sapma": sapma,
            "tolerans": tolerans,
            "gecti": sapma <= tolerans,
        }

    monkeypatch.setattr(sd, "kuyu_araligi", _ka)


def _isle(sentetik, tmp_path, *, ek=None):  # noqa: F811
    duz = _sentetik_kayit(tmp_path, sentetik, referans=False, ek=ek)
    res, _ = _petri(duz, tmp_path).process_image(
        sh.ciz(sentetik["R"], sentetik["t"], sentetik["K"], sentetik["D"], plaka=(60.0, 20.0))
    )
    return res


def test_KRITIK_yuzde_5_sapma_ENGEL_degil_UYARI(sentetik, tmp_path, monkeypatch):  # noqa: F811
    _sahte_aralik(monkeypatch, 0.05)
    res = _isle(sentetik, tmp_path)
    assert res.kalibrasyon["engeller"] == [] and res.pemf_valid is True, res.kalibrasyon
    assert any(str(w).startswith("kuyu_araligi_sapti") for w in res.warnings), res.warnings


def test_KRITIK_yuzde_9_sapma_KENDI_koduyla_ENGEL_kamera_oynamis_DEGIL(sentetik, tmp_path, monkeypatch):  # noqa: F811
    from ai_hub.cv_ortak import pemf_kapisi

    _sahte_aralik(monkeypatch, 0.09)
    res = _isle(sentetik, tmp_path)
    engeller = res.kalibrasyon["engeller"]
    assert any(e.startswith("kuyu_araligi_sapti") for e in engeller) and not any(
        e.startswith("kamera_oynamis") for e in engeller
    )
    assert res.pemf_valid is False
    for kosulsuz in (False, True):  # FİZİKSEL: koşulsuz kipte de keser
        kapi = pemf_kapisi.degerlendir(res.to_dict(), model="petri", kosulsuz=kosulsuz)
        assert kapi["surulebilir"] is False and "kuyu_araligi_sapti" in kapi["nedenler"], kapi


def test_eski_kalibrasyonda_tolerans_YUZDE_10_kalir(sentetik, tmp_path, monkeypatch):  # noqa: F811
    _sahte_aralik(monkeypatch, 0.09)
    res = _isle(sentetik, tmp_path, ek={"sahne_yenileme": {"tarih": "2026-12-01T10:00:00+0300", "kayma_px": 30.0}})
    assert res.kalibrasyon["engeller"] == [], res.kalibrasyon


def test_KRITIK_gercek_orta_bolge_karesi_ENGELSIZ(tmp_path):
    """`05_plaka_orta_N__a_oto_4` (orta bölge, REF poz): gerçek ızgarada kuyu aralığı engeli YOK (plan: REF pozla ölçülen ≤ %8; bu hatta
    H_ransac ile %1,7). Hattın kendi düzlem denetimi (`_duzlem_denetle`) gerçek kalibrasyonla çağrılır."""
    from ai_hub.inference_petri_dish.petri_cv_v2 import plate_grid

    sd = _sd()
    sd.kaydet(tmp_path, fy.kal_sozlugu("ref"))
    pl = _petri(sd.yukle(tmp_path), tmp_path, kamera_indeksi=0)
    kd = pl._duzlem_hazirla((1920, 1080))
    und = fy.duzelt(fy.kare(fy.DOGRU[0]))
    grid = plate_grid.detect_plate_wells(und, 24, yolo=None, izgara_denetimi=pl._izgara_olcek_denetimi(kd, 1.0))
    assert kd.gecerli and grid.success
    pl._duzlem_denetle(kd, und, grid, grid.detections, 1.0)
    ka = kd.olcum["kuyu_araligi"]
    assert ka["sapma"] <= 0.08, ka
    assert not [e for e in kd.engeller if e.startswith(("kuyu_araligi_sapti", "kamera_oynamis"))], kd.engeller


@pytest.mark.parametrize("dil, sapma", [("tr", "9,1"), ("en", "9.1")])
def test_KRITIK_eylem_metni_SAPMAYI_soyler_istek_dilinde(dil, sapma):
    from servers import ai_pro_hedef as h
    from utils import ceviri

    k = iy.katalog("sunucu", dil)
    jeton = ceviri.istek_dili_var.set(dil)
    try:
        beklenen = k["ai.pemf.kapi.kuyuAraligiSapti"].replace("{{sapma}}", sapma)
        assert h.kapi_metni("kuyu_araligi_sapti", {"kuyu_araligi": {"sapma": 0.0912}}) == beklenen
        # TE-6 (15-12 `kam_13` "%?"): ölçü gelmezse yüzde YAZILMAZ — ölçüsüz metin (neden + eylem aynı)
        assert h.kapi_metni("kuyu_araligi_sapti") == k["ai.pemf.kapi.kuyuAraligiSaptiOlcusuz"]
        assert "?" not in h.kapi_metni("kuyu_araligi_sapti")
        kapi = {"eylem": "x", "mesajlar": [{"kod": "kuyu_araligi_sapti", "metin": "taban"}]}
        assert h.kapi_cevir(kapi, {"kuyu_araligi": {"sapma": 0.0912}})["eylem"] == beklenen
    finally:
        ceviri.istek_dili_var.reset(jeton)


def test_KRITIK_kamera_oynamis_metni_YANILTICI_taban_ifadesi_YOK():
    tr, en = (
        iy.katalog("sunucu", "tr")["ai.pemf.kapi.kameraOynamis"],
        iy.katalog("sunucu", "en")["ai.pemf.kapi.kameraOynamis"],
    )
    assert tr.startswith("Kamera oynamış olabilir —") and "taban yüksekliği" not in tr
    assert en.startswith("The camera may have moved —") and "floor height" not in en

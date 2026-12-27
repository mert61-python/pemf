# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KK1 g (istem 65, YG2 B11) — CANLI ALAN HARİTASINDA SENSÖR: aktif seansta Y308 sensör konumu girildiyse canlı alan iletisi `sensor`
alanını taşır ({konumCm, konumMm, mT}); mT = o noktada MODEL tepe |B| — seans detayının fiziğiyle AYNI (`sensor_konumu.nokta_tahmini`,
ayrı süreçte). Konum çerçevesi TEK dönüşüm yerinden (`sensor_konumu.kabin_noktasi` = `sabit_duzlem.kabin_noktasi_mm`, Doğrula kuralı);
bilinen noktalar: YG2 tezgâhında ölçülen lens (sol 26,0 · ön 11,5 · taban 36,5 cm) ↔ [17,5; 190,0; −87,5] mm. Konum okunamazsa harita
AYNEN sürer; YALNIZ GÖSTERİM (sürüşe / ACİL DURDUR'a koşul YOK). Sahte EN ALT katta: bobin durumu, alt süreç, DB."""

from __future__ import annotations

import types

import numpy as np
import pytest

BOBIN = {1: {"freq": 100.0, "duty": 0.5, "phase": 0.0}}


def _ca():
    from pemf_backend.field import canli_alan

    return canli_alan


def test_KRITIK_bilinen_noktalar_cm_kabin_mm_TEK_donusum_YG2_tezgah_olcusu():
    from pemf_ai.cv_ortak import sabit_duzlem as sd

    ext = (55.5, 35.0, 40.5)  # kabin iç ölçüsü (cm) — tezgâh kalibrasyonu
    assert sd.kabin_noktasi_mm(26.0, 11.5, 36.5, ext).tolist() == pytest.approx(
        [17.5, 190.0, -87.5]
    )  # YG2 d ölçülen lens
    assert sd.kabin_noktasi_mm(0.0, 0.0, 0.0, ext).tolist() == pytest.approx(
        [277.5, -175.0, -202.5]
    )  # sol-ön-taban köşe (+X SOL)
    assert sd.kabin_noktasi_mm(55.5, 40.5, 35.0, ext).tolist() == pytest.approx(
        [-277.5, 175.0, 202.5]
    )  # sağ-arka-tavan köşe
    assert sd.kabin_noktasi_mm(27.75, 20.25, 17.5, ext).tolist() == pytest.approx([0.0, 0.0, 0.0])  # cam içi merkez


def test_KRITIK_tur_sensor_noktasi_varsa_ayni_alt_surec_NOKTA_degerini_de_verir():
    ca = _ca()
    cagri = []

    def hesap(*a):
        cagri.append(a)
        return {"surum": 1, "durum": "tamam", "nokta": {"konum": [1.0, 2.0, 3.0], "mT": 0.42}, "deger": "x"}

    c = ca.CanliAlan(
        lambda: BOBIN,
        lambda *a: None,
        hesap=hesap,
        sensor_noktasi=lambda: {"konumCm": [10, 20, 3], "konumMm": [1.0, 2.0, 3.0]},
    )
    v = c.tur()
    assert cagri == [([(1, 100.0, 0.5, 0.0)], [1.0, 2.0, 3.0])]
    assert v["sensor"] == {"konumCm": [10, 20, 3], "konumMm": [1.0, 2.0, 3.0], "mT": 0.42}
    assert "nokta" not in v and v["deger"] == "x"


def test_sensor_kollari_kalibrasyonsuz_okunamaz_durum_kodu_ve_sensorsuz(caplog):
    ca = _ca()
    cagri = []

    def hesap(*a):
        cagri.append(len(a))
        return {"surum": 1, "durum": "tamam"}

    c = ca.CanliAlan(
        lambda: BOBIN, lambda *a: None, hesap=hesap, sensor_noktasi=lambda: {"konumCm": [1, 2, 3], "konumMm": None}
    )
    assert c.tur()["sensor"] == {"konumCm": [1, 2, 3], "konumMm": None, "mT": None} and cagri == [1]  # nokta istenmez

    def patlar():
        raise RuntimeError("DB kilitli")

    c = ca.CanliAlan(lambda: BOBIN, lambda *a: None, hesap=hesap, sensor_noktasi=patlar)
    with caplog.at_level("WARNING"):
        v = c.tur()
    assert "sensor" not in v and "sensör konumu okunamadı" in caplog.text  # harita AYNEN sürer
    c = ca.CanliAlan(lambda: BOBIN, lambda *a: None, hesap=hesap, sensor_noktasi=lambda: ["bozuk"])
    assert "sensor" not in c.tur()
    c = ca.CanliAlan(lambda: BOBIN, lambda *a: None, hesap=hesap)
    assert "sensor" not in c.tur() and cagri[-1] == 1
    c = ca.CanliAlan(
        lambda: BOBIN,
        lambda *a: None,
        hesap=lambda *a: {"surum": 1, "durum": "kalibrasyonYok"},
        sensor_noktasi=lambda: {"konumCm": [1, 2, 3], "konumMm": [0.0, 0.0, 0.0]},
    )
    assert "sensor" not in c.tur()  # harita yoksa sensör alanı da yok
    c = ca.CanliAlan(lambda: {}, lambda *a: None, hesap=hesap, sensor_noktasi=lambda: {"konumMm": [0, 0, 0]})
    assert c.tur()["durum"] == "sifir"


def test_alt_surec_istegi_NOKTA_yalniz_verildiginde():
    ca = _ca()
    istekler = []
    surec = types.SimpleNamespace(istek=lambda i, z: istekler.append(i) or {"durum": "tamam"}, kapat=lambda: None)
    h = ca.AltSurecHesap(surec)
    h([(1, 100.0, 0.5, 0.0)])
    h([(1, 100.0, 0.5, 0.0)], np.array([1, 2, 3]))
    assert istekler == [
        {"bobinler": [[1, 100.0, 0.5, 0.0]]},
        {"bobinler": [[1, 100.0, 0.5, 0.0]], "nokta": [1.0, 2.0, 3.0]},
    ]
    assert all(isinstance(v, float) for v in istekler[1]["nokta"])


def test_KRITIK_hesapci_NOKTA_degeri_seans_detayinin_fizigiyle_AYNI_ve_onbellekli(monkeypatch):
    from pemf_backend.cabin import sensor_konumu as sk
    from pemf_backend.field import canli_alan_hesapci as h

    from pemf_testkit import canli_alan_aparati as ap

    T, K = ap.tablo(), ap.kalibrasyon()
    onb = {}

    def saglayici(f):
        if f not in onb:
            onb[f] = ap.model(f, K=K, T=T)
        return onb[f]

    hc = h.Hesapci(saglayici)
    bob = [[1, 100.0, 0.5, 0.0], [3, 100.0, 0.25, 180.0]]
    P = [10.0, -150.0, 20.0]
    v = hc.isle({"bobinler": bob, "nokta": P})
    beklenen = sk.nokta_tahmini(P, [tuple(b) for b in bob], saglayici)
    assert v["durum"] == "tamam" and v["nokta"] == {"konum": P, "mT": beklenen} and beklenen > 0
    assert "nokta" not in hc._son  # önbellekteki harita kirlenmez
    sayac = {"n": 0}
    gercek = sk.nokta_tahmini

    def say(*a, **k):
        sayac["n"] += 1
        return gercek(*a, **k)

    monkeypatch.setattr(sk, "nokta_tahmini", say)
    hc.isle({"bobinler": bob, "nokta": P})
    assert sayac["n"] == 0  # bobinler / nokta / kalibrasyon aynı → yeniden hesap YOK
    v = hc.isle({"bobinler": bob, "nokta": [0.0, 900.0, 0.0]})
    assert v["nokta"]["mT"] is None and sayac["n"] == 1  # tablo dışı
    assert "nokta" not in hc.isle({"bobinler": bob})


def test_seans_sensor_konumu_SAGLAYICI_kollari(monkeypatch):
    from pemf_backend.api import api_server as apis
    from pemf_backend.cabin import sensor_konumu as sk

    satirlar = {"v": []}

    class _DB:
        def sensor_konumlari(self, sid):
            assert sid == 7
            return satirlar["v"]

    monkeypatch.setattr(apis, "_get_treatment_db", lambda: _DB())
    monkeypatch.setattr(sk, "kabin_noktasi", lambda s, o, y: [s * 10, o * 10, y * 10])
    monkeypatch.setitem(apis._active_session, "is_active", False)
    monkeypatch.setitem(apis._active_session, "db_session_id", 7)
    assert apis._canli_alan_sensor_noktasi() is None  # seans yok
    monkeypatch.setitem(apis._active_session, "is_active", True)
    assert apis._canli_alan_sensor_noktasi() is None  # konum girilmemiş
    satirlar["v"] = [{"serbest": False, "sol_cm": 1, "on_cm": 2, "yukseklik_cm": 3}, {"serbest": True, "sol_cm": None}]
    assert apis._canli_alan_sensor_noktasi() is None  # SON giriş serbest
    satirlar["v"] = [{"serbest": True}, {"serbest": False, "sol_cm": 26, "on_cm": 11.5, "yukseklik_cm": 3}]
    assert apis._canli_alan_sensor_noktasi() == {"konumCm": [26.0, 11.5, 3.0], "konumMm": [260.0, 115.0, 30.0]}
    monkeypatch.setattr(apis, "_get_treatment_db", lambda: None)
    assert apis._canli_alan_sensor_noktasi() is None
    assert apis._canli_alan._sensor_noktasi is apis._canli_alan_sensor_noktasi  # canlı alan bu sağlayıcıyla kurulu

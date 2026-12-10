# -*- coding: utf-8 -*-
"""KA KP3 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — İŞARET POZU SIÇRAMA FİLTRESİ.

KÖK NEDEN (KA1): `kabin_isaret_konumu._guncelle` ürünün `gecerli` dediği HER pozu kayıtlıdan > 3 mm ise diske yazıyordu (sürüşte TEK
kare); "1 halka + 2 klips" yeterli sayılıyordu → plaka halkaları örtünce 40–90 mm sapan poz yazılıyordu (09-12 `oynamalar`).
SÖZLEŞME: dosyaya yalnız kaliteden geçen (KP2) ve YAZIMA yeterli (rms ≤ 7 px; 2 halka + ≥ 5 klips ya da 1 halka + ≥ 6 klips) çözüm
gider ve ARDIŞIK DOĞRULAMA ister (aynı çağrıda ≥ 2 uyumlu kare ya da önceki adayla ≤ 3 mm). Gerçek kamera kayması (8 px ≈ 3,3 mm)
KAÇMAZ: ikinci ölçümde yazılır. Kareler GERÇEK tezgâh kareleri (`tests/fikstur/ka/`), gerçek `poz_coz`, geçici veri kökü.
"""

from __future__ import annotations

import cv2
import i18n_yardimci as iy
import ka_fikstur_yardimci as fy
import numpy as np
import pytest


def _kik():
    from servers import kabin_isaret_konumu

    return kabin_isaret_konumu


def _ki():
    from ai_hub.cv_ortak import kabin_isaret

    return kabin_isaret


def _sd():
    from ai_hub.cv_ortak import sabit_duzlem

    return sabit_duzlem


def _kaydir(bgr, px=8):
    return cv2.warpAffine(
        bgr, np.float32([[1, 0, px], [0, 1, 0]]), (bgr.shape[1], bgr.shape[0]), borderMode=cv2.BORDER_REPLICATE
    )


KARE = {"indeks": 0, "kimlik": None}


@pytest.fixture()
def kok(monkeypatch, tmp_path):
    import servers.ai_pro_hedef as hedef

    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    izler = []
    monkeypatch.setattr(_kik(), "_denetim_izi", lambda olay, yuk: izler.append(olay) or True)
    _kik()._aday.clear()
    return {"yol": tmp_path, "izler": izler}


def _ref_yaz(kok) -> bytes:
    _sd().kaydet(kok["yol"], fy.kal_sozlugu("ref"))
    return _dosya(kok)


def _dosya(kok) -> bytes:
    return (kok["yol"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").read_bytes()


def _g(*kareler, kaynak="surus"):
    return _kik().guncelle(list(kareler), dict(KARE), kaynak=kaynak)


# ── saf yeterlik ─────────────────────────────────────────────────────────────────────────────────────────────────────────
def _sonuc(nh, nc, rms=5.0, gecerli=True):
    return {
        "gecerli": gecerli,
        "rms_px": rms,
        "halkalar": {f"h{i}": {"gorundu": i < nh} for i in range(2)},
        "centikler": {f"c{i}": {"gorundu": i < nc} for i in range(7)},
    }


def test_KRITIK_yazim_yeterligi_PINLER_ve_SINIRLAR():
    ki = _ki()
    assert (ki.OTOMATIK_YAZIM_RMS_PX, ki.YAZIM_IKI_HALKA_ASGARI_CENTIK, ki.YAZIM_TEK_HALKA_ASGARI_CENTIK) == (7.0, 5, 6)
    y = ki.yazim_yeterli
    assert y(_sonuc(2, 5)) and y(_sonuc(1, 6)) and y(_sonuc(2, 5, rms=7.0))
    assert not y(_sonuc(2, 4)) and not y(_sonuc(1, 5)) and not y(_sonuc(1, 2)) and not y(_sonuc(0, 7))
    assert not y(_sonuc(2, 7, rms=7.01)) and not y(_sonuc(2, 7, rms=None)) and not y(_sonuc(2, 7, gecerli=False))
    assert ki._yeterli(1, 2) is True, "okuma / `gecerli` anlamı DEĞİŞMEZ"


# ── gerçek karelerle hizmet ───────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("ad", fy.SICRAMA)
def test_KRITIK_tek_karelik_SICRAMA_dosyaya_YAZILMAZ(kok, ad):
    once = _ref_yaz(kok)
    o = _g(fy.kare(ad))
    assert o["yazildi"] is False and o["gecerli"] is False and o["neden"] == "yetersiz", o
    assert o["eylem"] == iy.katalog("sunucu", "tr")["ai.kalibrasyon.isaret.neden.yetersiz"]
    assert _dosya(kok) == once and kok["izler"] == []


def test_KRITIK_gercek_KAYMA_ikinci_olcumde_YAZILIR_oynama_kaydi(kok):
    once = _ref_yaz(kok)
    kay = _kaydir(fy.kare(fy.DOGRU[0]))
    o1 = _g(kay)
    assert o1["yazildi"] is False and o1["neden"] == "aday" and o1["gecerli"] is True, o1
    assert o1["eylem"] == iy.katalog("sunucu", "tr")["ai.kalibrasyon.isaret.neden.aday"]
    assert _dosya(kok) == once and _kik()._deneme_araligi() == _kik().ISARET_ONAY_ARALIGI_SN == 2.0
    o2 = _g(kay)
    assert o2["yazildi"] is True and o2["kameraOynadi"] is True and o2["farkMm"] > 3.0, o2
    kal, _h = _sd().yukle(kok["yol"])
    assert len(kal["oynamalar"]) == 1 and kok["izler"] == ["kabin_kamerasi_oynadi", "kabin_isaret_pozu_yazildi"]
    assert _kik()._aday == {} and _kik()._deneme_araligi() == _kik().ISARET_ARALIGI_SN


def test_KRITIK_kayma_SICRAMA_kayma_dizisinde_aday_SIFIRLANIR_yazilmaz(kok):
    once = _ref_yaz(kok)
    kay = _kaydir(fy.kare(fy.DOGRU[0]))
    assert _g(kay)["neden"] == "aday"
    assert _g(fy.kare(fy.SICRAMA[0]))["neden"] == "yetersiz" and _kik()._aday == {}
    assert _g(kay)["neden"] == "aday" and _dosya(kok) == once


def test_KRITIK_karanlik_karede_YAZILMAZ_neden_KALITE_eylem_kalite_metni(kok):
    once = _ref_yaz(kok)
    _kik()._aday.update({"poz": fy.kal_sozlugu("ref"), "zaman": 0.0})
    o = _g(fy.kare(fy.KARANLIK))
    assert o["yazildi"] is False and o["gecerli"] is False and o["kalite"] == "karanlik" and o["neden"] == "kalite", o
    assert o["eylem"] == iy.katalog("sunucu", "tr")["ai.kalite.karanlik"]
    assert _dosya(kok) == once and _kik()._aday == {}
    assert _kik().son_durum()["eylem"] == o["eylem"]


def test_ekran_UC_uyumlu_karede_TEK_cagrida_yazilir(kok):
    _ref_yaz(kok)
    kay = _kaydir(fy.kare(fy.DOGRU[0]))
    o = _g(kay, kay, kay, kaynak="ekran")
    assert o["yazildi"] is True and o["kameraOynadi"] is True, o


def test_kayitli_poz_GUNCELSE_yazilmaz_aday_temizlenir(kok):
    once = _ref_yaz(kok)
    _kik()._aday.update({"poz": fy.kal_sozlugu("ref"), "zaman": 0.0})
    o = _g(fy.kare(fy.DOGRU[0]))
    assert o["yazildi"] is False and o["gecerli"] is True and o["neden"] is None and o["farkMm"] <= 3.0, o
    assert _dosya(kok) == once and _kik()._aday == {}


def test_dosya_YOKKEN_ilk_yazim_da_IKI_uyumlu_cozum_ister(kok):
    kare = fy.kare(fy.DOGRU[0])
    assert _g(kare)["neden"] == "aday" and not (kok["yol"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").exists()
    o = _g(kare)
    assert o["yazildi"] is True and o["kameraOynadi"] is False
    assert _sd().yukle(kok["yol"])[0]["kaynak"] == "isaret"


def test_poz_farki_KARSILASTIRILAMAZSA_sonsuz():
    a = fy.kal_sozlugu("ref")
    b = dict(a, kamera={"genislik": 960, "yukseklik": 540})
    assert _kik()._poz_farki(a, b) == float("inf")


def test_surus_karesi_ADAY_varken_kisa_aralikla_dener(kok, monkeypatch):
    kik = _kik()
    cagri = []
    monkeypatch.setattr(kik, "guncelle", lambda b, k, kaynak="": cagri.append(kaynak) or {})
    kik._son_deneme["zaman"] = kik.time.monotonic() - 3.0
    kik.surus_karesi(np.zeros((8, 8, 3), np.uint8), dict(KARE))
    assert cagri == [], "aday yokken 10 sn dolmadan denendi"
    kik._aday.update({"poz": {}, "zaman": 0.0})
    kik.surus_karesi(np.zeros((8, 8, 3), np.uint8), dict(KARE))
    assert cagri == ["surus"]


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_yeni_neden_kodlari_EYLEM_metni_istek_dilinde(dil):
    from utils import ceviri

    k = iy.katalog("sunucu", dil)
    jeton = ceviri.istek_dili_var.set(dil)
    try:
        assert _kik().eylem_metni("yetersiz") == k["ai.kalibrasyon.isaret.neden.yetersiz"]
        assert _kik().eylem_metni("aday") == k["ai.kalibrasyon.isaret.neden.aday"]
        assert _kik().eylem_metni("kalite", "parlak") == k["ai.kalite.parlak"]
    finally:
        ceviri.istek_dili_var.reset(jeton)

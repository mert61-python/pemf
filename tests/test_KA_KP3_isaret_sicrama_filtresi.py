# -*- coding: utf-8 -*-
"""KA KP3 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — İŞARET POZU SIÇRAMA FİLTRESİ.

KÖK NEDEN (KA1): `kabin_isaret_konumu._guncelle` ürünün `gecerli` dediği HER pozu kayıtlıdan > 3 mm ise diske yazıyordu (sürüşte TEK
kare); "1 halka + 2 klips" yeterli sayılıyordu → plaka halkaları örtünce 40–90 mm sapan poz yazılıyordu (09-12 `oynamalar`).
SÖZLEŞME: dosyaya yalnız kaliteden geçen (KP2) ve YAZIMA yeterli (rms ≤ 8,5 px — TE-1, 2.4.2; 2 halka + ≥ 5 klips ya da 1 halka + ≥ 6
klips) çözüm gider ve ARDIŞIK DOĞRULAMA ister (aynı çağrıda ≥ 2 uyumlu kare ya da önceki adayla ≤ 3 mm). Gerçek kamera kayması (30 px ≈
12,6 mm > "oynamış" eşiği 10 mm — TE-3) KAÇMAZ: ikinci ölçümde yazılır; dokunulmamış kamera gürültüsü (≈ 7,4 mm) kayıt / yazım ÜRETMEZ.
Kareler GERÇEK tezgâh kareleri (`tests/fikstur/ka/`), gerçek `poz_coz`, geçici veri kökü.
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


#: TE-3 (Y522, 2.4.2): "kamera oynamış" eşiği 3 → 10 mm (15-12 dokunulmamış kamera gürültüsü 3,19–7,77 mm). Gerçek kayma vekili 30 px
#: (bu karede ≈ 12,6 mm); 16 px (≈ 7,4 mm ≈ 15-12'deki en büyük dokunulmamış "oynama") GÜRÜLTÜ — kayıt / yazım ÜRETMEZ.
GERCEK_KAYMA_PX = 30
GURULTU_KAYMA_PX = 16


def _kaydir(bgr, px=GERCEK_KAYMA_PX):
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
    """TE-1 (Y522, 2.4.2): yazım sınırı 7,0 → 8,5 px (KA1: sayı kuralını geçen 525 pozun tamamı, REF farkı en çok 10,93 mm; 15-12 iyi
    yer 5,54–6,81 px, ~5,7 cm kaymış kamera 7,084 px). Sayı kuralı + ardışık doğrulama AYNEN."""
    ki = _ki()
    assert (ki.OTOMATIK_YAZIM_RMS_PX, ki.YAZIM_IKI_HALKA_ASGARI_CENTIK, ki.YAZIM_TEK_HALKA_ASGARI_CENTIK) == (8.5, 5, 6)
    assert ki.ARDISIK_UYUM_MM == 3.0, "ardışık doğrulama süzgeci (KA1) GEVŞEMEMELİ"
    y = ki.yazim_yeterli
    assert y(_sonuc(2, 5)) and y(_sonuc(1, 6)) and y(_sonuc(2, 5, rms=8.5)) and y(_sonuc(2, 5, rms=7.084))
    assert not y(_sonuc(2, 4)) and not y(_sonuc(1, 5)) and not y(_sonuc(1, 2)) and not y(_sonuc(0, 7))
    assert not y(_sonuc(2, 7, rms=8.51)) and not y(_sonuc(2, 7, rms=None)) and not y(_sonuc(2, 7, gecerli=False))
    assert ki._yeterli(1, 2) is True, "okuma / `gecerli` anlamı DEĞİŞMEZ"


def test_KRITIK_TE1_yazim_red_NEDENI_sayi_mi_artik_mi():
    """TE-1: işaret SAYISI yetmiyorsa "yetersiz" (örtülü / görünmüyor); işaretler yeterince görünüyor ama artık sınırın üstündeyse
    "kamera_yeri" (15-12 LattePanda "8 / 9 görünüyor — … örtüyor olabilir" YANLIŞ nedendi). MUTASYON: iki dal birleşirse → KIRMIZI."""
    r = _ki().yazim_red_nedeni
    assert r(_sonuc(2, 5)) is None and r(_sonuc(1, 6, rms=8.5)) is None
    assert (
        r(_sonuc(1, 5)) == "yetersiz" and r(_sonuc(0, 7)) == "yetersiz" and r(_sonuc(2, 7, gecerli=False)) == "yetersiz"
    )
    assert r(_sonuc(2, 7, rms=8.51)) == "kamera_yeri" and r(_sonuc(1, 7, rms=None)) == "kamera_yeri"
    assert r(_sonuc(1, 5, rms=20.0)) == "yetersiz", "sayı yetmiyorsa neden sayı (artık ikincil)"


def test_KRITIK_TE1_TE3_1512_tezgah_OLCUMLERI_esiklerle_TUTARLI():
    """15-12 tezgâh kayıtları TEST VERİSİ (NOTLAR 142–147, 195–197, 315): dokunulmamış kamerada yazılan 6 "oynama" (mm) eşiğin ALTINDA ·
    gerçek kaymalar (19:09 yerine koyma) ÜSTÜNDE · iyi yerdeki rms sınırın ≥ 1,2 px altında · ~5,7 cm kaymış kamera (7,084 px) YAZILABİLİR.
    Eşik değerleri kaynaktan değil buradan da sınanır (kaynak sabiti okunur ama karşılaştırılan veri sabittir)."""
    ki = _ki()
    dokunulmamis = [7.77, 3.77, 3.38, 3.19, 5.50, 3.24]
    gercek = [34.96, 21.19]
    assert max(dokunulmamis) < ki.POZ_FARK_MM < min(gercek), (ki.POZ_FARK_MM, dokunulmamis, gercek)
    assert ki.POZ_FARK_MM == 10.0
    iyi_rms = [5.54, 5.58, 6.78, 6.81]
    assert max(iyi_rms) + 1.2 <= ki.OTOMATIK_YAZIM_RMS_PX and 7.084 <= ki.OTOMATIK_YAZIM_RMS_PX


def test_KRITIK_TE1_isaretler_GORUNUYOR_artik_yuksek_neden_KAMERA_YERI_eylem_metni(kok, monkeypatch):
    """Gerçek kare (8 / 9 işaret görünür) + yazım sınırı kareninkinin ALTINA indirilir → neden "kamera_yeri" ve eylem GERÇEK nedeni
    söyler ("örtüyor olabilir" DEĞİL); dosya yazılmaz."""
    once = _ref_yaz(kok)
    monkeypatch.setattr(_ki(), "OTOMATIK_YAZIM_RMS_PX", 1.0)
    o = _g(_kaydir(fy.kare(fy.DOGRU[0])))
    tr = iy.katalog("sunucu", "tr")
    assert o["yazildi"] is False and o["gecerli"] is False and o["neden"] == "kamera_yeri", o
    assert o["eylem"] == tr["ai.kalibrasyon.isaret.neden.kameraYeri"] and "örtüyor" not in o["eylem"]
    assert "Kamera yeri değişmiş" in o["eylem"] and "İşaretleri denetle" in o["eylem"]
    assert _dosya(kok) == once and kok["izler"] == []


def test_KRITIK_TE3_ardisik_dogrulama_3_mm_AYNEN_birbirinden_7_mm_farkli_iki_cozum_YAZILMAZ(kok):
    """TE-3 "oynamış" eşiğini (10 mm) yükseltti; ARDIŞIK DOĞRULAMA süzgeci (3 mm, KA1) GEVŞEMEDİ: kayıtlıdan farklı iki ardışık çözüm
    birbirinden ~7 mm farklıysa ikincisi yeni ADAY olur, dosya YAZILMAZ. MUTASYON: süzgeç 10 mm eşiğiyle yapılırsa → yazılır → KIRMIZI."""
    once = _ref_yaz(kok)
    o1 = _g(_kaydir(fy.kare(fy.DOGRU[0]), px=24))
    o2 = _g(_kaydir(fy.kare(fy.DOGRU[0]), px=40))
    assert o1["neden"] == "aday" and o2["neden"] == "aday" and o2["yazildi"] is False, (o1, o2)
    assert o1["farkMm"] > 10.0 and o2["farkMm"] > 10.0 and abs(o2["farkMm"] - o1["farkMm"]) > 3.0, (o1, o2)
    assert _dosya(kok) == once and kok["izler"] == []


def test_KRITIK_TE3_dokunulmamis_kamera_GURULTUSU_kayit_ve_yazim_URETMEZ(kok):
    """TE-3 (Y522): ~7,4 mm'lik poz farkı (15-12'de dokunulmamış kamerada 3,2–7,8 mm "oynama" yazılıyordu) → kayıtlı poz GÜNCEL sayılır:
    "oynamış" kaydı YOK, dosya YAZILMAZ, denetim izi YOK. MUTASYON: eşik 3 mm'ye dönerse → yazılır + kayıt → KIRMIZI."""
    once = _ref_yaz(kok)
    k = _kaydir(fy.kare(fy.DOGRU[0]), px=GURULTU_KAYMA_PX)
    o = _g(k, k, k, kaynak="ekran")
    assert o["yazildi"] is False and o["kameraOynadi"] is False and o["neden"] is None, o
    assert 3.0 < o["farkMm"] < 10.0, o
    assert _dosya(kok) == once and kok["izler"] == []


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
    assert o2["yazildi"] is True and o2["kameraOynadi"] is True and o2["farkMm"] > 10.0, o2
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

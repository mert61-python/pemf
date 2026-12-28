# -*- coding: utf-8 -*-
"""KA KP9 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — HAZIRLIK BAŞINDA GEÇİCİ "Konum ölçülemedi / Kuyu konumu
ölçülemedi" İKİLİSİ.

KÖK NEDEN: ikili = aynı `kapiEylem`in iki yerde gösterimi (rozet + şerit). Hazırlığın ilk (ısınmamış) karesi engel üretiyor, sonraki ölçüm
10 sn sonra (`_ORGAN_LOCALIZE_INTERVAL_S`) → geçici uyarı ~10 sn ekranda kalıyordu.
SÖZLEŞME: (1) kapı iletisi (`kapi_eylem` / `kapi_uyari`) yalnız AYNI kodla ART ARDA 2. lokalizasyonda yayınlanır; farklı kod sayacı 1'den
başlatır, iletisiz lokalizasyon sıfırlar; hazırlık / seans başında sıfırlanır. (2) Hazırlıkta konum bulunamadıysa sonraki deneme 2 sn sonra
(seans döngüsü / mobil kare 10 sn AYNEN). YALNIZ GÖSTERİM: `localized` / hedef / sürüş kararı sayaçtan bağımsız.
"""

from __future__ import annotations

import types

import numpy as np
import pytest
from pemf_backend.ai import ai_pro_target as ai_pro_hedef
from pemf_backend.api import ai_router as air

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.shared.KD3a_verify_2cm_AIPro_100Hz_gate_action import _meta
from pemf_testkit.shared.KP_ai_router_ai_pro_loops import _Kamera, _kamera_kur


def _kapi() -> tuple:
    a = air._saglayici_cache_alanlari()
    return a["kapi_eylem"], a["kapi_uyari"]


def _geometri_meta(uzun: float, kisa: float) -> dict:
    return {"targets": [], "hata": "plate_geometry", "plaka_geometri": {"uzun_mm": uzun, "kisa_mm": kisa}}


# ── (1) aynı kodla art arda 2 lokalizasyon ─────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_ilk_engelde_ILETI_YOK_ikinci_ayni_kodda_METIN_durum_ucunda_da(monkeypatch):
    meta = _meta("kamera_oynamis")
    monkeypatch.setattr(air, "_saglayici_meta", lambda: meta)
    beklenen = ai_pro_hedef.kapi_metni("kamera_oynamis")
    assert beklenen
    ilk = air._saglayici_cache_alanlari()
    assert ilk["kapi_eylem"] == "" and ilk["kapi_uyari"] == "", ilk
    monkeypatch.setitem(air._ai_organ_cache, "kapi_eylem", ilk["kapi_eylem"])
    assert air.ai_pro_status()["kapiEylem"] == "", "ilk engelde rozet + şerit 'Konum ölçülemedi' gösterdi"
    ikinci = air._saglayici_cache_alanlari()
    assert ikinci["kapi_eylem"] == beklenen, ikinci
    monkeypatch.setitem(air._ai_organ_cache, "kapi_eylem", ikinci["kapi_eylem"])
    assert air.ai_pro_status()["kapiEylem"] == beklenen
    assert _kapi()[0] == beklenen, "engel sürerken ileti kalmalı (3. lokalizasyon)"


def test_KRITIK_FARKLI_kod_sayaci_sifirlar_ILETISIZ_lokalizasyon_da(monkeypatch):
    sira = [
        _meta("kamera_oynamis"),
        _meta("kor_bolge_on"),
        _meta("kor_bolge_on"),
        _meta("kor_bolge_on", surulebilir=True),
    ]
    sira += [_meta("kor_bolge_on"), _meta("kor_bolge_on")]
    monkeypatch.setattr(air, "_saglayici_meta", lambda: sira.pop(0))
    on = ai_pro_hedef.kapi_metni("kor_bolge_on")
    assert on and on != ai_pro_hedef.kapi_metni("kamera_oynamis")
    gorulen = [air._saglayici_cache_alanlari()["kapi_eylem"] for _ in range(6)]
    assert gorulen == ["", "", on, "", "", on], gorulen


def test_KRITIK_kapi_UYARI_da_suzulur_kimlik_KOD_olculen_mm_degil(monkeypatch):
    """KA KP1 plaka geometri iletisi ölçülen mm'yi taşır (her karede farklı) — kimlik metin olsaydı ileti HİÇ görünmezdi."""
    sira = [_geometri_meta(97.2, 60.1), _geometri_meta(96.4, 61.0)]
    monkeypatch.setattr(air, "_saglayici_meta", lambda: sira.pop(0))
    ilk = air._saglayici_cache_alanlari()
    ikinci = air._saglayici_cache_alanlari()
    assert ilk["kapi_uyari"] == "" and ilk["kapi_eylem"] == ""
    assert "96" in ikinci["kapi_uyari"] and "61" in ikinci["kapi_uyari"], ikinci


def test_kapi_kodu_HATA_onekine_bakar_surulebilir_kapida_neden_saymaz():
    assert air._kapi_kodu({"hata": "not_a_petri_plate: ayrıntı 1"}) == air._kapi_kodu(
        {"hata": "not_a_petri_plate: ayrıntı 2"}
    )
    assert air._kapi_kodu({"pemf_kapisi": {"surulebilir": True, "nedenler": ["x"]}}) == ("", "", ())
    assert air._kapi_kodu({"plaka_dogrulanmadi": "plakaYok"})[0] == "plakaYok"


def test_KRITIK_sayac_SURUSU_ETKILEMEZ_hedefler_ve_konum_aynen(monkeypatch):
    meta = {**_meta("kamera_oynamis"), "targets": [{"etiket": "A1"}], "method": "sabit_duzlem", "mm_per_px": 0.5}
    monkeypatch.setattr(air, "_saglayici_meta", lambda: meta)
    a = air._saglayici_cache_alanlari()
    assert (
        a["kapi_eylem"] == ""
        and a["targets"] == [{"etiket": "A1"}]
        and a["method"] == "sabit_duzlem"
        and a["mm_per_px"] == 0.5
    )


# ── hazırlık / seans başında sıfırlama ─────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def ns(monkeypatch, tmp_path):
    o = ap.kur(monkeypatch, tmp_path)
    try:
        yield o
    finally:
        ap.dongu_bitir(o.air)
        o.geri()
        o.c.close()


def _kirli() -> dict:
    return {"kod": ("", "", ("kamera_oynamis",)), "sayi": 1, "engelli": 2}  # TE-6: engelli sayacı da sıfırlanmalı


def test_KRITIK_yeni_HAZIRLIK_sayaci_SIFIRLAR(ns, monkeypatch):
    monkeypatch.setattr(ns.air, "_ai_hazirlik_active", True)  # önizleme çalışıyor → iş parçacığı açılmaz (yalnız ayar)
    monkeypatch.setattr(ns.air, "_ai_hazirlik_thread", None)
    ns.air._kapi_ardisik.update(_kirli())
    r = ns.c.post("/api/ai/pro/hazirlik/baslat", json={"organ_id": 0, "model": "kedi"})
    assert r.status_code == 200, r.text[:300]
    assert ns.air._kapi_ardisik == {"kod": None, "sayi": 0, "engelli": 0}, (
        "önceki önizlemenin engeli yeni hazırlığın ilk karesinde gösterilirdi"
    )


def test_KRITIK_seans_BASLANGICI_sayaci_SIFIRLAR(ns):
    ns.air._kapi_ardisik.update(_kirli())
    _, r = ap.onayli_baslat(ns)
    assert r.status_code == 200, r.text[:300]
    assert ns.air._kapi_ardisik == {"kod": None, "sayi": 0, "engelli": 0}


# ── (2) hazırlıkta konumsuz ölçümden 2 sn sonra yeniden ölçüm ───────────────────────────────────────────────────────────────
class _Saat:
    def __init__(self):
        self.t = 1000.0

    def time(self):
        return self.t

    def monotonic(self):
        return self.t

    def sleep(self, s):
        return None


def _hazirlik_kos(monkeypatch, adimlar, sonuclar, aralik=10.0):
    """Hazırlık döngüsü: her kare okunurken saat `adimlar[i]` sn ilerler; lokalizasyon `sonuclar`dan `localized` döndürür. Dönüş: ölçüm
    anları (döngü başından sn)."""
    saat = _Saat()
    kareler = [np.zeros((48, 64, 3), np.uint8) for _ in adimlar]

    def _bitir():
        air._ai_hazirlik_active = False

    kamera = _Kamera(kareler, _bitir)
    adim = iter(adimlar)
    oku = kamera.read

    def _oku():
        saat.t += next(adim)
        return oku()

    kamera.read = _oku
    _kamera_kur(monkeypatch, kamera)
    monkeypatch.setattr(air, "time", types.SimpleNamespace(time=saat.time, monotonic=saat.monotonic, sleep=saat.sleep))
    monkeypatch.setattr(air.cabin_camera, "KARE_KARARLILIK_SN", 0.0)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(air, "_ORGAN_LOCALIZE_INTERVAL_S", aralik)
    olcumler = []
    sonuc = iter(sonuclar)

    def _lokalize(kare, oid):
        olcumler.append(round(saat.t - 1000.0, 2))
        return next(sonuc), 1.0, 2.0, 3.0, 0.9, None, True, None

    monkeypatch.setattr(air, "_localize_organ", _lokalize)
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": False, "organ_id": -1, "at": 0.0})
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", True)
    monkeypatch.setattr(air, "_ai_hedef_modeli", "kedi")
    air._ai_hazirlik_loop()
    return olcumler


def test_KRITIK_hazirlikta_KONUMSUZ_olcumden_2_sn_sonra_yeniden_olcer(monkeypatch):
    assert air._HAZIRLIK_YENIDEN_OLCUM_S == 2.0
    # kareler t = 1, 2, 2.9, 3.1, 4, 5.2 … — ilk ölçüm t=1 (yeniden konumla), konum yok → t ≥ 3 ilk kare (3.1) → yine yok → t ≥ 5.1 (5.2)
    olcumler = _hazirlik_kos(monkeypatch, [1.0, 1.0, 0.9, 0.2, 0.9, 1.2, 0.5], [False, False, True])
    assert olcumler == [1.0, 3.1, 5.2], olcumler


def test_KARSIT_hazirlikta_KONUM_bulununca_aralik_10_sn_AYNEN(monkeypatch):
    olcumler = _hazirlik_kos(monkeypatch, [1.0, 2.5, 3.0, 4.0, 0.4, 0.2], [True, True])
    assert olcumler == [1.0, 11.1], olcumler  # t=3.5 / 6.5 / 10.5'te ölçülmez; 11.1 - 1.0 ≥ 10


def test_hazirlik_araligi_URETIM_araligindan_BUYUK_olmaz(monkeypatch):
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": False})
    monkeypatch.setattr(air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)  # testlerin "her kare ölç" aparatı bozulmaz
    assert air._hazirlik_olcum_araligi() == 0.0
    monkeypatch.setattr(air, "_ORGAN_LOCALIZE_INTERVAL_S", 10.0)
    assert air._hazirlik_olcum_araligi() == 2.0
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": True})
    assert air._hazirlik_olcum_araligi() == 10.0


def test_KARSIT_SEANS_dongusu_ve_MOBIL_kare_yolu_hazirlik_araligini_KULLANMAZ():
    """2 sn yeniden ölçüm YALNIZ hazırlıkta — seansın aralığı ayrıdır (BG76: `_seans_olcum_araligi`, davranış testi
    `test_lost_target_stops_within_ten_seconds.py`)."""
    import inspect

    assert "_hazirlik_olcum_araligi()" in inspect.getsource(air._ai_hazirlik_loop)
    for f in (air._ai_pro_loop, air.ai_pro_frame):
        kaynak = inspect.getsource(f)
        assert "_hazirlik_olcum_araligi" not in kaynak and ">= _seans_olcum_araligi()" in kaynak, f.__name__

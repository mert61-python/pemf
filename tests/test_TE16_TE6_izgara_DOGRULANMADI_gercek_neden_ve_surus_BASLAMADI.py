# -*- coding: utf-8 -*-
"""TE-16 (sahip 16-12; tezgâh 15-12 seans #65) + TE-6 (15-12 KAM KP9 / KP6) — AI Pro petri NEDEN metinleri.

ÖLÇÜLEN (15-12, KOŞULSUZ, plaka 180° ters, hedef C3): `PETRI PLAKA MAKULLİK REDDİ` (ecc_ok False, n_inliers 1–12) ile AYNI saniyelerde
`petri ODAK planı ENGELLİ (kuyuYok)` ×11 → panel "Seçilen kuyu (C3) plaka ızgarasında yok — Kuyuyu kare üstünde yeniden seçin" + "Kuyu ✓
Bulundu %99" + "bobinler durduruldu … kendiliğinden devam eder"; seans HİÇ sürmedi, aynı plaka + aynı C3 #66'da sürdü ("yeniden seç" çözüm
değildi). Koşulsuz kipte makullik reddi analizi bitirmez (`pipeline.py` `kosulsuz_makullik` uyarısı), eşik altı hücre kuyu sayılmaz → C3 "yok".
TE-6: Koşullu kipte ekranda "Kuyu aralığı … (%?)" (durum ucu metni ölçüsüz yeniden kuruyordu) ve ret nedeni kare kare değişince (`kuyu_araligi_
sapti` ↔ `few_candidates`) "aynı kodla art arda 2" (KA KP9) hiç tutmadı → 41 sn "kuyu aranıyor…", neden YOK.

SÖZLEŞME: sürme kapısı AYNEN (ikisi de ENGEL, duty 0). `kuyuYok` yalnız ızgarası DOĞRULANMIŞ karede; doğrulanmamış karede (ya da sabit numune
referansı doğrulanmamış kareden kurulduysa) neden `izgaraOturmadi` + SAYI + eylem, "yeniden seçin" YOK · panel "✓ Bulundu" demez (WS + status
`izgaraDogrulanmadi`) · seansta hiç sürüş yoksa "sürüş BAŞLAMADI" (Sürdür ister — TE-4) · "%?" hiç görünmez · kod değişse de art arda 3 engelli
lokalizasyondan sonra neden görünür · ret iletisinde doğrulanan kuyu sayısı. GERÇEK: sağlayıcının `localize`i (sahte CV sonucu), `_odak_predict`,
`_sabit_numune_neden_metni`, `_saglayici_cache_alanlari`, `/api/ai/pro/status`, katalog (TR + EN).
"""

from __future__ import annotations

import contextlib
import types

import numpy as np
import pytest
from petri_plaka_aparati import plaka_adaylari

KARE = np.zeros((8, 8, 3), dtype=np.uint8)
UYARI_MAKULLIK = "kosulsuz_makullik: not_a_petri_plate - makullik denetimi reddetti, analiz surduruldu"

#: 15-12 seans #65 günlük dizisi (19:17:00–:37, NOTLAR / SURUM-242 TE-16): makullik reddi ölçümleri — ecc_ok False, n_inliers 1–12.
GUNLUK_1512 = [(False, 1), (False, 2), (False, 4), (False, 7), (False, 9), (False, 12)]


@contextlib.contextmanager
def _dil(dil):
    from utils import ceviri

    jeton = ceviri.istek_dili_var.set(dil)
    try:
        yield
    finally:
        ceviri.istek_dili_var.reset(jeton)


def _plaus(ecc_ok, n_inliers, en_az=2):
    return {
        "kip": "plaka",
        "measurable": True,
        "n_inliers": n_inliers,
        "ecc_ok": ecc_ok,
        "fit_score": 0.2,
        "thresholds": {"min_dogrulanmis": en_az, "ecc_gerekli": True},
    }


def _sonuc(warnings=(), plaus=None):
    return types.SimpleNamespace(
        success=True,
        error="",
        method="sabit_duzlem",
        mm_per_px=0.5,
        warnings=list(warnings),
        plausibility=plaus,
        pemf_valid=True,
        reliable=False,
        coord_frame="cabin_plane",
        layout={},
    )


def _saglayici(kareler):
    """kareler: [(adaylar, warnings, plausibility), …] — her `localize` bir kare tüketir (OTB T-6 düzeneği)."""
    from servers import ai_pro_hedef as hedef

    sira = list(kareler)
    simdiki = {}

    class _Hat:
        def process_image(self, frame, **k):
            adaylar, uyari, plaus = sira.pop(0)
            simdiki["adaylar"] = adaylar
            return _sonuc(uyari, plaus), {}

    class _S(hedef.PetriSaglayici):
        def _onbellek(self):
            return {"cfg": None}

        def _pipeline_kur(self, cache):
            return _Hat()

        def _overlay(self, pl, ctx, result):
            return None

        def _egitim_araligi(self):
            raise RuntimeError("aralık yok")

        def _adaylar(self, result):
            return [dict(a) for a in simdiki["adaylar"]]

    s = _S()
    s.kosulsuz = True
    return s


def _c3siz():
    return plaka_adaylari(eksik=("C3", "D4", "D5", "D6"))  # 20 kuyu (15-12 karesi: "Kuyucuk 20"), C3 eşik altında


def _kuyu_yok_tahmini(monkeypatch, s, hedef_etiket="C3"):
    """`odak_plani` ürünün kip girdisi gibi `kuyuYok` engeli döndürür (ODAK alan modeli bu dosyanın konusu değil); `_odak_predict` GERÇEK."""
    from servers import ai_pro_hedef as hedef

    monkeypatch.setattr(hedef, "surus_kipi_maskesi", lambda: 0x60)
    monkeypatch.setattr(
        hedef, "odak_plani", lambda *a, **k: hedef._odak_engeli("KUYUCUK", "kuyuYok", 1.4, {"hedef": hedef_etiket})
    )
    hedef.odak_ayarla(s, {"doz_mT": 1.4, "kip": "KUYUCUK"}, f"Kuyu {hedef_etiket}")
    return hedef._odak_predict(s, 0.0, 0.0, 0.0, 0)


# ── ızgara doğrulama ölçümü ──────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_makullik_reddi_KOSULSUZ_karede_IZGARA_DOGRULANMADI_olcumuyle_meta_da():
    s = _saglayici([(_c3siz(), [UYARI_MAKULLIK], _plaus(False, 12))])
    s.localize(KARE, 0)
    meta = s.son_lokalizasyon_meta()
    assert meta.get("izgara_dogrulanmadi") == {"eslesen": 12, "en_az": 2, "ecc": False}, meta.get("izgara_dogrulanmadi")
    assert meta.get("plaka_eslesen") == 12


def test_KARSIT_makul_karede_IZGARA_DOGRULANMADI_YOK_ve_bozuk_olcum_SAYI_UYDURMAZ():
    from servers import ai_pro_hedef as hedef

    assert hedef.izgara_dogrulanmadi_olcumu(_sonuc((), _plaus(True, 20))) is None
    assert hedef.izgara_dogrulanmadi_olcumu(types.SimpleNamespace(warnings=None, plausibility=None)) is None
    bozuk = _sonuc([UYARI_MAKULLIK], {"n_inliers": True, "ecc_ok": "hayir", "thresholds": "x"})
    assert hedef.izgara_dogrulanmadi_olcumu(bozuk) == {"eslesen": None, "en_az": None, "ecc": None}
    assert hedef.izgara_dogrulanmadi_olcumu(_sonuc([UYARI_MAKULLIK], None)) == {
        "eslesen": None,
        "en_az": None,
        "ecc": None,
    }
    assert hedef._plaka_eslesen(_sonuc((), {"kip": "tekil", "n_inliers": 3})) is None


# ── TE-16: kuyuYok → izgaraOturmadi (yalnız doğrulanmamış ızgarada) ──────────────────────────────────────────────────────────
@pytest.mark.parametrize("ecc, n", GUNLUK_1512)
def test_KRITIK_1512_dizisi_makullik_reddi_ve_kuyuYok_AYNI_turda_neden_IZGARA_OTURMADI(monkeypatch, ecc, n):
    s = _saglayici([(_c3siz(), [UYARI_MAKULLIK], _plaus(ecc, n))])
    s.localize(KARE, 0)
    D, P, _e = _kuyu_yok_tahmini(monkeypatch, s)
    assert not any(D), "sürme kapısı AYNEN: doğrulanmamış kuyu SÜRÜLMEZ"
    plan = s.son_odak_engel
    assert plan["engel"] == "izgaraOturmadi", plan
    from servers import ai_pro_hedef as hedef

    tr = hedef.odak_engel_metni(plan, dil="tr")
    assert "ızgarası bu karede oturmadı" in tr and "C3" in tr and f"{n} kuyu eşleşti" in tr, tr
    assert "yeniden seçin" not in tr and "?" not in tr, tr
    en = hedef.odak_engel_metni(plan, dil="en")
    assert "did not fit" in en and f"{n} wells matched" in en and "select the well again on the frame" not in en, en


def test_KARSIT_dogrulanmis_IZGARADA_kuyuYok_AYNEN_yeniden_secin_der(monkeypatch):
    s = _saglayici([(_c3siz(), [], _plaus(True, 20))])
    s.localize(KARE, 0)
    _kuyu_yok_tahmini(monkeypatch, s)
    assert s.son_odak_engel == {"engel": "kuyuYok", "engel_ek": {"hedef": "C3"}}
    from servers import ai_pro_hedef as hedef

    assert "yeniden seçin" in hedef.odak_engel_metni(s.son_odak_engel, dil="tr")


def test_KRITIK_sabit_numune_REFERANSI_dogrulanmamis_kareden_kurulduysa_makul_karede_de_neden_IZGARA(monkeypatch):
    """Sabit numune referansı makullik reddi olan (ızgarası doğrulanmamış) kareden kurulduysa sonraki örtüşen karede plan referanstan →
    makul karede de neden "ızgara oturmadı" (referansın ölçümüyle); yeni seans referansı sıfırlar. R4-B.5: C3'süz kare referans OLMAZ
    (15-12 #65'in kökü — `test_R4B5_…`); referans C3'ün göründüğü (burada doğrulanmamış) kareden kurulur."""
    from servers import ai_pro_hedef as hedef

    s = _saglayici(
        [
            (_c3siz(), [UYARI_MAKULLIK], _plaus(False, 7)),
            (plaka_adaylari(), [UYARI_MAKULLIK], _plaus(False, 7)),
            (_c3siz(), [], _plaus(True, 20)),
        ]
    )
    hedef.odak_ayarla(s, {"doz_mT": 1.4, "kip": "KUYUCUK"}, "Kuyu C3")
    s.localize(KARE, 0)
    assert s._sabit_izgara is None, "C3'süz kare referans olmamalı (R4-B.5)"
    s.localize(KARE, 0)
    assert s._sabit_izgara is not None and s._sabit_izgara_dogrulanmadi == {"eslesen": 7, "en_az": 2, "ecc": False}
    s.localize(KARE, 0)
    meta = s.son_lokalizasyon_meta()
    assert meta.get("izgara_dogrulanmadi") == {"eslesen": 7, "en_az": 2, "ecc": False}, meta
    assert hedef.kuyu_yok_plani(meta, "C3")["engel"] == "izgaraOturmadi"
    hedef.odak_ayarla(s, None)
    assert s._sabit_izgara is None and s._sabit_izgara_dogrulanmadi is None


def test_KRITIK_propose_kuyuYok_yolu_da_IZGARA_neden_ve_olcum_metinleri_UC_KOL():
    from servers import ai_pro_hedef as hedef

    assert hedef.kuyu_yok_plani({"izgara_dogrulanmadi": None}, "B2") == {
        "engel": "kuyuYok",
        "engel_ek": {"hedef": "B2"},
    }
    p = hedef.kuyu_yok_plani({"izgara_dogrulanmadi": {"eslesen": 1, "en_az": 2, "ecc": True}}, "B2")
    assert "yalnız 1 kuyu doğrulandı, en az 2 gerekli" in hedef.odak_engel_metni(p, dil="tr")
    p = hedef.kuyu_yok_plani({"izgara_dogrulanmadi": {"eslesen": None, "en_az": None, "ecc": False}}, "B2")
    assert "(ince hizalama başarısız)" in hedef.odak_engel_metni(p, dil="tr")
    p = hedef.kuyu_yok_plani({"izgara_dogrulanmadi": {"eslesen": None, "en_az": None, "ecc": None}}, "B2")
    assert "ızgara ölçümü okunamadı" in hedef.odak_engel_metni(p, dil="tr")
    assert "grid measurement could not be read" in hedef.odak_engel_metni(p, dil="en")


# ── TE-16: hiç sürülmemiş seansta "sürüş BAŞLAMADI" ─────────────────────────────────────────────────────────────────────────
def _neden(monkeypatch, surdu, dil="tr"):
    from servers import ai_pro_surus_muhasebesi as muh
    from servers import ai_router as air

    monkeypatch.setattr(air, "_muhasebe_sid", lambda: 4242)
    muh.basla(4242)
    if surdu:
        muh.surdu(4242)
    plan = {"engel": "izgaraOturmadi", "engel_ek": {"hedef": "C3", "eslesen": 9, "en_az": 2, "ecc": False}}
    return air._sabit_numune_neden_metni(plan, dil=dil)


def test_KRITIK_hic_SURULMEMIS_seansta_SURUS_BASLAMADI_ve_IZGARA_nedeni_TR_EN(monkeypatch):
    tr = _neden(monkeypatch, surdu=False)
    assert "sürüş BAŞLAMADI" in tr and "ızgarası bu karede oturmadı" in tr and "Sürdür" in tr, tr
    assert "durduruldu" not in tr and "kendiliğinden devam eder" not in tr and "yeniden seçin" not in tr, tr
    en = _neden(monkeypatch, surdu=False, dil="en")
    assert "NOT STARTED" in en and "Resume" in en and "were stopped" not in en, en


def test_KARSIT_SURULMUS_seansta_DURDURULDU_metni_AYNEN_ve_muhasebe_bilinmiyorsa_eski_metin(monkeypatch):
    tr = _neden(monkeypatch, surdu=True)
    assert "bobinler durduruldu" in tr and "BAŞLAMADI" not in tr, tr
    from servers import ai_pro_surus_muhasebesi as muh
    from servers import ai_router as air

    assert muh.surdu_mu(None) is None and muh.surdu_mu(987654) is None
    monkeypatch.setattr(air, "_muhasebe_sid", lambda: None)
    assert "bobinler durduruldu" in air._sabit_numune_neden_metni(None, dil="tr")


# ── TE-16: panel "✓ Bulundu" yerine "Doğrulanmadı" — önbellek + status ucu ───────────────────────────────────────────────────
def test_KRITIK_onbellek_ve_STATUS_izgaraDogrulanmadi_tasir_kalite_ve_kamera_kopunca_TEMIZLER(monkeypatch):
    from servers import ai_router as air

    olcum = {"eslesen": 3, "en_az": 2, "ecc": False}
    monkeypatch.setattr(air, "_saglayici_meta", lambda: {"targets": [], "izgara_dogrulanmadi": olcum})
    alan = air._saglayici_cache_alanlari()
    assert alan["izgara_dogrulanmadi"] == olcum
    monkeypatch.setitem(air._ai_organ_cache, "izgara_dogrulanmadi", olcum)
    assert air.ai_pro_status()["izgaraDogrulanmadi"] is True, "status ucu ızgara bayrağını taşımadı"
    kal = air._kalite_alanlari("karanlik")
    assert "izgara_dogrulanmadi" in kal and kal["izgara_dogrulanmadi"] is None, (
        f"kalite karesi bayrağı temizlemedi: {kal}"
    )
    monkeypatch.setattr(air, "_saglayici_meta", lambda: {"targets": [], "izgara_dogrulanmadi": "bozuk"})
    assert air._saglayici_cache_alanlari()["izgara_dogrulanmadi"] is None
    monkeypatch.setitem(air._ai_organ_cache, "izgara_dogrulanmadi", None)
    assert air.ai_pro_status()["izgaraDogrulanmadi"] is False, "bayrak kalkınca status hâlâ True"


def test_KRITIK_kamera_KOPUNCA_izgara_bayragi_kalkar(monkeypatch):
    from servers import ai_router as air

    monkeypatch.setitem(air._ai_organ_cache, "izgara_dogrulanmadi", {"eslesen": 1, "en_az": 2, "ecc": False})
    monkeypatch.setitem(air._ai_organ_cache, "kamera_koptu", False)
    air._kamera_koptu_isaretle()
    assert air._ai_organ_cache.get("izgara_dogrulanmadi") is None


# ── TE-6: "%?" yok · art arda engelli → neden görünür · doğrulanan kuyu sayısı ───────────────────────────────────────────────
def _kapi_meta(kod, olcum=None):
    from servers import ai_pro_hedef as hedef

    kapi = {
        "surulebilir": False,
        "nedenler": [kod],
        "mesajlar": [{"kod": kod, "metin": "hocanın metni"}],
        "eylem": "hocanın metni",
    }
    return {"method": "sabit_duzlem", "targets": [], "pemf_kapisi": hedef.kapi_cevir(kapi, olcum)}


def test_KRITIK_durum_ucu_kuyu_araligi_metni_OLCULEN_sapmayi_soyler_yuzde_soru_YOK(monkeypatch):
    from servers import ai_router as air

    meta = _kapi_meta("kuyu_araligi_sapti", {"kuyu_araligi": {"sapma": 0.093}})
    monkeypatch.setattr(air, "_saglayici_meta", lambda: meta)
    air._kapi_ardisik_sifirla()
    air._saglayici_cache_alanlari()
    eylem = air._saglayici_cache_alanlari()["kapi_eylem"]
    assert "%9,3" in eylem and "?" not in eylem, eylem


def test_KRITIK_olcusuz_kuyu_araligi_metni_SORU_isareti_basmaz_TR_EN():
    from servers import ai_pro_hedef as hedef

    for olcum in (
        None,
        {},
        {"kuyu_araligi": {"sapma": None}},
        {"kuyu_araligi": {"sapma": float("nan")}},
        {"kuyu_araligi": {"sapma": True}},
    ):
        tr = hedef.kapi_metni("kuyu_araligi_sapti", olcum)
        assert "?" not in tr and "Kuyu aralığı beklenenden farklı ölçüldü" in tr, tr
    with _dil("en"):
        en = hedef.kapi_metni("kuyu_araligi_sapti", None)
    assert "?" not in en and "well spacing" in en, en
    assert "%4,0" in hedef.kapi_metni("kuyu_araligi_sapti", {"kuyu_araligi": {"sapma": 0.04}})


def test_KRITIK_ret_nedeni_kare_kare_DEGISSE_de_ucuncu_engelli_lokalizasyonda_NEDEN_gorunur(monkeypatch):
    """15-12 16:30 Koşullu: `kuyu_araligi_sapti` 10× / `few_candidates` 8× art arda karışık → KA KP9 "aynı kodla 2" hiç tutmadı."""
    from servers import ai_router as air

    sira = [
        _kapi_meta("kuyu_araligi_sapti", {"kuyu_araligi": {"sapma": 0.091}}),
        _kapi_meta("few_candidates"),
        _kapi_meta("kuyu_araligi_sapti", {"kuyu_araligi": {"sapma": 0.088}}),
        _kapi_meta("few_candidates"),
    ]
    monkeypatch.setattr(air, "_saglayici_meta", lambda: sira.pop(0))
    air._kapi_ardisik_sifirla()
    g = [air._saglayici_cache_alanlari() for _ in range(4)]
    assert (g[0]["kapi_eylem"], g[0]["kapi_uyari"]) == ("", ""), "KA KP9: ilk engelde ileti YOK (AYNEN)"
    assert (g[1]["kapi_eylem"], g[1]["kapi_uyari"]) == ("", "")
    assert "%8,8" in g[2]["kapi_eylem"], g[2]
    assert "Kuyu ızgarası doğrulanamadı" in g[3]["kapi_uyari"], g[3]


def test_KARSIT_iletisiz_lokalizasyon_engelli_sayacini_da_SIFIRLAR(monkeypatch):
    from servers import ai_router as air

    sira = [
        _kapi_meta("kuyu_araligi_sapti", {"kuyu_araligi": {"sapma": 0.09}}),
        _kapi_meta("few_candidates"),
        {"targets": []},
        _kapi_meta("kuyu_araligi_sapti", {"kuyu_araligi": {"sapma": 0.09}}),
        _kapi_meta("few_candidates"),
    ]
    monkeypatch.setattr(air, "_saglayici_meta", lambda: sira.pop(0))
    air._kapi_ardisik_sifirla()
    g = [air._saglayici_cache_alanlari() for _ in range(5)]
    assert all(x["kapi_eylem"] == "" and x["kapi_uyari"] == "" for x in g), g


@pytest.mark.parametrize("dil, parca", [("tr", "Doğrulanan kuyu: 1."), ("en", "Verified wells: 1.")])
def test_KRITIK_makullik_reddi_ve_few_candidates_iletisi_DOGRULANAN_kuyu_SAYISIYLA(dil, parca):
    from servers import ai_pro_hedef as hedef

    with _dil(dil):
        m1 = hedef.kapi_uyari_metni(None, "not_a_petri_plate", {"plaka_eslesen": 1})
        kapi = {"surulebilir": False, "nedenler": ["few_candidates"]}
        m2 = hedef.kapi_uyari_metni(kapi, "", {"plaka_eslesen": 1})
        m3 = hedef.kapi_uyari_metni(kapi, "", {"plaka_eslesen": None})
    assert m1.endswith(parca) and m2.endswith(parca), (m1, m2)
    assert "1." not in m3[-3:] and m3 == m2[: -len(parca) - 1], m3


# ── GERÇEK döngü (ODD B-1 düzeneği: GERÇEK onay + `ai-pro-dongu` + GERÇEK HC kayıtçı kuyruk) ─────────────────────────────────
def test_KRITIK_GERCEK_dongu_HIC_SURULMEYEN_seans_WS_SURUS_BASLAMADI_ve_izgaraDogrulanmadi_bobin_SURULMEZ(
    monkeypatch, tmp_path
):
    import ai_pro_aparati as ap
    from test_ODD_B1_petri_SABIT_NUMUNE_son_plan_tolerans_Y300 import _calistir, _son_ws, _teldeki_duty

    with _calistir(monkeypatch, tmp_path, pencere_s=0.5) as (ns, durum):
        durum["mod"] = "engel"  # seans başından plan ENGELLİ (15-12 #65: STM D hep 0)
        _pid, r = ap.onayli_baslat(ns, organ=1, model="petri")
        assert r.status_code == 200, r.text[:300]
        olcum = {"eslesen": 4, "en_az": 2, "ecc": False}
        monkeypatch.setattr(ns.air, "_saglayici_meta", lambda: {"targets": [], "izgara_dogrulanmadi": olcum})
        assert ap.bekle(lambda: "BAŞLAMADI" in str(_son_ws(ns).get("surusDurduNeden") or ""), 10), _son_ws(ns)
        assert ap.bekle(lambda: _son_ws(ns).get("izgaraDogrulanmadi") is True, 5), _son_ws(ns)
        assert "durduruldu" not in _son_ws(ns)["surusDurduNeden"]
        assert not any(_teldeki_duty(ns)), "hiç sürülmeyen seansta bobine duty>0 gitti"
        assert ns.air.ai_pro_status()["izgaraDogrulanmadi"] is True, "status ucu döngüdeki ızgara bayrağını taşımadı"

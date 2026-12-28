# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KD · Y259 / Y260 — kabin kalibrasyonu UÇLARI ve araştırma SÜRÜŞ KAPISI (arka uç, gerçek uçlar, TestClient).

SÖZLEŞME (istem 44 §2–§3): araştırma modeli (petri / fantom) AI Pro önerisi, BAŞLATMASI ve sürüş-anı mühür denetimi GEÇERLİ sabit
düzlem kalibrasyonu ister — yok / bozuk / seçili kamera kalibrasyon kamerası değil / fantomda kalınlık girilmemiş → 409 (neden + eylem,
istek dilinde) ve onay TÜKETİLMEZ. Kedi bu kapıya tabi değil. Kalibrasyon ekranının uçları (KD-2 çok konumlu): kare (kuyular otomatik,
sunucuda saklanır) → ≥ 2 konum hesapla → kaydet (lens uyarısı AÇIK onay; denetim izi) → doğrula (merkez ≤ 1 cm) → fantom ayarı ·
numune tabanı · kalibre etmeden devam; seans sürerken değişiklik 409. Kamera kimliği (ad + VID/PID) indeks yerine karşılaştırılır.
Sahte EN ALT katta: kabin kamerası karesi gerçek izdüşümle çizilen sentetik kabin (`fixed_plane_scene.py`); sağlayıcı sahte; veri kökü
testin geçici dizini; denetim izi DB çağrı sınırında kaydedici.
"""

from __future__ import annotations

import numpy as np
import pytest

import pemf_testkit
from pemf_testkit import fixed_plane_scene as sh
from pemf_testkit import i18n_helper as iy
from pemf_testkit.kd_calibration_helper import (
    odak_tahminci,  # noqa: F401  ODAK sahtesi (bu dosya DÜZLEM kapısını ölçer; ODAK test_ODK_*)
)
from pemf_testkit.shared.KD_calibration_ends_and_drive_gate import (
    BASKA,
    SAG,
    SOL,
    _govde,
    _iki_kare,
    _kalibre,
    _kare,
    _olcumler,
    env,
)


def _kapi_tr(anahtar: str, dil: str = "tr") -> str:
    return iy.katalog("sunucu", dil)[anahtar]


# ═══ Sürüş kapısı ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════


def test_KRITIK_oneri_KALIBRASYON_YOKSA_409_eylem_metni_TR_ve_EN(env):
    env["taze"]("petri")
    c = env["client"]
    r = c.post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"})
    assert r.status_code == 409 and r.json()["detail"] == _kapi_tr("ai.pemf.kapi.kalibrasyonYok"), r.text
    r = c.post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"}, headers={"X-PEMF-Dil": "en"})
    assert r.status_code == 409 and r.json()["detail"] == _kapi_tr("ai.pemf.kapi.kalibrasyonYok", "en"), r.text


def test_KARSIT_gecerli_kalibrasyonla_oneri_KALIBRASYON_kapisindan_gecer(env):
    _kalibre(env)
    env["taze"]("petri")
    r = env["client"].post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"})
    assert r.status_code == 200, r.text


def test_KRITIK_secili_kamera_KALIBRASYON_kamerasi_degilse_409(env):
    _kalibre(env)
    env["secim"]["indeks"] = 0
    env["taze"]("petri")
    r = env["client"].post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"})
    assert r.status_code == 409 and r.json()["detail"] == _kapi_tr("ai.pemf.kapi.kameraFarkli"), r.text


def test_KRITIK_BOZUK_kalibrasyon_409(env):
    from pemf_ai.cv_common import fixed_plane as sd

    _kalibre(env)
    (sd.klasor(env["kok"]) / sd.DOSYA_ADI).write_text("{bozuk", encoding="utf-8")
    env["taze"]("petri")
    r = env["client"].post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"})
    assert r.status_code == 409 and r.json()["detail"] == _kapi_tr("ai.pemf.kapi.kalibrasyonBozuk"), r.text


def test_KRITIK_fantom_KALINLIK_girilmeden_409_girilince_gecer(env):
    _kalibre(env)
    env["taze"]("fantom")
    c = env["client"]
    r = c.post("/api/ai/pro/propose", json={"organ_id": 1, "model": "fantom"})
    assert r.status_code == 409 and r.json()["detail"] == _kapi_tr("ai.pemf.kapi.fantomAyariYok"), r.text
    assert (
        c.post("/api/ai/pro/kalibrasyon/fantom", json={"kalinlikCm": 3.0, "tumorDerinligiCm": 0.5}).status_code == 200
    )
    env["taze"]("fantom")
    assert c.post("/api/ai/pro/propose", json={"organ_id": 1, "model": "fantom"}).status_code == 200


def test_KRITIK_baslatma_KALIBRASYON_YOKSA_409_ve_onay_TUKETILMEZ(env, monkeypatch):
    from pemf_backend.ai import ai_approval

    tuketilen: list = []
    monkeypatch.setattr(
        ai_approval, "dogrula", lambda pid: {"specs": {"model": "petri", "organ_id": 1, "duration_minutes": 1}}
    )
    monkeypatch.setattr(ai_approval, "consume", lambda pid: tuketilen.append(pid) or {})
    r = env["client"].post("/api/ai/pro/start", json={"proposal_id": "p-kd"})
    assert r.status_code == 409 and r.json()["detail"] == _kapi_tr("ai.pemf.kapi.kalibrasyonYok"), r.text
    assert tuketilen == [], "başlamayan seans hekimin onayını tüketti"


def test_KRITIK_SURUS_ANINDA_kalibrasyon_denetlenir_kedi_TABI_DEGIL(env):
    from pemf_ai.cv_common import fixed_plane as sd

    air = env["air"]
    hedef = env["hedef"]
    air._ai_hedef_modeli = "petri"
    orj = hedef.saglayici_al
    try:
        hedef.saglayici_al = lambda m=None: hedef.SAGLAYICILAR["petri"]
        air_aktif = getattr(air, "_aktif_saglayici")
        assert air_aktif().ad == "petri"
        assert air._muhur_surulebilir_mi({"model": "petri"}) is False, "kalibrasyon yokken mühür sürülebilir sayıldı"
        _kalibre(env)
        assert air._muhur_surulebilir_mi({"model": "petri"}) is True
        (sd.klasor(env["kok"]) / sd.DOSYA_ADI).unlink()  # seans sürerken kalibrasyon silindi
        assert air._muhur_surulebilir_mi({"model": "petri"}) is False
    finally:
        hedef.saglayici_al = orj
    air._duzlem_kalibrasyonu_kapisi(
        hedef.SAGLAYICILAR["kedi"]
    )  # kedi: kalibrasyonsuz da 409 YOK (kapatma bayrağı ayrı kapı)


def test_KRITIK_ACIL_DURDUR_kalibrasyon_kapisina_BAGLI_DEGIL():

    kok = pemf_testkit.kok()
    api = (kok / "backend" / "server" / "src" / "pemf_backend" / "api" / "api_server.py").read_text(encoding="utf-8")
    assert "_duzlem_kalibrasyonu_kapisi" not in api and "duzlem_surus_engeli" not in api
    router = (kok / "backend" / "server" / "src" / "pemf_backend" / "api" / "ai_router.py").read_text(encoding="utf-8")
    bas = router.index('@ai_router.post("/api/ai/pro/stop")')
    son = router.index("@ai_router.post", bas + 10)
    assert "_duzlem_kalibrasyonu_kapisi" not in router[bas:son], "AI Pro STOP kalibrasyon kapısına bağlandı"


# ═══ Kalibrasyon uçları ════════════════════════════════════════════════════════════════════════════════════════════════════════════


def test_KRITIK_kare_KUYULAR_otomatik_hesapla_kaydet_IKI_konum_ve_DENETIM_izi(env):
    from pemf_ai.cv_common import fixed_plane as sd

    c = env["client"]
    assert c.get("/api/ai/pro/kalibrasyon").json()["gecerli"] is False
    k = _kare(env, SOL)
    assert (k["genislik"], k["yukseklik"]) == (sh.W, sh.H) and k["kareKimligi"] and k["image_base64"]
    assert k["plaka"]["kuyuSayisi"] == 24 and len(k["plaka"]["kosePx"]) == 4, k["plaka"]
    kareler = [(k["kareKimligi"], SOL), (_kare(env, SAG)["kareKimligi"], SAG)]
    h = c.post("/api/ai/pro/kalibrasyon/hesapla", json=_govde(env, kareler)).json()
    # Çizilmiş kare (JPEG + Hough) tespit gürültüsü eğime yansır: lens yatayda ~1 cm (eşik 2 cm); ölçüm uyumu < 1 mm adlandırmayı kanıtlar.
    assert (
        h["gecerli"] is True
        and h["izdusumHatasiPx"] < 1.5
        and h["lensYatayFarkiCm"] < 1.5
        and h["lensUyarisi"] is False
    ), h
    assert h["olcumUyumuMm"] < 1.5, h
    assert h["yayilimCm"] >= 20.0 and len(h["konumlar"]) == 2 and h["gorusAlani"]["onCm"] is not None, h
    assert not (sd.klasor(env["kok"]) / sd.DOSYA_ADI).exists(), "hesapla KAYDETMEMELİ"
    r = c.post("/api/ai/pro/kalibrasyon/kaydet", json=_govde(env, kareler))
    assert r.status_code == 200 and r.json()["durum"]["gecerli"] is True and r.json()["durum"]["konumSayisi"] == 2, (
        r.text
    )
    kal, hata = sd.yukle(env["kok"])
    assert hata is None and kal["kamera"]["indeks"] == 1 and kal["referans"]["sahne_denetimi"] is True
    assert len(kal["konumlar"]) == 2 and kal["ic_parametre"]["sha256"] and kal["olculen_lens_mm"] and kal["gorus_alani"]
    assert [o for o, _ in env["izler"]] == ["kabin_kalibrasyonu_kaydedildi"] and r.json()["denetimIziYazildi"] is True


def test_KRITIK_TEK_konum_422_EYLEM_metni(env):
    k = _kare(env, SOL)
    r = env["client"].post("/api/ai/pro/kalibrasyon/kaydet", json=_govde(env, [(k["kareKimligi"], SOL)]))
    assert r.status_code == 422, r.text
    assert r.json()["detail"]["sonuc"]["nedenler"] == [
        {"kod": "konum_az", "metin": _kapi_tr("ai.kalibrasyon.neden.konumAz")}
    ]


def test_KRITIK_plaka_BULUNAMAYAN_kare_EYLEM_soyler_hesaba_GIRMEZ(env):
    env["sahne"]["plaka_var"] = False
    k = env["client"].post("/api/ai/pro/kalibrasyon/kare", json={}).json()
    assert k["plaka"]["bulundu"] is False and k["plaka"]["metin"] == _kapi_tr("ai.kalibrasyon.plakaBulunamadi"), k[
        "plaka"
    ]
    env["sahne"]["plaka_var"] = True
    g = _govde(env, [(k["kareKimligi"], SOL), (_kare(env, SAG)["kareKimligi"], SAG)])
    r = env["client"].post("/api/ai/pro/kalibrasyon/hesapla", json=g)
    assert r.status_code == 422 and r.json()["detail"] == _kapi_tr("ai.kalibrasyon.plakaBulunamadi"), r.text


def test_KRITIK_lens_farki_2cm_ACIK_onay_olmadan_KAYDEDILMEZ(env):
    c = env["client"]
    g = _govde(env, _iki_kare(env), lens_fark_cm=3.0)
    r = c.post("/api/ai/pro/kalibrasyon/kaydet", json=g)
    assert r.status_code == 409 and r.json()["detail"]["sonuc"]["lensUyarisi"] is True, r.text
    assert "cm" in r.json()["detail"]["mesaj"]
    g["lensUyarisiniOnayla"] = True
    assert c.post("/api/ai/pro/kalibrasyon/kaydet", json=g).status_code == 200


def test_KRITIK_tutarsiz_kose_olcusu_422_EYLEM_metni(env):
    r = env["client"].post("/api/ai/pro/kalibrasyon/kaydet", json=_govde(env, _iki_kare(env), bozuk_kose=True))
    assert r.status_code == 422, r.text
    neden = r.json()["detail"]["sonuc"]["nedenler"]
    assert {"kod": "olcum_tutarsiz", "metin": _kapi_tr("ai.kalibrasyon.neden.olcumTutarsiz")} in neden, neden
    assert env["izler"] == []


def test_KRITIK_dogrula_plaka_BASKA_yerde_MERKEZ_1cm_icinde(env):
    _kalibre(env)
    c = env["client"]
    k = _kare(env, BASKA)
    olc = _olcumler(BASKA, n=2)
    r = c.post("/api/ai/pro/kalibrasyon/dogrula", json={"kareKimligi": k["kareKimligi"], "olcumler": olc})
    assert r.status_code == 200 and r.json()["gecti"] is True and r.json()["merkezFarkCm"] <= 1.0, r.text
    assert r.json()["farkCm"][1] is None and r.json()["farkCm"][0] <= 1.0
    assert [o for o, _ in env["izler"]][-1] == "kabin_kalibrasyonu_dogrulandi"
    yanlis = [None if q is None else dict(q, solCm=q["solCm"] + 3.0) for q in olc]  # ölçü 3 cm yanlış → KALIR
    r2 = c.post("/api/ai/pro/kalibrasyon/dogrula", json={"kareKimligi": k["kareKimligi"], "olcumler": yanlis})
    assert r2.json()["gecti"] is False and r2.json()["merkezFarkCm"] > 2.5


def test_KRITIK_seans_SURERKEN_kalibrasyon_fantom_taban_sahne_DEGISMEZ(env):
    _kalibre(env)
    c = env["client"]
    env["air"]._ai_loop_active = True
    try:
        for yol, govde in (
            ("/api/ai/pro/kalibrasyon/fantom", {"kalinlikCm": 3.0}),
            ("/api/ai/pro/kalibrasyon/taban", {"lensUzaklikCm": 30.0}),
            ("/api/ai/pro/kalibrasyon/sahne-yenile", {}),
        ):
            r = c.post(yol, json=govde)
            assert r.status_code == 409 and r.json()["detail"] == _kapi_tr("ai.kalibrasyon.seansSuruyor"), (yol, r.text)
    finally:
        env["air"]._ai_loop_active = False


@pytest.mark.parametrize(
    "govde",
    [{"kalinlikCm": 0}, {"kalinlikCm": 25}, {"kalinlikCm": 3, "tumorDerinligiCm": 3}, {"kalinlikCm": 3, "boyCm": 10}],
)
def test_fantom_ayari_GECERSIZ_422(env, govde):
    _kalibre(env)
    r = env["client"].post("/api/ai/pro/kalibrasyon/fantom", json=govde)
    assert r.status_code == 422 and r.json()["detail"] == _kapi_tr("ai.kalibrasyon.fantomGecersiz"), r.text


def test_yeniden_kalibrasyon_FANTOM_ve_TABAN_ayarini_KORUR(env):
    _kalibre(env)
    c = env["client"]
    c.post(
        "/api/ai/pro/kalibrasyon/fantom", json={"kalinlikCm": 3.0, "tumorDerinligiCm": 0.5, "boyCm": 10.4, "enCm": 6.5}
    )
    taban = sh.lens_cm()[2]
    assert c.post("/api/ai/pro/kalibrasyon/taban", json={"lensUzaklikCm": taban - 4.0}).status_code == 200
    d = _kalibre(env)["durum"]
    assert d["fantom"] == {"kalinlikCm": 3.0, "tumorDerinligiCm": 0.5, "boyCm": [10.4, 6.5]}, d
    assert d["tabanYukseltmesiCm"] == 4.0, d


def test_kare_KIMLIGI_yoksa_404_eylem_metni(env):
    r = env["client"].post("/api/ai/pro/kalibrasyon/hesapla", json=_govde(env, [("yok", SOL), ("yok2", SAG)]))
    assert r.status_code == 404 and r.json()["detail"] == _kapi_tr("ai.kalibrasyon.kareYok")


# ═══ KD-2 sahip kararları: numune tabanı · kalibre etmeden devam · kamera kimliği ═══════════════════════════════════════════════════


def test_KRITIK_numune_TABANI_lens_uzakligindan_yukseltme_DENETIM_izi_ve_SINIRLAR(env):
    _kalibre(env)
    c = env["client"]
    taban = sh.lens_cm()[2]
    r = c.post("/api/ai/pro/kalibrasyon/taban", json={"lensUzaklikCm": taban - 5.0})
    assert r.status_code == 200 and r.json()["durum"]["tabanYukseltmesiCm"] == 5.0, r.text
    assert r.json()["durum"]["olculenLensTabanCm"] == taban
    assert [o for o, _ in env["izler"]][-1] == "kabin_kalibrasyonu_numune_tabani"
    for yanlis in (taban - 25.0, taban + 3.0):  # 25 cm yükseltme (> 20) · tabanın altı
        r = c.post("/api/ai/pro/kalibrasyon/taban", json={"lensUzaklikCm": yanlis})
        assert r.status_code == 422 and r.json()["detail"].startswith(
            _kapi_tr("ai.kalibrasyon.tabanGecersiz").split("{{")[0]
        ), r.text
    assert (
        c.post("/api/ai/pro/kalibrasyon/taban", json={"lensUzaklikCm": taban}).json()["durum"]["tabanYukseltmesiCm"]
        == 0.0
    )


@pytest.mark.parametrize("kamera, gecer", [((37.5, 195.0, -122.5), True), ((77.5, 195.0, -122.5), False)])
def test_KRITIK_kalibre_etmeden_DEVAM_yalniz_KUCUK_kaymada(env, kamera, gecer):
    """Sahip (KD-1): kamera ~1 cm oynadı → devam edilebilir (yeni sahne referansı, kalıcı "eski" uyarısı, denetim izi);
    5 cm oynadı → 409 (yeniden kalibrasyon)."""
    _kalibre(env)
    env["sahne"]["R"], env["sahne"]["t"] = sh.poz(kamera)
    env["sahne"]["plaka"] = BASKA
    r = env["client"].post("/api/ai/pro/kalibrasyon/sahne-yenile", json={})
    if gecer:
        assert r.status_code == 200 and r.json()["durum"]["eski"] is True and r.json()["kaymaPx"] > 12.0, r.text
        assert [o for o, _ in env["izler"]][-1] == "kabin_kalibrasyonu_sahne_yenilendi"
    else:
        assert (
            r.status_code == 409 and _kapi_tr("ai.kalibrasyon.sahneYenilemeBuyuk").split("(")[0] in r.json()["detail"]
        ), r.text
        assert [o for o, _ in env["izler"]][-1] == "kabin_kalibrasyonu_sahne_yenileme_reddedildi"
        assert env["client"].get("/api/ai/pro/kalibrasyon").json()["eski"] is False


def test_KRITIK_KAMERA_KIMLIGI_farkliysa_409_ayniysa_INDEKS_degisse_de_gecer(env):
    pusat = {"ad": "FHD Camera", "vidpid": "VID_1BCF&PID_28C4", "aygit_yolu": "yol-1"}
    env["secim"]["kimlik"] = dict(pusat)
    _kalibre(env)
    env["secim"]["indeks"] = 0  # MSMF sırası değişti, kamera AYNI
    env["taze"]("petri")
    assert env["client"].post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"}).status_code == 200
    env["secim"]["kimlik"] = {"ad": "HP True Vision FHD Camera", "vidpid": "VID_30C9&PID_0069", "aygit_yolu": "yol-2"}
    env["taze"]("petri")
    r = env["client"].post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"})
    assert r.status_code == 409 and r.json()["detail"] == _kapi_tr("ai.pemf.kapi.kameraFarkli"), r.text


# ═══ PEMF kapısı metni istek dilinde ═══════════════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_analiz_yanitinda_FIZIKSEL_neden_ISTEK_dilinde(dil):
    from pemf_backend.api import ai_router as air
    from pemf_backend.common import translate as ceviri

    jeton = ceviri.istek_dili_var.set(dil)
    try:
        d = air._pemf_alanlari(
            {"success": True, "pemf_valid": False, "warnings": ["kamera_oynamis: sahne 40 px"]}, "petri"
        )
    finally:
        ceviri.istek_dili_var.reset(jeton)
    k = d["pemf_kapisi"]
    beklenen = _kapi_tr("ai.pemf.kapi.kameraOynamis", dil)
    assert (
        k["surulebilir"] is False
        and k["eylem"] == beklenen
        and k["mesajlar"] == [{"kod": "kamera_oynamis", "metin": beklenen}]
    ), k


def test_kapi_metni_HER_fiziksel_kod_icin_katalogda():
    from pemf_ai.cv_common import pemf_gate
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    for kod in pemf_gate.FIZIKSEL:
        m = ai_pro_hedef.kapi_metni(kod)
        assert m and m != kod and not m.startswith("ai."), (kod, m)
    assert ai_pro_hedef.kapi_metni("layout_mismatch") is None
    _ = np  # numpy aparat için içe aktarıldı (sh)


# ═══ Sağlayıcı (AI Pro döngüsü) — denetimi düşen kare LOKALİZE SAYILMAZ ═════════════════════════════════════════════════════════════


class _SahteEM:
    def predict(self, x, y, z, organ_id, achieved_B, duty_sum):
        d = {f"D{k}": 0.5 for k in range(1, 8)}
        d.update({f"P{k}": 100.0 for k in range(1, 8)})
        d.update(result_E_healthy=0.1, result_E_cancer=0.1, result_E_avg=0.1)
        return d


@pytest.mark.parametrize("kamera, gecer", [(sh.KAMERA_MM, True), ((47.5, 195.0, -122.5), False)])
def test_KRITIK_PetriSaglayici_GERCEK_hat_kamera_OYNAYINCA_lokalize_YOK_ipucu_NEDEN(
    env, monkeypatch, tmp_path, kamera, gecer
):
    from pemf_ai.inference_petri_dish.petri_cv_v2 import PetriCvPipeline, load_cabin_config
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    _kalibre(env)
    yol = tmp_path / "yolo_yok.onnx"
    yol.write_bytes(b"")
    onbellek = {
        "cls": PetriCvPipeline,
        "cfg": load_cabin_config(None),
        "yolo": None,
        "predictor": _SahteEM(),
        "yolo_path": yol,
    }
    sag = ai_pro_hedef.PetriSaglayici()
    monkeypatch.setattr(sag, "_onbellek", lambda: onbellek)
    R2, t2 = sh.poz(kamera)
    kare = sh.ciz(R2, t2, env["K"], env["D"], plaka=(60.0, 20.0))
    lok, x, y, z, guven, _ov, ozne, _dokum = sag.localize(kare, 0)
    meta = sag.son_lokalizasyon_meta()
    if gecer:
        assert lok is True and meta["method"] == "sabit_duzlem" and y == -172.0, (lok, meta.get("pemf_kapisi"))
        assert meta["pemf_kapisi"]["surulebilir"] is True
    else:
        assert lok is False and ozne is True, "kamera oynadı ama kare lokalize sayıldı"
        assert "kamera_oynamis" in meta["pemf_kapisi"]["nedenler"]
        assert sag.ipucu(True, "Kuyu") == _kapi_tr("ai.pemf.kapi.kameraOynamis"), sag.ipucu(True, "Kuyu")


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_KOR_BOLGE_kapi_metni_YON_ve_on_SERIT_cm_istek_dilinde(env, dil):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.common import translate as ceviri

    _kalibre(env)
    on = env["client"].get("/api/ai/pro/kalibrasyon").json()["gorusAlani"]["on"]
    jeton = ceviri.istek_dili_var.set(dil)
    try:
        m = ai_pro_hedef.kapi_metni("kor_bolge_on")
        ipucu = ai_pro_hedef.SAGLAYICILAR["kedi"] and ai_pro_hedef.kor_bolge_ipucu()
    finally:
        ceviri.istek_dili_var.reset(jeton)
    assert m.startswith(_kapi_tr("ai.pemf.kapi.korBolgeOn", dil)) and f"{on:g}" in m, (m, on)
    assert f"{on:g}" in ipucu and ipucu.strip().startswith(_kapi_tr("ai.pro.ipucu.korBolge", dil).split("{{")[0]), ipucu


def test_KRITIK_kalibre_etmeden_devam_edildiyse_ANALIZ_yanitinda_KALICI_uyari():
    from pemf_backend.api import ai_router as air

    d = air._pemf_alanlari(
        {"success": True, "pemf_valid": True, "warnings": [], "kalibrasyon": {"eski": True}}, "petri"
    )
    assert d["kalibrasyon_uyarisi"] == _kapi_tr("ai.pemf.kapi.kalibrasyonEski"), d
    d2 = air._pemf_alanlari(
        {"success": True, "pemf_valid": True, "warnings": [], "kalibrasyon": {"eski": False}}, "petri"
    )
    assert "kalibrasyon_uyarisi" not in d2


@pytest.mark.parametrize("yol", ["/api/ai/pro/kalibrasyon/kare", "/api/ai/pro/kalibrasyon/sahne-yenile"])
def test_KRITIK_govdesiz_KAMERA_ve_DURUM_uclari_HAM_POSTu_reddeder_D5(env, yol):
    """D5 · Y204: kamera açan / kalibrasyonu değiştiren uç ön-uçuşsuz (ham) POST'la ÇALIŞMAZ — JSON gövde zorunlu (arayüz `{}` gönderir)."""
    r = env["client"].post(yol, content=b"x", headers={"Content-Type": "text/plain"})
    assert r.status_code == 422, r.text
    assert env["izler"] == []

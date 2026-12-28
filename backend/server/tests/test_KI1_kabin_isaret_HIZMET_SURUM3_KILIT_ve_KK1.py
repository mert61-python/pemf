# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KI1 (istem 83 · sahip kararı Y381): kabin konumu işaretlerden KENDİLİĞİNDEN — ürün davranışı.

  * İyi işaret pozu → kalibrasyon dosyası SÜRÜM 3 (`kaynak: isaret`) kendiliğinden; aynı poz yeniden yazılmaz; kamera oynayınca yeni
    poz + "kamera oynamış" günlüğü / denetim izi.
  * ESKİ (sürüm 2) dosya AYNEN okunur (işaret pozu yokken o kullanılır); ilk işaret pozunda bayt bayt YEDEKLENİR, sahibin ölçüleri
    (fantom, numune tabanı, plaka yüksekliği) KORUNUR.
  * Kalite eşiğinin altındaki sürüm 3 dosya / işaret bulunamaması → AI Pro alan sürüşü BUGÜNKÜ "kalibrasyon yok / bozuk" kilidinde;
    kilit metni EYLEM söyler (istek dilinde, karışık dil yok). Kapı dosya yokken önce işaretlerden dener.
  * KK1 paketi: sürüm 3 düzlem dosyası pakete ALINMAZ (1.9.53 okuyucusu onu bozuk sayıp alan modelini de reddederdi) → iki yön.
Kabin kamerası SENTETİK (bilinen duruş, ham bozulmalı kare); veri kökü test kökü."""

from __future__ import annotations

import base64
import io
import json
import logging
import math
import time
import zipfile
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from pemf_testkit import i18n_yardimci as iy
from pemf_testkit import kok
from pemf_testkit import sabit_duzlem_sahne as sh
from pemf_testkit.kd_kalibrasyon_yardimci import (
    odak_tahminci,  # noqa: F401  ODAK sahtesi (öneri yolu)
)

KOK = kok()
ORNEK_ALAN = KOK / "backend" / "server" / "tests" / "veri" / "odak_kalibrasyon_ornek.json"


def _sag(ad: str):
    class _Sag:
        title = f"Sahte {ad}"
        subject_label = "sahte özne"
        achieved_B = 0.001
        duty_sum = 2.4
        join_timeout_s = 6.0
        varsayilan_hedef = 0

        def hedef_idleri(self):
            return frozenset({0, 1})

        def yukle(self):
            return None

        def localize(self, frame_bgr, hedef_id):
            return (True, 1.0, 2.0, 3.0, 0.9, None, True, None)

        def predict(self, x, y, z, hedef_id):
            return [0.2] * 7, [0.0] * 7, 0.3

        def hedef_adi(self, hedef_id):
            return f"{ad} {hedef_id}"

        def ipucu(self, ozne_var, hedef_adi):
            return "sahte ipucu"

        def xai_sensitivity(self, *a, **k):
            return None

    s = _Sag()
    s.ad = ad
    return s


_KARELER: dict = {}


def _ham(R, t, **kw) -> np.ndarray:
    """Sentetik işaretli sahne → kabin kamerasının HAM karesi (önbellekli)."""
    anahtar = (
        tuple(np.round(np.asarray(R).ravel(), 9)),
        tuple(np.round(np.asarray(t).ravel(), 6)),
        tuple(sorted(kw.items())),
    )
    if anahtar not in _KARELER:
        K, D = sh.ic_parametre()
        from pemf_ai.cv_ortak import sabit_duzlem as sd

        Kn = sd._yeni_K(K, D, (sh.W, sh.H))
        _KARELER[anahtar] = sh.ham_kare(sh.ciz_isaretli(R, t, Kn, sh.isaret_modeli(), **kw), K, D, Kn)
    return _KARELER[anahtar]


def _jpeg(bgr) -> str:
    ok, b = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, 95])
    assert ok
    return base64.b64encode(b.tobytes()).decode("ascii")


@pytest.fixture()
def ortam(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_hedef as hedef
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis
    import pemf_backend.api.settings_router as sr
    import pemf_backend.cabin.kabin_isaret_konumu as kik
    from pemf_backend.cabin import kabin_kamerasi as kk

    monkeypatch.setitem(hedef.SAGLAYICILAR, "fantom", _sag("fantom"))
    monkeypatch.setitem(hedef.SAGLAYICILAR, "petri", _sag("petri"))
    # GI3 hijyen: `taze()` modül küresellerine DOĞRUDAN yazar — geri yükleme kaydı olmadan hedef modeli "petri" sızıyordu; aynı
    # xdist işçisinde sonra koşan AI Pro sahiplik testleri (mühür "kedi") "etkin model mühürdeki değil" diye KIRMIZI (tam süit, 05-12).
    monkeypatch.setattr(air, "_ai_hedef_modeli", air._ai_hedef_modeli)
    monkeypatch.setattr(air, "_ai_organ_id", air._ai_organ_id)
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO_FANTOM", "1")
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    secim = {"indeks": 1, "kimlik": None}
    monkeypatch.setattr(kk, "secili_kamera", lambda: dict(secim, kaynak="ayar"))
    monkeypatch.setattr(sr, "_ai_kamerasi_mesgul", lambda: False)
    # KA KP2: sentetik işaret karesi DÜZ gri zemindir (dokusuz → normalize netlik ~0 → "bulanık"); gerçek kabin zemini dokulu (KA1: boş
    # kabin kareleri kaliteden geçer). Bu dosya poz / yazım / kilit sözleşmesini ölçer — kalite kapısı gerçek karelerle test_KA_KP2 / KP3.
    from pemf_ai.cv_ortak import goruntu_kalitesi

    monkeypatch.setattr(goruntu_kalitesi, "kare_karari", lambda bgr: None)
    izler: list = []

    class _DB:
        def record_session_event(self, sid, olay, payload=None, severity="info"):
            izler.append((olay, payload))

    monkeypatch.setattr(apis, "_get_treatment_db", lambda: _DB())
    R, t = sh.poz(kamera_mm=sh.ISARET_KAMERA_MM, egim_deg=sh.ISARET_EGIM_DEG)
    sahne = {"R": R, "t": t, "kw": {}, "bos": False}
    alinan: list = []

    def kare_al(*a, **k):
        alinan.append(k.get("adet"))
        kare = np.full((sh.H, sh.W, 3), 170, np.uint8) if sahne["bos"] else _ham(sahne["R"], sahne["t"], **sahne["kw"])
        b64 = _jpeg(kare)
        return {
            "indeks": secim["indeks"],
            "kimlik": secim.get("kimlik"),
            "genislik": sh.W,
            "yukseklik": sh.H,
            "image_base64": b64,
            "ek_kareler": [b64] * (int(k.get("adet") or 1) - 1),
        }

    monkeypatch.setattr(kk, "kare_al", kare_al)
    kik._son.clear()
    kik._son_deneme["zaman"] = 0.0
    air._ai_loop_active = False

    def taze(model: str = "petri"):
        air._ai_hedef_modeli = model
        air._ai_organ_id = 1
        with air._ai_cache_lock:
            air._ai_organ_cache.update(
                {
                    "x_mm": 1.0,
                    "y_mm": 2.0,
                    "z_mm": 3.0,
                    "reliability": 0.9,
                    "localized": True,
                    "overlay_bgr": None,
                    "at": time.time(),
                    "organ_id": 1,
                    "kedi_var": True,
                    "guven_dokumu": None,
                    "model": model,
                }
            )

    snap = dict(air._ai_organ_cache)
    # YC1b (CI tam kip 59596293): `taze()` etkin modeli / organı modül global'ine yazar; geri ALINMIYORDU → aynı işçide sonra koşan
    # test_ai_pro_sahiplik_kare "etkin model 'petri' mühürdeki 'kedi' değil → SÜRÜLMEZ" ile kırmızı (sıra bağımlı; yerelde üretildi).
    model_snap = (air._ai_hedef_modeli, air._ai_organ_id)
    yield {
        "air": air,
        "hedef": hedef,
        "kik": kik,
        "client": TestClient(apis.app),
        "kok": tmp_path,
        "izler": izler,
        "sahne": sahne,
        "secim": secim,
        "alinan": alinan,
        "taze": taze,
    }
    air._ai_loop_active = False
    air._ai_organ_cache.clear()
    air._ai_organ_cache.update(snap)
    air._ai_hedef_modeli, air._ai_organ_id = model_snap


def _sd():
    from pemf_ai.cv_ortak import sabit_duzlem

    return sabit_duzlem


def _isaret(e, **kw):
    e["kik"]._son_deneme["zaman"] = 0.0
    return e["client"].post("/api/ai/pro/kalibrasyon/isaret", json={}, **kw)


def _tr(anahtar, dil="tr", **p):
    m = iy.katalog("sunucu", dil)[anahtar]
    for k, v in p.items():
        m = m.replace("{{" + k + "}}", str(v))
    return m


def _gercek_kal(e):
    K, D = sh.ic_parametre()
    return {
        "ic_parametre": {"K": K.tolist(), "D": D.tolist()},
        "kamera": {"genislik": sh.W, "yukseklik": sh.H},
        "R": np.asarray(e["sahne"]["R"]).tolist(),
        "t_mm": np.asarray(e["sahne"]["t"]).tolist(),
        "kabin_ext_cm": list(sh.EXT_CM),
        "duzlem_y_mm": -155.0,
    }


def _v2_yaz(kok: Path, *, R=None, t=None, plaka_mm=25.0) -> dict:
    """Eski (sürüm 2) elle kalibrasyon — ürünün KENDİ yazıcısıyla."""
    sd = _sd()
    K, D = sh.ic_parametre()
    if R is None:
        R, t = sh.poz()
    kal = {
        "tarih": "2026-11-13T14:45:00",
        "kamera": {"indeks": 1, "genislik": sh.W, "yukseklik": sh.H},
        "ic_parametre": {
            "npz": sh.NPZ.name,
            "sha256": sd.dosya_sha256(sh.NPZ),
            "K": K.tolist(),
            "D": D.ravel().tolist(),
        },
        "kabin_ext_cm": list(sh.EXT_CM),
        "plaka": {"tur": 24, "yukseklik_mm": plaka_mm},
        "duzlem_y_mm": -175.0 + plaka_mm,
        "R": np.asarray(R).tolist(),
        "t_mm": np.asarray(t).ravel().tolist(),
        "izdusum_hatasi_px": 1.2,
        "konumlar": [],
        "olculen_lens_cm": {"sol": 26.0, "on": 11.5, "taban": 36.5},
        "fantom": {"kalinlik_mm": 30.0, "tumor_derinligi_mm": 10.0},
        "numune_tabani": {"yukseltme_mm": 40.0},
        "referans": {"sahne_denetimi": True, "oznitelik": 400},
    }
    return sd.kaydet(kok, kal, referans_bgr=np.random.default_rng(3).integers(0, 255, (120, 160, 3), dtype=np.uint8))


# ═══ kendiliğinden yazım ════════════════════════════════════════════════════════════════════════════════════════════════════════
def test_KRITIK_dosya_yokken_isaretler_SURUM3_yazar_konum_hazir_ve_DOGRU(ortam):
    sd, ki = _sd(), __import__("pemf_ai.cv_ortak.kabin_isaret", fromlist=["x"])
    r = _isaret(ortam)
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["isaret"]["gecerli"] is True and j["isaret"]["yazildi"] is True and j["isaret"]["kameraOynadi"] is False
    assert j["isaret"]["gorunen"] >= 8 and j["isaret"]["toplam"] == 9 and j["isaret"]["eylem"] is None
    assert j["image_base64"] and j["kareBoyutu"] == [1280, 720] and ortam["alinan"] == [3]
    kal, hata = sd.yukle(ortam["kok"])
    assert hata is None and kal["surum"] == sd.SURUM_ISARET and kal["kaynak"] == sd.KAYNAK_ISARET
    assert (
        ki.harita_farki_mm(_gercek_kal(ortam), kal) <= 3.0
    )  # ham kare → düzeltme → işaret pozu: gerçek duruşla düzlemde
    d = j["durum"]
    assert (
        d["gecerli"] is True
        and d["kaynak"] == "isaret"
        and d["isaret"]["gecerli"] is True
        and d["isaret"]["gorunen"] >= 8
    )
    assert d["olculenLensTabanCm"] == pytest.approx(kal["olculen_lens_cm"]["taban"]) and kal["lens_kaynagi"] == "isaret"
    assert [o for o, _ in ortam["izler"]] == ["kabin_isaret_pozu_yazildi"]
    # GET durum da aynı
    assert ortam["client"].get("/api/ai/pro/kalibrasyon").json()["isaret"]["gorunen"] == d["isaret"]["gorunen"]


def test_KRITIK_ayni_poz_YENIDEN_YAZILMAZ_kamera_oynayinca_YAZILIR_ve_GUNLUK(ortam, caplog):
    assert _isaret(ortam).json()["isaret"]["yazildi"] is True
    yol = ortam["kok"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json"
    once = yol.read_bytes()
    j = _isaret(ortam).json()["isaret"]
    assert j["yazildi"] is False and j["gecerli"] is True and j["farkMm"] <= 3.0 and yol.read_bytes() == once
    # kamera 2° döndü + 12 mm kaydı (TE-3, 2.4.2: "oynamış" eşiği 10 mm — 1° + 4 mm artık dokunulmamış kamera gürültüsü aralığında)
    Rd, _ = cv2.Rodrigues(np.array([math.radians(2.0), 0.0, 0.0]))
    ortam["sahne"]["R"] = Rd @ ortam["sahne"]["R"]
    ortam["sahne"]["t"] = ortam["sahne"]["t"] + np.array([12.0, 0.0, 0.0])
    with caplog.at_level(logging.WARNING, logger="pemf_backend.cabin.kabin_isaret_konumu"):
        j = _isaret(ortam).json()
    assert j["isaret"]["yazildi"] is True and j["isaret"]["kameraOynadi"] is True and j["isaret"]["farkMm"] > 10.0, j[
        "isaret"
    ]
    assert any("OYNAMIŞ" in r.getMessage() for r in caplog.records)
    kal, _h = _sd().yukle(ortam["kok"])
    assert len(kal["oynamalar"]) == 1 and kal["oynamalar"][0]["onceki_kaynak"] == "isaret"
    assert j["durum"]["isaret"]["sonOynama"]["fark_mm"] == kal["oynamalar"][0]["fark_mm"]
    assert [o for o, _ in ortam["izler"]] == [
        "kabin_isaret_pozu_yazildi",
        "kabin_kamerasi_oynadi",
        "kabin_isaret_pozu_yazildi",
    ]


def test_KRITIK_eski_SURUM2_AYNEN_okunur_surus_acik_ve_ilk_isaret_pozunda_YEDEKLENIR(ortam):
    sd = _sd()
    _v2_yaz(ortam["kok"])
    k = ortam["kok"] / "kabin_kalibrasyonu"
    v2_bayt = (k / "duzlem_kalibrasyonu.json").read_bytes()
    kal, hata = sd.yukle(ortam["kok"])
    assert hata is None and kal["surum"] == 2 and "kaynak" not in kal  # ESKİ dosya AYNEN
    assert ortam["hedef"].duzlem_surus_engeli(_sag("petri")) is None
    d = ortam["client"].get("/api/ai/pro/kalibrasyon").json()
    assert d["kaynak"] == "elle" and d["isaret"]["gorunen"] is None
    j = _isaret(ortam).json()["isaret"]
    assert (
        j["yazildi"] is True and j["kameraOynadi"] is True
    )  # elle pozu (T2B duruşu) işaret pozundan çok farklı → günlük
    yedek = Path(j["yedek"])
    assert yedek.parent.name == "kabin_kalibrasyonu_yedek" and yedek.name.endswith("-elle")
    assert (yedek / "duzlem_kalibrasyonu.json").read_bytes() == v2_bayt and (yedek / "duzlem_referans.png").is_file()
    yeni, _h = sd.yukle(ortam["kok"])
    assert (
        yeni["kaynak"] == "isaret"
        and yeni["fantom"]["kalinlik_mm"] == 30.0
        and yeni["numune_tabani"]["yukseltme_mm"] == 40.0
    )
    assert yeni["plaka"]["yukseklik_mm"] == 25.0 and yeni["duzlem_y_mm"] == pytest.approx(-150.0)
    assert "konumlar" not in yeni and yeni["oynamalar"][0]["onceki_kaynak"] == "elle"


def test_KRITIK_yeni_pozla_HAT_kare_denetimi_numune_tabani_ve_fantom_AYNEN(ortam):
    """Petri / fantom / kedi hatlarının ortak kare kapısı (`kare_hazirla` + `sahne_denetle`) sürüm 3 pozla AYNEN: harita kurulur, aynı
    kamerada engel yok, sahibin numune tabanı yükseltmesi ve fantom ayarı yeni pozda KORUNUR; kamera kimliği farklıysa engel."""
    sd = _sd()
    _v2_yaz(ortam["kok"])
    assert _isaret(ortam).json()["isaret"]["yazildi"]
    durum = sd.yukle(ortam["kok"])
    kd = sd.kare_hazirla(durum, kare_boyutu=(sh.W, sh.H), kamera_indeksi=1, npz_sha=sd.dosya_sha256(sh.NPZ))
    assert kd.gecerli and kd.harita is not None and kd.harita.yukseltme_mm == 40.0
    assert kd.harita.numune_y_mm == pytest.approx(-150.0 + 40.0) and durum[0]["fantom"]["kalinlik_mm"] == 30.0
    from pemf_ai.cv_ortak.coord_transform import CameraIntrinsics, undistort_image

    K, D = sh.ic_parametre()
    und = undistort_image(
        _ham(ortam["sahne"]["R"], ortam["sahne"]["t"]), CameraIntrinsics(K=K, D=D, image_size=(sh.W, sh.H), rms=0.0)
    )
    sd.sahne_denetle(kd, und)
    assert not kd.engeller, kd.engeller
    kd2 = sd.kare_hazirla(durum, kare_boyutu=(sh.W, sh.H), kamera_indeksi=0)
    assert not kd2.gecerli and kd2.ozet()["engeller"] == ["kalibrasyon_kamera_farkli"]


def test_bozuk_dosya_ezilmeden_once_saklanir(ortam):
    k = ortam["kok"] / "kabin_kalibrasyonu"
    k.mkdir(parents=True)
    (k / "duzlem_kalibrasyonu.json").write_bytes(b"{bozuk")
    assert _sd().yukle(ortam["kok"])[1] == "okunamadi"
    j = _isaret(ortam).json()["isaret"]
    assert j["yazildi"] is True and (Path(j["yedek"]) / "duzlem_kalibrasyonu.json").read_bytes() == b"{bozuk"


# ═══ kilit (AI Pro alan sürüşü) ════════════════════════════════════════════════════════════════════════════════════════════════
def test_KRITIK_kalitesiz_SURUM3_dosya_SURUS_KILIDINI_ACMAZ(ortam):
    sd = _sd()
    assert _isaret(ortam).json()["isaret"]["yazildi"]
    kal, _h = sd.yukle(ortam["kok"])
    kal = {k: v for k, v in kal.items() if not k.startswith("_")}
    for v in kal["isaret"]["halkalar"].values():
        v["rms_px"] = 50.0  # kalite eşiğinin çok üstü — "gorundu" bayrağı dosyada True kalsa da
    for v in kal["isaret"]["centikler"].values():
        v["gorundu"] = False
    sd.kaydet(ortam["kok"], kal)
    assert sd.yukle(ortam["kok"]) == (None, "isaret_kalitesi")
    assert ortam["hedef"].duzlem_surus_engeli(_sag("petri")) == "kalibrasyon_bozuk"
    ortam["kik"]._son_deneme["zaman"] = time.monotonic()  # kapı bu testte işaretlerden yeniden denemesin
    ortam["taze"]("petri")
    r = ortam["client"].post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"})
    assert r.status_code == 409 and r.json()["detail"] == _tr("ai.pemf.kapi.kalibrasyonBozuk"), r.text


def test_surum3_alan_eksikse_ve_kaynaksiz_surum3_BOZUK(ortam):
    sd = _sd()
    assert _isaret(ortam).json()["isaret"]["yazildi"]
    kal = {k: v for k, v in sd.yukle(ortam["kok"])[0].items() if not k.startswith("_")}
    eksik = {k: v for k, v in kal.items() if k != "isaret"}
    sd.kaydet(ortam["kok"], eksik)
    assert sd.yukle(ortam["kok"]) == (None, "eksik_alan")
    kaynaksiz = {k: v for k, v in kal.items() if k != "kaynak"}
    kaynaksiz["surum"] = 3
    kaynaksiz["butunluk"] = sd.butunluk(kaynaksiz)
    (ortam["kok"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").write_text(
        json.dumps(kaynaksiz), encoding="utf-8"
    )
    assert sd.yukle(ortam["kok"]) == (None, "surum")


def test_KRITIK_kapi_dosya_yokken_ISARETLERDEN_dener_ve_acilir(ortam):
    """KA KP3: dosya yokken de ilk yazım İKİ uyumlu çözüm ister — kapının ilk denemesi aday kurar (409 + "doğrulanıyor"), aday
    doluyken kısa aralıkla (`ISARET_ONAY_ARALIGI_SN`) ikinci deneme yazar ve kapı açılır."""
    ortam["taze"]("petri")
    r = ortam["client"].post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"})
    assert r.status_code == 409 and _tr("ai.kalibrasyon.isaret.neden.aday") in r.text, r.text
    ortam["kik"]._son_deneme["zaman"] -= ortam["kik"].ISARET_ONAY_ARALIGI_SN + 0.5
    r = ortam["client"].post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"})
    assert r.status_code == 200, r.text
    assert _sd().yukle(ortam["kok"])[0]["kaynak"] == "isaret" and ortam["alinan"] == [1, 1]


def test_KRITIK_isaret_yokken_kilit_EYLEM_metni_TR_ve_EN_karisik_dil_yok(ortam):
    ortam["sahne"]["bos"] = True
    ortam["taze"]("petri")
    c = ortam["client"]
    r = c.post("/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"})
    assert r.status_code == 409
    assert r.json()["detail"] == _tr("ai.pemf.kapi.kalibrasyonYok") + " " + _tr("ai.kalibrasyon.isaret.neden.isaretYok")
    r = c.post(
        "/api/ai/pro/propose", json={"organ_id": 1, "model": "petri"}, headers={"X-PEMF-Dil": "en"}
    )  # aralık içinde: kamera açılmaz
    assert r.json()["detail"] == _tr("ai.pemf.kapi.kalibrasyonYok", "en") + " " + _tr(
        "ai.kalibrasyon.isaret.neden.isaretYok", "en"
    )
    assert ortam["alinan"] == [1] and _sd().yukle(ortam["kok"]) == (None, None)
    d = c.get("/api/ai/pro/kalibrasyon", headers={"X-PEMF-Dil": "en"}).json()
    assert d["gecerli"] is False and d["isaret"]["neden"] == "isaret_yok"
    assert d["hataMetni"].endswith(_tr("ai.kalibrasyon.isaret.neden.isaretYok", "en"))


def test_isaret_ucu_seans_surerken_409_mesgulken_409_kamera_yokken_eylem(ortam, monkeypatch):
    ortam["air"]._ai_loop_active = True
    assert _isaret(ortam).status_code == 409
    ortam["air"]._ai_loop_active = False
    assert ortam["kik"]._kilit.acquire(blocking=False)
    try:
        r = _isaret(ortam)
        assert r.status_code == 409 and r.json()["detail"] == _tr("ai.kalibrasyon.isaret.mesgul")
    finally:
        ortam["kik"]._kilit.release()
    ortam["sahne"]["bos"] = True
    j = _isaret(ortam, headers={"X-PEMF-Dil": "en"}).json()
    assert j["isaret"]["gecerli"] is False and j["isaret"]["eylem"] == _tr(
        "ai.kalibrasyon.isaret.neden.isaretYok", "en"
    )
    asil = cv2.imencode
    monkeypatch.setattr(
        cv2, "imencode", lambda u, i, p=None: (False, None) if p and p[1] == 85 else asil(u, i, p)
    )  # yalnız ekran karesi
    j = _isaret(ortam).json()
    assert j["image_base64"] is None and j["kareBoyutu"] is None


# ═══ hata kolları + yardımcılar ════════════════════════════════════════════════════════════════════════════════════════════════
def test_tanim_ic_parametre_ve_yazim_hatalari_eylem_soyler(ortam, monkeypatch):
    kik, ki = ortam["kik"], __import__("pemf_ai.cv_ortak.kabin_isaret", fromlist=["x"])
    kare = {"indeks": 1, "kimlik": None}
    bgr = [_ham(ortam["sahne"]["R"], ortam["sahne"]["t"])]
    with monkeypatch.context() as m:
        m.setattr(kik, "model", lambda: (_ for _ in ()).throw(ki.TanimHatasi("sema")))
        o = kik.guncelle(bgr, kare)
    assert o["neden"] == "tanim_yok" and o["eylem"] == _tr("ai.kalibrasyon.isaret.neden.tanimYok")
    with monkeypatch.context() as m:
        m.setattr(kik, "_ic_parametre", lambda w, h: (None, None))
        o = kik.guncelle(bgr, kare)
    assert o["neden"] == "ic_parametre_yok" and o["eylem"] == _tr("ai.kalibrasyon.isaret.neden.icParametreYok")
    with monkeypatch.context() as m:
        m.setattr(_sd(), "kaydet", lambda *a, **k: (_ for _ in ()).throw(OSError("disk")))
        o = kik.guncelle(bgr * 2, kare)  # KA KP3: iki uyumlu kare → yazım denenir
    assert (
        o["neden"] == "yazilamadi"
        and o["yazildi"] is False
        and o["eylem"] == _tr("ai.kalibrasyon.kaydedilemedi", neden="OSError")
    )
    for kod, anahtar in (("isaret_az", "isaretAz"), ("artik_yuksek", "artikYuksek"), ("cozum_yok", "cozumYok")):
        assert kik.eylem_metni(kod) == _tr(f"ai.kalibrasyon.isaret.neden.{anahtar}")
    assert kik.eylem_metni(None) is None and kik.eylem_metni("bilinmeyen") is None


def test_isaret_ucu_tanim_yokken_KARESIZ_eylemli_yanit(ortam, monkeypatch):
    ki = __import__("pemf_ai.cv_ortak.kabin_isaret", fromlist=["x"])
    monkeypatch.setattr(ortam["kik"], "model", lambda: (_ for _ in ()).throw(ki.TanimHatasi("okunamadi")))
    j = _isaret(ortam).json()
    assert j["image_base64"] is None and j["isaret"]["eylem"] == _tr("ai.kalibrasyon.isaret.neden.tanimYok")


def test_KEDI_karesi_de_isaret_tazeler(ortam, monkeypatch):
    hedef, air = ortam["hedef"], ortam["air"]
    kedi = hedef.SAGLAYICILAR["kedi"]
    kareler: list = []
    monkeypatch.setattr(hedef, "isaret_tazele", lambda f: kareler.append(f))
    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(air, "_localize_organ_cpu", lambda f, h: (False, 0.0, 0.0, 0.0, 0.0, None, False, None))
    kare = np.zeros((4, 4, 3), np.uint8)
    assert kedi.localize(kare, 1)[0] is False and kareler == [kare]


def test_PETRI_FANTOM_karesi_hedef_bulmadan_ONCE_isaret_tazeler(ortam, monkeypatch):
    hedef = ortam["hedef"]

    class _Dur(Exception):
        pass

    def tazele(f):
        raise _Dur()  # çağrı sırası: hedef bulma (önbellek / hat) BAŞLAMADAN

    monkeypatch.setattr(hedef, "isaret_tazele", tazele)
    for sinif in (hedef.PetriSaglayici, hedef.FantomSaglayici):
        with pytest.raises(_Dur):
            sinif().localize(np.zeros((4, 4, 3), np.uint8), 1)


def test_ic_parametre_okunamazsa_None(monkeypatch):
    import pemf_backend.cabin.kabin_isaret_konumu as kik

    class _Cfg:
        def intrinsics_path(self):
            raise FileNotFoundError("npz")

    monkeypatch.setattr(kik, "_cfg", lambda: _Cfg())
    assert kik._ic_parametre(1920, 1080) == (None, None)


def test_model_onbellegi_ve_kabin_olcusu_degisince_yeniden_kurulur(monkeypatch):
    import pemf_backend.cabin.kabin_isaret_konumu as kik

    m1, ext = kik.model()
    assert kik.model()[0] is m1 and ext == tuple(sh.EXT_CM)

    class _G:
        cabin_extent_cm = (56.0, 35.0, 40.5)

    class _Cfg:
        geometry = _G()

    monkeypatch.setattr(kik, "_cfg", lambda: _Cfg())
    m2, ext2 = kik.model()
    assert m2 is not m1 and ext2 == (56.0, 35.0, 40.5)
    kik._model_onbellek.clear()


def test_eski_dosya_karsilastirilamazsa_yine_yazilir_ve_yedek_ad_cakismasi(ortam, monkeypatch):
    kik = ortam["kik"]
    _v2_yaz(ortam["kok"])
    ki = __import__("pemf_ai.cv_ortak.kabin_isaret", fromlist=["x"])
    gercek = ki.harita_farki_mm

    def _fark(a, b):
        # eski (elle) dosyayla karşılaştırılamaz; KA KP3'ün yeni kareler arası uyum denetimi gerçek fonksiyonla
        if a.get("kaynak") != "isaret" or b.get("kaynak") != "isaret":
            raise ValueError("boyut")
        return gercek(a, b)

    monkeypatch.setattr(ki, "harita_farki_mm", _fark)
    monkeypatch.setattr(kik.time, "strftime", lambda f, *a: "20261203-220000")
    (ortam["kok"] / "kabin_kalibrasyonu_yedek" / "20261203-220000-elle").mkdir(parents=True)
    j = _isaret(ortam).json()["isaret"]
    assert j["yazildi"] is True and j["farkMm"] is None and j["yedek"].endswith("-elle_2")


def test_onceki_poz_sec_ayni_kamera_ve_kal_kur(ortam):
    kik = ortam["kik"]
    assert kik._onceki_poz(None, 1920, 1080) is None
    assert kik._onceki_poz({"kamera": {"genislik": 1280, "yukseklik": 720}}, 1920, 1080) is None
    assert kik._onceki_poz({"kamera": {"genislik": 1920, "yukseklik": 1080}, "R": "x"}, 1920, 1080) is None
    a = {"gecerli": False, "gorunen": 2}
    b = {"gecerli": False, "gorunen": 5}
    assert kik._sec([a, b]) is b
    g1 = {"gecerli": True, "kamera_konumu_mm": [0, 0, 0]}
    g2 = {"gecerli": True, "kamera_konumu_mm": [0, 0, 1]}
    g3 = {"gecerli": True, "kamera_konumu_mm": [0, 0, 50]}
    assert kik._sec([g3, g1, g2]) in (g1, g2)
    k1 = {"kamera": {"indeks": 1, "kimlik": None, "genislik": 1920, "yukseklik": 1080}, "ic_parametre": {"sha256": "a"}}
    assert kik._ayni_kamera(k1, json.loads(json.dumps(k1)))
    assert not kik._ayni_kamera(k1, dict(k1, kamera=dict(k1["kamera"], indeks=0)))
    assert not kik._ayni_kamera(k1, dict(k1, ic_parametre={"sha256": "b"}))
    kim = {"ad": "FHD Camera", "vidpid": "1BCF:2C99"}
    k2 = dict(k1, kamera=dict(k1["kamera"], kimlik=kim, indeks=0))
    assert kik._ayni_kamera(dict(k1, kamera=dict(k1["kamera"], kimlik=kim)), k2)  # kimlik biliniyorsa indeks bakılmaz
    # plaka yüksekliği okunamaz / sınır dışı → varsayılan
    sd = _sd()
    from pemf_ai.cv_ortak.coord_transform import CameraIntrinsics

    K, D = sh.ic_parametre()
    intr = CameraIntrinsics(K=K, D=D, image_size=(sh.W, sh.H), rms=0.0)
    s = {
        "kamera_konumu_mm": [5.0, 215.0, -80.0],
        "R": np.eye(3).tolist(),
        "rvec": [0, 0, 0],
        "t_mm": [0, 0, 500.0],
        "gorunen": 9,
        "toplam": 9,
        "rms_px": 1.0,
        "azami_px": 2.0,
        "halkalar": {},
        "centikler": {},
        "tanim_sha256": "x",
        "sure_ms": 1,
    }
    und = np.zeros((sh.H, sh.W, 3), np.uint8)
    for plaka in ({"yukseklik_mm": "x"}, {"yukseklik_mm": 500.0}):
        k = kik.kal_kur(s, und=und, intr=intr, yol=None, kare={}, ext=sh.EXT_CM, eski={"plaka": plaka})
        assert k["plaka"]["yukseklik_mm"] == sd.VARSAYILAN_PLAKA_YUKSEKLIGI_MM and k["ic_parametre"]["sha256"] is None


def test_surus_karesi_araligi_bozuk_kare_ve_hata_yutma(ortam, monkeypatch, caplog):
    kik = ortam["kik"]
    cagri: list = []
    monkeypatch.setattr(kik, "guncelle", lambda b, k, kaynak="": cagri.append(kaynak) or {})
    kik._son_deneme["zaman"] = time.monotonic()
    kik.surus_karesi(np.zeros((4, 4, 3), np.uint8), {})
    assert cagri == []  # aralık içinde
    kik._son_deneme["zaman"] = 0.0
    kik.surus_karesi(None, {})
    kik.surus_karesi(np.zeros((4, 4), np.uint8), {})
    assert cagri == []
    kik.surus_karesi(np.zeros((4, 4, 3), np.uint8), {})
    assert cagri == ["surus"]
    monkeypatch.setattr(kik, "guncelle", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("x")))
    with caplog.at_level(logging.WARNING, logger="pemf_backend.cabin.kabin_isaret_konumu"):
        kik.surus_karesi(np.zeros((4, 4, 3), np.uint8), {})
    assert any("tazelenemedi" in r.getMessage() for r in caplog.records)


def test_KRITIK_ai_pro_karesi_YALNIZ_surus_dongusunde_isaret_tazeler(ortam, monkeypatch):
    kik, hedef, air = ortam["kik"], ortam["hedef"], ortam["air"]
    cagri: list = []
    monkeypatch.setattr(kik, "surus_karesi", lambda f, k: cagri.append(k))
    hedef.isaret_tazele(np.zeros((4, 4, 3), np.uint8))
    assert cagri == []
    air._ai_loop_active = True
    hedef.isaret_tazele(np.zeros((4, 4, 3), np.uint8))
    assert cagri == [{"indeks": 1, "kimlik": None}]


def test_kameradan_dene_araligi_ve_kamera_hatasi(ortam, monkeypatch):
    kik = ortam["kik"]
    kik._son_deneme["zaman"] = time.monotonic()
    assert kik.kameradan_dene() is False and ortam["alinan"] == []
    kik._son_deneme["zaman"] = 0.0
    from pemf_backend.cabin import kabin_kalibrasyonu

    monkeypatch.setattr(kabin_kalibrasyonu, "_kamera_karesi", lambda n: (_ for _ in ()).throw(RuntimeError("kamera")))
    assert kik.kameradan_dene() is False and kik._son_deneme["zaman"] > 0.0


def test_kapi_metni_eylemsiz_ve_isaret_ozeti_dosyadan(ortam):
    hedef = ortam["hedef"]
    assert hedef.kapi_metni("kalibrasyon_yok") == _tr("ai.pemf.kapi.kalibrasyonYok")
    assert _isaret(ortam).json()["isaret"]["yazildi"]
    ortam["kik"]._son.clear()  # uygulama yeniden başladı: özet DOSYADAN
    d = ortam["client"].get("/api/ai/pro/kalibrasyon").json()
    assert d["isaret"]["gecerli"] is True and d["isaret"]["gorunen"] >= 8 and d["isaret"]["sonOynama"] is None


# ═══ KK1 paketi ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
def _alan_yaz(kok: Path) -> bytes:
    k = kok / "kabin_kalibrasyonu"
    k.mkdir(parents=True, exist_ok=True)
    veri = ORNEK_ALAN.read_bytes()
    (k / "alan_kalibrasyonu.json").write_bytes(veri)
    return veri


def test_KRITIK_KK1_SURUM3_pakete_ALINMAZ_1953_iki_yon(ortam):
    from pemf_backend.cabin import kabin_kalibrasyon_paketi as pk

    assert _isaret(ortam).json()["isaret"]["yazildi"]
    with pytest.raises(pk.PaketHatasi) as e:
        pk.paket_olustur(ortam["kok"], kabin_kimligi=None, uygulama_surumu="2.4.0")
    assert e.value.kod == "yalnizIsaret"
    alan = _alan_yaz(ortam["kok"])
    ham, kunye = pk.paket_olustur(ortam["kok"], kabin_kimligi=None, uygulama_surumu="2.4.0")
    adlar = zipfile.ZipFile(io.BytesIO(ham)).namelist()
    assert adlar == ["kunye.json", "alan_kalibrasyonu.json"]
    g = {x["ad"]: x for x in kunye["dosyalar"]}
    assert g["duzlem_kalibrasyonu.json"] == {"ad": "duzlem_kalibrasyonu.json", "var": False, "isaret": True}
    assert g["duzlem_referans.png"]["isaret"] is True and g["alan_kalibrasyonu.json"]["var"] is True
    # 1.9.53 okuyucusu: düzlem dosyası yalnız sürüm 2 kabul eder — pakette sürüm 3 YOK; künyedeki fazla alan (isaret) yok sayılır
    k2, dosyalar = pk.paket_coz(ham)
    assert dosyalar == {"alan_kalibrasyonu.json": alan} and all(
        json.loads(v).get("surum") != 3 for v in dosyalar.values()
    )
    # bu bilgisayara geri içe aktarma: hedefteki işaret pozuna DOKUNULMAZ (pakette yok)
    once = (ortam["kok"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").read_bytes()
    pk.icerik_dogrula(dosyalar, ortam["kok"] / "gecici")
    pk.yaz(ortam["kok"], dosyalar, {"deger": None})
    assert (ortam["kok"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").read_bytes() == once


def test_KK1_surum2_paketi_2_4_0da_okunur_isaret_dosyasi_tanisi(ortam):
    from pemf_backend.cabin import kabin_kalibrasyon_paketi as pk

    _alan_yaz(ortam["kok"])
    _v2_yaz(ortam["kok"])
    ham, kunye = pk.paket_olustur(ortam["kok"], kabin_kimligi=None, uygulama_surumu="1.9.53")
    _k, dosyalar = pk.paket_coz(ham)
    assert set(dosyalar) == {"alan_kalibrasyonu.json", "duzlem_kalibrasyonu.json", "duzlem_referans.png"}
    assert pk.icerik_dogrula(dosyalar, ortam["kok"] / "g2")["duzlem"]["var"] is True
    assert not any(g.get("isaret") for g in kunye["dosyalar"])
    assert (
        pk._isaret_duzlemi_mi(None) is False
        and pk._isaret_duzlemi_mi(b"\xff") is False
        and pk._isaret_duzlemi_mi(b"[]") is False
    )

# -*- coding: utf-8 -*-
"""KA KP2 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — GÖRÜNTÜ KALİTESİ KAPISI ("çok karanlık / çok parlak /
bulanık").

KÖK NEDEN (KA1): orta bölge parlaklığı < 45 olan 104 gerçek karenin 0'ında poz / plaka doğru; %5'ten çok patlak pikselli 57 karede plaka
0 / 36 doğru — ama ürün bu kareleri ölçüyor, yanlış dörtgen / poz üretiyordu ve operatöre NEDEN söylenmiyordu.
SÖZLEŞME: kalite kalan kare Doğrula ızgarasına ve AI Pro lokalizasyonuna GİRMEZ; neden + eylem söylenir (TR + EN). Seansta kalite kalan
tur "doğrulanamayan tur"dur — hedef kaybı / tolerans / STOP kuralı AYNEN. Kareler GERÇEK tezgâh kareleri (`backend/ai/tests/fixtures/ka/`).
"""

from __future__ import annotations

import base64
import time

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from pemf_backend.api import ai_router as air

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import i18n_helper as iy
from pemf_testkit import ka_fixture_helper as fy
from pemf_testkit.shared.KP_ai_router_ai_pro_loops import (
    _GERCEK_LOKALIZE,
    _GERCEK_TAHMIN,
    _Kamera,
    _kamera_kur,
    _sahte_zaman,
)


def _gk():
    from pemf_ai.cv_common import image_quality

    return image_quality


def _m(dil: str, anahtar: str) -> str:
    return iy.katalog("sunucu", dil)[anahtar]


# ── saf ölçüm / karar ─────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_esik_PINLERI():
    gk = _gk()
    assert (gk.KARANLIK_ESIGI, gk.PATLAK_ESIGI, gk.NETLIK_ESIGI) == (85.0, 0.05, 25.0)
    assert (gk.OLCUM_GENISLIGI, gk.ASGARI_GENISLIK) == (960, 320)
    k = gk.karar
    assert k({"parlak": 85.0, "patlak": 0.05, "netlik": 25.0}) is None, "tam sınır geçer"
    assert k({"parlak": 84.99, "patlak": 0.0, "netlik": 99.0}) == "karanlik"
    assert k({"parlak": 200.0, "patlak": 0.0501, "netlik": 99.0}) == "parlak"
    assert k({"parlak": 200.0, "patlak": 0.0, "netlik": 24.99}) == "bulanik"
    assert k({"parlak": 10.0, "patlak": 0.5, "netlik": 1.0}) == "karanlik", "sıra: karanlık > parlak > bulanık"
    assert k(None) is None


@pytest.mark.parametrize(
    "ad, beklenen",
    [(fy.KARANLIK, "karanlik"), (fy.PARLAK, "parlak"), *((a, None) for a in fy.DOGRU)],
)
def test_KRITIK_gercek_karede_KARANLIK_PARLAK_ayrilir_DOGRU_gecer(ad, beklenen):
    assert _gk().kare_karari(fy.kare(ad)) == beklenen


def test_KRITIK_bulaniklik_NORMALIZE_netlikle_pozlamadan_bagimsiz():
    gk, kare = _gk(), fy.kare(fy.DOGRU[0])
    assert gk.kare_karari(cv2.GaussianBlur(kare, (0, 0), 2)) == "bulanik"
    o = gk.olc(kare)
    yari = gk.olc((kare.astype(np.float32) * 0.5).astype(np.uint8))
    assert 0.8 <= yari["netlik"] / o["netlik"] <= 1.25, (o, yari)  # ham Laplace ~4 kat düşer, normalize netlik kalır
    aydinlik = fy.kare(fy.YANLIS[2])  # orta parlaklık 174 → yarısı 87 (karanlık eşiğinin üstü)
    assert gk.kare_karari((aydinlik.astype(np.float32) * 0.5).astype(np.uint8)) is None


def test_olculemeyen_kare_KARAR_vermez_gri_kare_olculur():
    gk = _gk()
    assert gk.olc(None) is None and gk.olc(np.zeros(10)) is None and gk.olc(np.zeros((48, 64, 3), np.uint8)) is None
    assert gk.kare_karari(np.zeros((48, 64, 3), np.uint8)) is None
    kare = fy.kare(fy.KARANLIK)
    assert gk.olc(cv2.cvtColor(kare, cv2.COLOR_BGR2GRAY)) == gk.olc(kare)
    assert gk.olc(cv2.resize(kare, (1920, 1080)))["parlak"] == pytest.approx(gk.olc(kare)["parlak"], abs=1.0)


# ── Doğrula karesi: ızgara ARANMAZ ─────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture()
def env(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_target as hedef
    import pemf_backend.api.settings_router as sr
    from pemf_ai.inference_petri_dish.petri_cv_v2 import plate_grid
    from pemf_backend.api import api_server as apis
    from pemf_backend.cabin import cabin_camera as kk

    monkeypatch.setenv("PEMF_PETRI_AIPRO_SURUS", "1")
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    monkeypatch.setattr(kk, "secili_kamera", lambda: {"indeks": 0, "kimlik": None, "kaynak": "ayar"})
    monkeypatch.setattr(sr, "_ai_kamerasi_mesgul", lambda: False)
    durum = {"adlar": [fy.KARANLIK]}
    izgara = []
    gercek = plate_grid.detect_plate_wells

    def _izgara(img, *a, **k):
        izgara.append(img.shape)
        return gercek(img, *a, **k)

    monkeypatch.setattr(plate_grid, "detect_plate_wells", _izgara)

    def _b64(ad):
        b = fy.kare(ad)
        if b.shape[1] != 1920:
            b = cv2.resize(b, (1920, 1080), interpolation=cv2.INTER_LINEAR)
        ok, t = cv2.imencode(".jpg", b, [cv2.IMWRITE_JPEG_QUALITY, 95])
        return base64.b64encode(t.tobytes()).decode()

    def _kare_al(*a, **k):
        b = [_b64(ad) for ad in durum["adlar"]]
        return {
            "indeks": 0,
            "kimlik": None,
            "genislik": 1920,
            "yukseklik": 1080,
            "image_base64": b[0],
            "ek_kareler": b[1:],
        }

    monkeypatch.setattr(kk, "kare_al", _kare_al)

    def kare(*adlar):
        durum["adlar"] = list(adlar)
        r = TestClient(apis.app).post("/api/ai/pro/kalibrasyon/kare", json={})
        assert r.status_code == 200, r.text
        return r.json()

    return {"kare": kare, "izgara": izgara}


@pytest.mark.parametrize("ad, karar", [(fy.KARANLIK, "karanlik"), (fy.PARLAK, "parlak")])
def test_KRITIK_kalite_kalan_karede_IZGARA_ARANMAZ_neden_ve_EYLEM(env, ad, karar):
    k = env["kare"](ad, ad)
    pl = k["plaka"]
    assert env["izgara"] == [], "kalite kalan karede ızgara arandı"
    assert pl["bulundu"] is False and pl["neden"] == f"kalite:{karar}" and pl["kareSayisi"] == 0, pl
    assert pl["metin"] == _m("tr", f"ai.kalite.{karar}")
    assert k["image_base64"], "kare yine döner (operatör ne gördüğünü görür)"


def test_KRITIK_karisik_karelerde_YALNIZ_kaliteden_gecen_kare_olculur(env):
    k = env["kare"](fy.KARANLIK, fy.DOGRU[0], fy.PARLAK)
    assert len(env["izgara"]) == 1, env["izgara"]
    assert k["plaka"]["bulundu"] is True and k["plaka"]["kareSayisi"] == 1 and k["plaka"]["neden"] is None


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_kalite_metni_HER_karar_icin_istek_dilinde(dil):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.common import translate as ceviri

    jeton = ceviri.istek_dili_var.set(dil)
    try:
        for karar in ("karanlik", "parlak", "bulanik"):
            assert ai_pro_hedef.kalite_metni(karar) == _m(dil, f"ai.kalite.{karar}")
    finally:
        ceviri.istek_dili_var.reset(jeton)


# ── AI Pro hazırlık döngüsü ────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_hazirlikta_kalite_kalan_kare_LOKALIZE_EDILMEZ_kapiUyari_KALITE_eylemi(monkeypatch):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    def _bitir():
        air._ai_hazirlik_active = False

    kamera = _Kamera([fy.kare(fy.KARANLIK), fy.kare(fy.DOGRU[0])], _bitir)
    _kamera_kur(monkeypatch, kamera)
    _sahte_zaman(monkeypatch, [])
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ai_pro_hedef, "duzlem_durumu", lambda: ({"kamera": {}}, None))  # kalibrasyon var (#42 değil)
    lokalize, onbellek, ara = [], [], {}

    def _lokalize(kare, oid):
        lokalize.append(kare.shape)
        ara.update(air._ai_organ_cache)  # önceki turun (kalite kalan kare) önbellek durumu
        return True, 1.0, 2.0, 3.0, 0.9, None, True, None

    monkeypatch.setattr(air, "_localize_organ", _lokalize)
    gercek = air._kalite_alanlari
    monkeypatch.setattr(air, "_kalite_alanlari", lambda k: onbellek.append(k) or gercek(k))
    monkeypatch.setattr(air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    monkeypatch.setattr(air.cabin_camera, "KARE_KARARLILIK_SN", 0.0)  # KP5 açılış beklemesi bu testin konusu değil
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": True, "organ_id": -1, "at": 0.0})
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", True)
    monkeypatch.setattr(air, "_ai_hedef_modeli", "kedi")
    air._ai_hazirlik_loop()
    assert lokalize == [(1080, 1920, 3)], "kalite kalan kare lokalize edildi"
    assert onbellek == ["karanlik", None]
    assert ara["localized"] is False and ara["kalite_engeli"] == "karanlik" and ara["overlay_bgr"] is None
    assert ara["kapi_uyari"] == _m("tr", "ai.kalite.karanlik") and ara["kapi_eylem"] == "" and ara["targets"] == []
    assert air._ai_organ_cache["kalite_engeli"] is None and air._ai_organ_cache["localized"] is True


def test_kalite_OLCUM_hatasi_lokalizasyonu_ENGELLEMEZ(monkeypatch, caplog):
    from pemf_ai.cv_common import image_quality

    def _patla(kare):
        raise cv2.error("bozuk kare")

    monkeypatch.setattr(image_quality, "kare_karari", _patla)
    assert air._kalite_karari(np.zeros((1080, 1920, 3), np.uint8)) is None
    assert "görüntü kalitesi ölçülemedi" in caplog.text


# ── AI Pro seans döngüsü: doğrulanamayan tur → mevcut kayıp / STOP kuralı AYNEN ─────────────────────────────────────────────
class _Donanim:
    def __init__(self):
        self.cagri = []

    def update_coil(self, cid, *a, start=True, **k):
        self.cagri.append((cid, start))
        return True

    def calisan_bobin_durumu(self):
        return {}

    def stop_all_coils(self):
        return None


@pytest.fixture
def ns(monkeypatch, tmp_path):
    o = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    monkeypatch.setattr(o.air, "_localize_organ", _GERCEK_LOKALIZE)
    monkeypatch.setattr(o.air, "_predict_and_drive", _GERCEK_TAHMIN)
    try:
        yield o
    finally:
        o.air._ai_loop_active = False
        o.geri()
        o.c.close()


def test_KRITIK_seansta_kalite_kalan_turlar_KAYIP_sayilir_STOP_AYNEN_kalite_donunce_SURULUR(ns, monkeypatch):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.device import estop_latch

    hw = _Donanim()
    monkeypatch.setattr(ns.api.state, "hardware", hw)
    ap.muhurlu_seans_yaz(ns.api, onay_hedefi=2)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "predict", lambda self, *a, **k: ([0.3] * 7, [0.0] * 7, 1.0))
    lokal = []

    def _lokalize(self, kare, oid):
        lokal.append(kare.shape)
        return True, 10.0, 20.0, 30.0, 0.9, None, True, None

    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "localize", _lokalize)
    monkeypatch.setattr(ns.api, "_ws_broadcast_sync", lambda m: None)
    monkeypatch.setattr(ns.api, "_mqtt_publish", lambda *a: None)
    karanlik, iyi = fy.kare(fy.KARANLIK), fy.kare(fy.DOGRU[0])
    kamera = _Kamera([karanlik, karanlik, karanlik, iyi], lambda: None)
    _kamera_kur(monkeypatch, kamera)
    uykular = []
    durak: dict = {}

    def _her_uykuda(n):
        if n == 3:
            # TE-4 (Y521, 2.4.2): 3 kalite kalan turun kayıp STOP'u sürüşü DURAKLATIR — kalite dönse de operatörün Sürdür'ü olmadan
            # sürülmez. Operatör burada Sürdür'e basar (`/ai/pro/surdur` ile aynı: duraklatma kalkar + hemen yeniden ölç).
            durak.update(estop_latch.kayip_duraklatmasi())
            estop_latch.kayip_surdur()
            ns.air._ai_relocalize = True
        if n >= 4:
            ns.air._ai_loop_active = False

    _sahte_zaman(monkeypatch, uykular, _her_uykuda)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    monkeypatch.setattr(ns.air.cabin_camera, "KARE_KARARLILIK_SN", 0.0)  # KP5 açılış beklemesi bu testin konusu değil
    monkeypatch.setattr(
        ns.air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": True, "organ_id": -1, "at": 0.0}
    )
    monkeypatch.setattr(ns.air, "_ai_organ_id", 2)
    monkeypatch.setattr(ns.air, "_ai_relocalize", True)
    monkeypatch.setattr(ns.air, "_ai_hedef_modeli", "kedi")
    monkeypatch.setattr(ns.air, "_ai_duration_min", 5)
    monkeypatch.setattr(ns.air, "_ai_started_at", time.monotonic())
    monkeypatch.setattr(ns.air, "_ai_dongu_no", 43)
    monkeypatch.setattr(ns.air, "_ai_loop_active", True)
    muhur = {"nesil": estop_latch.nesil(), "onay": "test-onay", "dongu": 43, "hedef": 2}
    ns.air._ai_pro_loop(muhur)
    assert len(lokal) == 1, "kalite kalan kare lokalize edildi"
    stoplar = [c for c, s in hw.cagri if not s]
    baslatma = [c for c, s in hw.cagri if s]
    assert stoplar[:7] == [1, 2, 3, 4, 5, 6, 7], "3 doğrulanamayan turda hedef kaybı STOP'u gitmedi"
    assert durak.get("aktif") is True and durak.get("neden") == "hedef", f"TE-4: kayıp STOP'u duraklatmadı ({durak})"
    assert baslatma == [1, 2, 3, 4, 5, 6, 7], "kalite dönünce (Sürdür'den sonra) sürüş sürmedi"

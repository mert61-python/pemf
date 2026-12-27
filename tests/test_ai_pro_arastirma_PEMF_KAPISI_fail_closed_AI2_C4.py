# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""AI-2 C4 — hocanın tüketim kapıları AI Pro'da UÇTAN UCA ve FAIL-CLOSED (plan §3.9; hoca ENTEGRASYON §3).

Bobine (ya da `_predict_and_drive` zarfına) giden yolda: `success=false`, `pemf_valid=false`, fantomda `reliable=false`,
`layout_mismatch`, `control_cancer_missed`, `control_healthy_flagged` → sonuç KULLANILMAZ; `oblique_view`, `low_resolution`,
`ring_partial` → çekim TEKRARLANIR. Kapı sağlayıcının `localize`ındadır: kare lokalize SAYILMAZ → `/propose` taze hedef
bulamaz (409 + EYLEM metni), seans döngüsü `_predict_and_drive`ı ÇAĞIRMAZ. `PEMF_ARASTIRMA_AIPRO=1` iken BİLE (bayrak
araştırma sürüşünü AÇAR; bu kapı geçersiz sonucu yine KESER). Her kapıya iki kol: bayrak AÇIK ve KAPALI.

AĞIRLIK GEREKMEZ: `ai_router._get_or_load_model` sahte boru hattı / öngörücüyle doldurulur (sağlayıcı testleriyle aynı
desen); seans döngüsü GERÇEK `_ai_pro_loop`tur (kamera, donanım ve uyku sahtelenir).
"""

from __future__ import annotations

import time

import numpy as np
import pytest

from pemf_testkit.kd_kalibrasyon_yardimci import (
    kd_gecerli_kalibrasyon,  # noqa: F401,E402  KD · Y259: kalibrasyon ön koşulu sağlanmış (bu dosya başka kuralı ölçer)
)
from pemf_testkit.ortak.ai_pro_arastirma_PEMF_KAPISI_fail_closed_AI2_C4 import _IDS, DURUMLAR, _Hat, _Sonuc, sag

_EYLEM_PETRI = (
    "PEMF değerleri geçersiz: plakanın kabindeki konumu bilinmiyor — kabine ArUco koyun ya da konumu ayarlayın."
)


# ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
# 1. SAF KAPI (tek kaynak)
# ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize("model,boz,neden", DURUMLAR, ids=_IDS)
def test_KRITIK_kapi_her_kosulda_SURULEMEZ_ve_EYLEM_soyler(model, boz, neden):
    from pemf_ai.cv_ortak import pemf_kapisi as pk

    k = pk.degerlendir(_Sonuc(**boz), model=model)
    assert k["surulebilir"] is False and neden in k["nedenler"], k
    assert k["eylem"] and any(m["kod"] == neden for m in k["mesajlar"])


def test_KRITIK_kapi_EKSIK_alanda_FAIL_CLOSED_ve_gecerli_sonucta_ACIK():
    from pemf_ai.cv_ortak import pemf_kapisi as pk

    # v1 sonucu (pemf_valid / reliable alanı YOK) sürülebilir SAYILMAZ.
    eski = type("V1", (), {"success": True, "warnings": [], "method": "aruco_pnp"})()
    assert pk.degerlendir(eski, model="fantom")["nedenler"] == ["pemf_gecersiz", "guvenilir_degil"]
    assert pk.degerlendir({"success": True}, model="petri")["surulebilir"] is False
    assert pk.degerlendir(_Sonuc(), model="fantom")["surulebilir"] is True
    assert pk.degerlendir(_Sonuc(), model="petri")["surulebilir"] is True
    assert pk.degerlendir(_Sonuc(pemf_valid=False), model="petri")["eylem"] == _EYLEM_PETRI
    with pytest.raises(ValueError):
        pk.degerlendir(_Sonuc(), model="kedi")


def test_ic_ice_uyari_kodu_COZULUR():
    from pemf_ai.cv_ortak import pemf_kapisi as pk

    assert pk.uyari_kodlari(["ring_unavailable: ring_partial: halkanin %31'i", "pemf_axis_sign_assumed: x"]) == [
        "ring_unavailable",
        "ring_partial",
        "pemf_axis_sign_assumed",
    ]


# ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
# 2. SAĞLAYICI — kare LOKALİZE SAYILMAZ, ipucu EYLEMİ söyler
# ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize("bayrak", ["1", None], ids=["bayrak_ACIK", "bayrak_KAPALI"])
@pytest.mark.parametrize("model,boz,neden", DURUMLAR, ids=_IDS)
def test_KRITIK_saglayici_GECERSIZ_sonucu_LOKALIZE_saymaz(sag, monkeypatch, bayrak, model, boz, neden):
    hedef, fantom, petri, ong = sag
    if bayrak:
        monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", bayrak)
    else:
        monkeypatch.delenv("PEMF_ARASTIRMA_AIPRO", raising=False)
    s = fantom if model == "fantom" else petri
    _Hat.kuyruk = [_Sonuc(**boz)]
    lz, x, y, z, guven, _ov, ozne, dokum = s.localize(np.zeros((8, 8, 3), np.uint8), 0)
    assert lz is False and (x, y, z, guven) == (0.0, 0.0, 0.0, 0.0) and dokum is None
    assert ozne is True, "özne kadrajda — sorun açı / konum / kalite; 'özne yok' ipucu yanlış yönlendirir"
    meta = s.son_lokalizasyon_meta()
    assert meta["pemf_kapisi"]["surulebilir"] is False and neden in meta["pemf_kapisi"]["nedenler"]
    # AP-13 (istem 48 · S-AP.6): kalite / yerleşim nedeninde ipucu dile çevrilmiş NEDEN + EYLEM (`kapi_uyari_metni`, kabin dili) — hocanın
    # `_EYLEM` metni yalnız Türkçe ve telefon dilindeydi ("tepeden çekip yeniden deneyin"); karşılığı olmayan nedende eylem metni AYNEN.
    beklenen = hedef.kapi_uyari_metni(meta["pemf_kapisi"]) or meta["pemf_kapisi"]["eylem"]
    assert beklenen and s.ipucu(True, "Hedef") == beklenen
    if neden in (
        "guvenilir_degil",
        "layout_mismatch",
        "control_cancer_missed",
        "control_healthy_flagged",
        "oblique_view",
    ):
        assert s.ipucu(True, "Hedef") != meta["pemf_kapisi"]["eylem"], (
            "AP-13: kalite nedeninde telefon dilindeki eylem metni"
        )
    assert ong.cagri == [], "kapı geçmeyen karede doz modeli çağrıldı"


def test_KARSIT_saglayici_GECERLI_sonucu_lokalize_eder(sag):
    hedef, fantom, petri, ong = sag
    for s in (fantom, petri):
        _Hat.kuyruk = [_Sonuc()]
        assert s.localize(np.zeros((8, 8, 3), np.uint8), 0)[0] is True


# ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
# 3. GERÇEK SEANS DÖNGÜSÜ — `_predict_and_drive` ÇAĞRILMAZ, bobin SÜRÜLMEZ (bayrak açık / kapalı)
# ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════


class _Cv2:
    INTER_AREA, IMWRITE_JPEG_QUALITY = 3, 1

    class _Cap:
        def isOpened(self):  # noqa: N802
            return True

        def read(self):
            return True, np.zeros((8, 8, 3), np.uint8)

        def release(self):
            return None

    def VideoCapture(self, *a, **k):  # noqa: N802
        return self._Cap()

    def imencode(self, *a, **k):
        return True, bytearray(b"jpeg")

    def resize(self, img, *a, **k):
        return img


class _Saat:
    def __init__(self, air, tur):
        import time as _t

        self._t, self._air, self.kalan = _t, air, tur

    def __getattr__(self, ad):
        return getattr(self._t, ad)

    def time(self):
        return 1_800_000_000.0

    def sleep(self, _sn):
        self.kalan -= 1
        if self.kalan <= 0:
            self._air._ai_loop_active = False


@pytest.fixture()
def dongu(sag, monkeypatch):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    snap = (dict(air._ai_organ_cache), air._ai_organ_id, air._ai_hedef_modeli)
    with apis._session_lock:
        sess = dict(apis._active_session)
    iz = {"tahmin": [], "surus": []}
    monkeypatch.setattr(air, "cv2", _Cv2())
    monkeypatch.setattr(
        air, "_predict_and_drive", lambda *a, **k: iz["tahmin"].append(a) or ([0.5] * 7, [0.0] * 7, 1.0)
    )
    monkeypatch.setattr(air, "_drive_coils_ai_pro", lambda D, P: iz["surus"].append(D))
    monkeypatch.setattr(apis, "_stop_session_coils", lambda c=None: None)
    monkeypatch.setattr(apis, "_ws_broadcast_sync", lambda *a, **k: None)
    monkeypatch.setattr(apis, "update_live_session_state", lambda *a, **k: None)
    monkeypatch.setattr(apis, "_mqtt_publish", lambda *a, **k: True)
    monkeypatch.setattr(apis, "state", None)
    monkeypatch.setattr(air, "_ai_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", True)
    monkeypatch.setattr(air, "_ai_organ_id", 0)
    air._ai_organ_cache.update({"at": 0.0, "organ_id": -1, "localized": False, "guven_dokumu": None})
    with apis._session_lock:
        apis._active_session.clear()
        apis._active_session.update({"is_active": True, "session_id": "ai_1", "mode": "AI Pro · Fantom Tümör"})

    def kos(model, sonuc, tur=2):
        monkeypatch.setattr(air, "_ai_hedef_modeli", model)
        _Hat.kuyruk = [sonuc]
        saat = _Saat(air, tur)
        monkeypatch.setattr(air, "time", saat)
        air._ai_loop_active = True
        air._ai_pro_loop()
        assert saat.kalan <= 0, "döngü dönmedi — kapı bir şey ölçmedi"

    yield air, iz, kos
    air._ai_loop_active = False
    air._ai_organ_cache.clear()
    air._ai_organ_cache.update(snap[0])
    air._ai_organ_id, air._ai_hedef_modeli = snap[1], snap[2]
    with apis._session_lock:
        apis._active_session.clear()
        apis._active_session.update(sess)


@pytest.mark.parametrize("bayrak", ["1", None], ids=["bayrak_ACIK", "bayrak_KAPALI"])
@pytest.mark.parametrize("model,boz,neden", DURUMLAR, ids=_IDS)
def test_KRITIK_seans_dongusu_GECERSIZ_sonucla_TAHMIN_ve_SURUS_YOK(dongu, monkeypatch, bayrak, model, boz, neden):
    air, iz, kos = dongu
    if bayrak:
        monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", bayrak)
    else:
        monkeypatch.delenv("PEMF_ARASTIRMA_AIPRO", raising=False)
    kos(model, _Sonuc(**boz))
    assert iz["tahmin"] == [] and iz["surus"] == [], f"{neden}: _predict_and_drive / bobin çağrıldı ({iz})"
    assert air._ai_organ_cache["localized"] is False


def test_KARSIT_seans_dongusu_GECERLI_sonucla_TAHMIN_cagrilir(dongu, monkeypatch):
    """Kapı "her zaman reddet"e dönüşmedi: geçerli ArUco sonucunda döngü tahmin ister (bayrak açık)."""
    air, iz, kos = dongu
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")
    kos("fantom", _Sonuc())
    assert iz["tahmin"], "geçerli sonuçta tahmin çağrılmadı — düzenek kör"


# ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
# 4. /propose — taze hedef yok → 409 + EYLEM (bayrak açık); bayrak kapalıyken bayrak reddi
# ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize("bayrak", ["1", None], ids=["bayrak_ACIK", "bayrak_KAPALI"])
def test_KRITIK_propose_GECERSIZ_petri_karesinde_409(sag, monkeypatch, bayrak):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis
    from fastapi.testclient import TestClient

    hedef, fantom, petri, ong = sag
    if bayrak:
        monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", bayrak)
    else:
        monkeypatch.delenv("PEMF_ARASTIRMA_AIPRO", raising=False)
    tahmin = []
    monkeypatch.setattr(air, "_predict_and_drive", lambda *a, **k: tahmin.append(a) or ([0.3] * 7, [0.0] * 7, 0.5))
    monkeypatch.setattr(air, "_ai_hedef_modeli", "petri")
    snap = dict(air._ai_organ_cache)
    try:
        _Hat.kuyruk = [_Sonuc(pemf_valid=False)]
        lz, x, y, z, rel, ov, ozne, *ek = air._localize_organ(np.zeros((8, 8, 3), np.uint8), 0)  # hazırlık turu
        with air._ai_cache_lock:
            air._ai_organ_cache.update(
                {
                    "x_mm": x,
                    "y_mm": y,
                    "z_mm": z,
                    "reliability": rel,
                    "localized": lz,
                    "at": time.time(),
                    "organ_id": 0,
                    "kedi_var": ozne,
                    "model": "petri",
                    **air._saglayici_cache_alanlari(),
                }
            )
        r = TestClient(apis.app).post(
            "/api/ai/pro/propose", json={"organ_id": 0, "duration_minutes": 5, "model": "petri"}
        )
        assert r.status_code == 409, r.text[:300]
        if bayrak:
            assert _EYLEM_PETRI in r.json()["detail"], r.json()["detail"]
        else:
            assert "tezgâh" in r.json()["detail"].lower()
        assert tahmin == [], "geçersiz karede öneri dozu hesaplandı"
    finally:
        air._ai_organ_cache.clear()
        air._ai_organ_cache.update(snap)


def test_KRITIK_petri_24_kuyucugun_HEPSI_hedef_secilebilir(sag):
    """v2 plaka kipi 24 (96'lık plakada 96) kuyucuk verir; eski 8'lik tavan kuyu 9–24'ü `/propose` / `/start` / organ /
    hazırlık doğrulamasında 422 ile REDDEDERDİ. Fantomun tavanı değişmez (5 tümör + eski fantom)."""
    hedef, fantom, petri, ong = sag
    assert set(range(0, 25)) <= petri.hedef_idleri() and 96 in petri.hedef_idleri()
    assert fantom.hedef_idleri() == frozenset(range(0, 9))

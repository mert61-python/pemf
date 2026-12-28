# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI2 (istem 98 · Y436) — dijital ikiz v2'nin ana sunucu bağlantıları (`api/api_server.py` + `security/auth.py`).

SÖZLEŞME:
  * `/ws` `{"type": "ikiz_abone", "acik": bool}` → `_ikiz_yayini.abone`; bağlantı kopunca abonelik SİLİNİR. STM telemetrisi ikiz yayınına
    (yalnız kopya) gider. Sağlayıcılar: geometri veri kökündeki alan kalibrasyonundan (yoksa / bozuksa durum kodu, hata → `hata`),
    hedef AI Pro önbelleği + sürülen bobinler + aktif seanstan, sensör bağlamı Y308 konumu + aynı noktadaki son canlı alan değeri.
  * `GET /api/ikiz/arsiv` KİMLİK İSTER (muaf DEĞİL): uzak anahtarsız 401, eşleştirilmemiş LAN 401; loopback 200 + ETag; koşullu 304.
  * `/ikiz/` statik kökü (paket varsa) kimliksiz; yanıtlar YALITILMIŞ çerçeve CSP'si (yalnız `<köken>/ikiz/`, satır içi betik yok,
    `frame-ancestors` köken) + `Access-Control-Allow-Origin: *` taşır; API yanıtlarına `*` SIZMAZ. Paket yoksa `/ikiz/ikiz-paketi.json` 404
    (401 DEĞİL) → arayüz DEMA'yı açar.
  * Muafiyet ÖNEKLE: `/ikiz/` evet; `/ikiz`, `/ikizler`, `/api/ikiz/…` hayır — kimlik katmanı yüklenemezken (FAIL-CLOSED) de.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import time

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import kok

KOK = str(kok())
DOGRU = "DI2-dogru-anahtar-0123456789abcdef"
TUNEL = {"cf-connecting-ip": "203.0.113.47"}


@pytest.fixture
def api():
    from pemf_backend.api import api_server

    return api_server


@pytest.fixture
def kimlikli(monkeypatch, api):
    import pemf_backend.security.auth as auth

    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(auth, "_token", DOGRU)
    api._rl_hits.clear()
    yield auth
    api._rl_hits.clear()


@pytest.fixture
def ikiz_koku(api, tmp_path):
    """Sahte ikiz derlemesi '/ikiz'e bağlı (arayüz '/' bağlamasından ÖNCE); test sonunda rota kaldırılır."""
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(
        '<!doctype html><script type="module" src="./assets/a.js"></script>', encoding="utf-8"
    )
    (dist / "assets" / "a.js").write_text("console.log(1)", encoding="utf-8")
    (dist / "ikiz-paketi.json").write_text('{"surum": "v2.0.0", "dosyalar": {}}', encoding="utf-8")
    once = list(api.app.router.routes)
    yol = api._ikiz_kokunu_bagla(api.app, [tmp_path / "yok", dist])
    yield yol, dist
    api.app.router.routes[:] = once


# ── WS + telemetri ────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_DI2_ws_ikiz_ABONE_ol_cik_KOPUNCA_silinir(api, monkeypatch):
    olaylar = []
    monkeypatch.setattr(api._ikiz_yayini, "abone", lambda ws, acik: olaylar.append((id(ws), bool(acik))))
    c = TestClient(api.app)
    with c.websocket_connect("/ws") as ws:
        assert ws.receive_json()["type"] == "snapshot"
        ws.send_text(json.dumps({"type": "ikiz_abone", "acik": True}))
        ws.send_text(json.dumps({"type": "ikiz_abone"}))
        ws.send_text(json.dumps({"type": "bilinmeyen_tur", "acik": True}))  # tanınmayan tür → aboneliğe dokunmaz
        ws.send_text(json.dumps({"type": "ping"}))
        assert ws.receive_json()["type"] == "pong"
    t0 = time.monotonic()
    while len(olaylar) < 3 and time.monotonic() - t0 < 5:
        time.sleep(0.01)
    assert len({k for k, _ in olaylar}) == 1 and [a for _, a in olaylar] == [True, False, False]


def test_KRITIK_DI2_stm_telemetrisi_IKIZ_yayinina_gider(api, monkeypatch):
    from types import SimpleNamespace

    gelen = []
    monkeypatch.setattr(api._ikiz_yayini, "telemetri", lambda b, d: gelen.append((b, dict(d))))
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda *a, **k: None)
    monkeypatch.setattr(api, "_push_notification", lambda *a, **k: None)
    monkeypatch.setattr(api, "_sensor_kaydedici", SimpleNamespace(kaydet_arka_planda=lambda *a, **k: None))
    for govde in ({"coil_id": 6, "magnetic_field": 0.42}, {"coil_id": 6, "alan_dogrulanamadi": True}):
        api._handle_backend_event(SimpleNamespace(event_type="hardware.stm.telemetry", data=govde))
    assert gelen[0] == (6, {"coil_id": 6, "magnetic_field": 0.42})
    assert gelen[1][0] == 6 and gelen[1][1].get("alan_dogrulanamadi") is True


def test_DI2_ikiz_gonderimi_YALNIZ_abonelere_alan_sensoru_saklanir(api, monkeypatch):
    giden = []
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda ileti, alicilar=None: giden.append((ileti["type"], alicilar)))
    w = object()
    api._ikiz_yayini._gonder({"type": "ikiz_sensor", "data": {}}, [w])
    assert giden == [("ikiz_sensor", [w])]
    monkeypatch.setattr(api, "_ikiz_alan_sensoru", (None, None))
    api._canli_alan_gonder(
        {"type": "alan_haritasi", "data": {"durum": "tamam", "sensor": {"konumMm": [1, 2, 3], "mT": 0.7}}}, [w]
    )
    assert api._ikiz_alan_sensoru == ([1, 2, 3], 0.7)
    api._canli_alan_gonder({"type": "alan_haritasi", "data": {"durum": "sifir"}}, [w])
    assert api._ikiz_alan_sensoru == (None, None)


# ── sağlayıcılar ──────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_DI2_geometri_saglayicisi_VERI_KOKUNDEKI_kalibrasyondan(api, monkeypatch, tmp_path):
    from pemf_backend.common import path_utils

    monkeypatch.setattr(path_utils, "get_app_data_directory", lambda: str(tmp_path))
    g, kim = api._ikiz_geometri()
    assert g["durum"] == kim == "kalibrasyonYok" and g["bobinler"] == []
    d = tmp_path / "kabin_kalibrasyonu"
    d.mkdir()
    shutil.copy(
        os.path.join(KOK, "backend", "server", "tests", "veri", "odak_kalibrasyon_ornek.json"),
        d / "alan_kalibrasyonu.json",
    )
    os.utime(d / "alan_kalibrasyonu.json", (1764547200, 1764547200))  # 2025-12-01 (UTC) → yerel gün
    g, kim = api._ikiz_geometri()
    assert g["durum"] == "tamam" and kim == g["kalibrasyon"] and len(g["bobinler"]) == 7
    assert g["kaynakTarihi"] in ("2025-11-30", "2025-12-01")
    (d / "alan_kalibrasyonu.json").write_text("{bozuk", encoding="utf-8")
    g, kim = api._ikiz_geometri()
    assert g["durum"] == kim == "kalibrasyonBozuk"
    monkeypatch.setattr(path_utils, "get_app_data_directory", lambda: (_ for _ in ()).throw(OSError("kök yok")))
    g, kim = api._ikiz_geometri()
    assert g["durum"] == kim == "hata" and g["cerceve"] is None


def test_KRITIK_DI2_hedef_saglayicisi_AI_Pro_ve_seans_BEYAZ_LISTE(api, monkeypatch):
    from pemf_backend.api import ai_router as air

    class _HW:
        def calisan_bobin_durumu(self):
            return {2: {"freq": 100.0, "duty": 0.3, "phase": 45.0}}

    monkeypatch.setattr(api.state, "hardware", _HW())
    monkeypatch.setattr(air, "_ai_loop_active", True)
    monkeypatch.setattr(air, "_ai_hedef_modeli", "petri")
    monkeypatch.setitem(air._ai_organ_cache, "localized", True)
    for k, v in (("x_mm", 1.0), ("y_mm", 2.0), ("z_mm", 3.0)):
        monkeypatch.setitem(air._ai_organ_cache, k, v)
    at = dict(api._live_state["activeTreatment"])
    monkeypatch.setitem(
        api._live_state,
        "activeTreatment",
        dict(at, isActive=True, mode="aiPro", durationSec=600, elapsedSec=5, patientName="Pamuk"),
    )
    h = api._ikiz_hedef()
    assert h["kaynak"] == "aiPro" and h["hedefTuru"] == "petri" and h["hedefler"][0]["konumMm"] == [1.0, 2.0, 3.0]
    assert h["plan"]["bobinler"] == [{"bobin": 2, "dutyYuzde": 30.0, "fazDerece": 45.0}]
    assert h["seans"] == {"tur": "aiPro", "sureSn": 600.0, "gecenSn": 5.0} and "Pamuk" not in json.dumps(h)
    monkeypatch.setattr(air, "_ai_loop_active", False)
    monkeypatch.setitem(api._live_state, "activeTreatment", dict(at, isActive=False))
    h = api._ikiz_hedef()
    assert h["kaynak"] == "yok" and h["seans"] is None and h["plan"] is None


def test_DI2_sensor_baglami_KONUM_ve_ayni_noktanin_MODEL_degeri(api, monkeypatch):
    monkeypatch.setattr(api, "_canli_alan_sensor_noktasi", lambda: None)
    assert api._ikiz_sensor_baglami() == (None, None)
    monkeypatch.setattr(api, "_canli_alan_sensor_noktasi", lambda: {"konumCm": [1, 2, 3], "konumMm": None})
    assert api._ikiz_sensor_baglami() == (None, None)
    monkeypatch.setattr(
        api, "_canli_alan_sensor_noktasi", lambda: {"konumCm": [1, 2, 3], "konumMm": [10.0, 20.0, 30.0]}
    )
    monkeypatch.setattr(api, "_ikiz_alan_sensoru", ([10.0, 20.0, 30.0], 0.9))
    assert api._ikiz_sensor_baglami() == ([10.0, 20.0, 30.0], 0.9)
    monkeypatch.setattr(api, "_ikiz_alan_sensoru", ([0.0, 0.0, 0.0], 0.9))
    assert api._ikiz_sensor_baglami() == ([10.0, 20.0, 30.0], None)


# ── arşiv ucu (kimlikli) ──────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_DI2_arsiv_KIMLIK_ister_loopback_200_ETag_304(api, kimlikli):
    from pemf_backend.field import ikiz_veri

    uzak = TestClient(api.app, client=("127.0.0.1", 51347), raise_server_exceptions=False)
    assert uzak.get("/api/ikiz/arsiv", headers=TUNEL).status_code == 401
    lan = TestClient(api.app, client=("192.168.1.20", 51348))
    assert lan.get("/api/ikiz/arsiv").status_code == 401
    r = uzak.get("/api/ikiz/arsiv", headers=dict(TUNEL, **{"X-API-Key": DOGRU}))
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/json")
    govde, etag = ikiz_veri.arsiv()
    assert r.content == govde and r.headers["etag"] == etag and "access-control-allow-origin" not in r.headers
    yerel = TestClient(api.app, client=("127.0.0.1", 51349))
    assert yerel.get("/api/ikiz/arsiv").status_code == 200
    r = yerel.get("/api/ikiz/arsiv", headers={"If-None-Match": etag})
    assert r.status_code == 304 and r.headers["etag"] == etag and r.content == b""
    assert yerel.get("/api/ikiz/arsiv", headers={"If-None-Match": '"baska"'}).status_code == 200


# ── /ikiz/ statik kök ─────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_DI2_ikiz_koku_CSP_CORS_ve_KIMLIKSIZ(api, kimlikli, ikiz_koku):
    yol, dist = ikiz_koku
    assert yol == str(dist)
    lan = TestClient(api.app, client=("192.168.1.20", 51348))
    r = lan.get("/ikiz/index.html", headers={"Origin": "null"})
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == "*"
    csp = r.headers["content-security-policy"]
    assert "script-src http://testserver/ikiz/;" in csp and "connect-src http://testserver/ikiz/ blob: data:;" in csp
    assert "default-src 'none'" in csp and "'unsafe-inline'" not in csp.split("style-src")[0]
    assert "frame-ancestors http://testserver;" in csp and "form-action 'none'" in csp and "/api" not in csp
    assert r.headers["cache-control"] == "no-store, must-revalidate"
    js = lan.get("/ikiz/assets/a.js")
    assert (
        js.status_code == 200
        and js.headers["access-control-allow-origin"] == "*"
        and "/ikiz/" in js.headers["content-security-policy"]
    )
    assert lan.get("/ikiz/ikiz-paketi.json").json()["surum"] == "v2.0.0"
    tunel = TestClient(api.app, client=("127.0.0.1", 1), base_url="http://cihaz.ornek:8443")
    csp2 = tunel.get("/ikiz/index.html", headers=dict(TUNEL, **{"x-forwarded-proto": "https, http"})).headers[
        "content-security-policy"
    ]
    assert "script-src https://cihaz.ornek:8443/ikiz/;" in csp2 and "frame-ancestors https://cihaz.ornek:8443;" in csp2
    # API yanıtlarına `*` sızmaz; arayüzün kendi CSP'si değişmez
    a = TestClient(api.app, client=("127.0.0.1", 2)).get("/api/health", headers={"Origin": "null"})
    assert "access-control-allow-origin" not in a.headers


def test_DI2_ikiz_DISI_html_ARAYUZ_CSPsini_korur(api, kimlikli, tmp_path):
    from starlette.routing import Mount
    from starlette.staticfiles import StaticFiles

    (tmp_path / "index.html").write_text("<!doctype html><p>x</p>", encoding="utf-8")
    once = list(api.app.router.routes)
    api.app.router.routes.insert(
        0, Mount("/ikizdisi", app=StaticFiles(directory=str(tmp_path), html=True), name="ikizdisi")
    )
    try:
        r = TestClient(api.app, client=("127.0.0.1", 3)).get("/ikizdisi/index.html")
    finally:
        api.app.router.routes[:] = once
    csp = r.headers["content-security-policy"]
    assert (
        r.status_code == 200 and "connect-src 'self' blob: data: https://*.supabase.co" in csp and "/ikiz/" not in csp
    )
    assert "access-control-allow-origin" not in r.headers


def test_DI2_ikiz_csp_HOST_yoksa_HICBIR_kaynak():
    from types import SimpleNamespace

    from pemf_backend.api.api_server import _ikiz_csp

    istek = SimpleNamespace(headers={}, url=SimpleNamespace(scheme=""))
    csp = _ikiz_csp(istek)
    assert "script-src 'none';" in csp and "frame-ancestors 'none';" in csp and "http" not in csp


def test_KRITIK_DI2_paket_YOKSA_baglanmaz_ve_kesif_404_401_DEGIL(api, kimlikli, tmp_path):
    once = list(api.app.router.routes)
    assert api._ikiz_kokunu_bagla(api.app, [tmp_path, tmp_path / "x"]) is None
    assert list(api.app.router.routes) == once
    lan = TestClient(api.app, client=("192.168.1.20", 51348), raise_server_exceptions=False)
    assert lan.get("/ikiz/ikiz-paketi.json").status_code == 404
    uzak = TestClient(api.app, client=("127.0.0.1", 51347), raise_server_exceptions=False)
    assert uzak.get("/ikiz/ikiz-paketi.json", headers=TUNEL).status_code == 404  # uzakta da muaf (anahtarsız keşif)
    assert uzak.get("/ikizler", headers=TUNEL).status_code == 401  # önek: `/ikiz/` değil
    from pemf_backend.security import auth

    assert auth.is_exempt("/ikiz/index.html") and auth.is_exempt("/ikiz/assets/x.js")
    for yol in ("/ikiz", "/ikizler", "/api/ikiz/arsiv", "/api/ikiz/kamera/kare", "/x/ikiz/"):
        assert not auth.is_exempt(yol), yol


def test_DI2_kok_ARAYUZ_baglamasindan_ONCE_eklenir(api, tmp_path):
    from fastapi import FastAPI
    from starlette.routing import Mount
    from starlette.staticfiles import StaticFiles

    (tmp_path / "index.html").write_text("x", encoding="utf-8")
    u = FastAPI()
    u.get("/a")(lambda: 1)
    u.mount("/", StaticFiles(directory=str(tmp_path), html=True), name="frontend")
    api._ikiz_kokunu_bagla(u, [tmp_path])
    yollar = [r.path for r in u.router.routes if isinstance(r, Mount)]
    assert yollar == ["/ikiz", ""]
    bos = FastAPI()
    api._ikiz_kokunu_bagla(bos, [tmp_path])  # '/' yoksa sona
    assert [r.path for r in bos.router.routes][-1] == "/ikiz"


def test_KRITIK_DI2_FAIL_CLOSED_yalniz_ONEK_muaf(api, kimlikli, ikiz_koku, monkeypatch):
    monkeypatch.setattr(api, "_RL_REMOTE_MAX", 0)
    monkeypatch.setitem(
        sys.modules, "pemf_backend.security.auth", None
    )  # `from pemf_backend.security.auth import …` → ImportError (fail-closed dalı)
    c = TestClient(api.app, client=("192.168.1.20", 51348), raise_server_exceptions=False)
    assert c.get("/ikiz/index.html").status_code == 200
    assert c.get("/api/ikiz/arsiv").status_code == 503
    assert c.get("/x/ikiz/y").status_code == 503

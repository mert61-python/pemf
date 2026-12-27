# Author: mertaygn, cglrgrkn
"""Kritik yol: emergency_stop her zaman çalışır + aynı anda iki seans engeli (409)."""

import pytest
from fastapi.testclient import TestClient

from pemf_testkit.topoloji import TUM_ESP  # faz 4: literal bobin numarasi YASAK


@pytest.fixture(autouse=True)
def _esp_acik(monkeypatch):
    """⚠️ ESP ALT SİSTEMİ AÇIK (2026-09-12).

    Bu dosya ESP bobinleriyle (6-8) seans açıyor — STM donanımı gerektirmesin diye. ESP
    kapalıyken `/session/start` artık o bobinleri kapsamdan ÇIKARIYOR ve "hiçbir bobin
    sürülmedi" diye reddediyor (hayalet bobin-8 kaydını önleyen düzeltme; sahip bildirimi:
    "bobin 8 görünüyor ama aslında çalışmıyor").

    Kural: ESP kodu SİLİNMEZ, testler `PEMF_ESP_ENABLED=1` ile KOŞMAYA DEVAM EDER
    (bkz. test_internetsiz_ve_esp_kapali.py::test_KRITIK_bayrakla_ESP_GERI_GELIR).
    ⚠️ `monkeypatch` ile: modül seviyesinde `os.environ` yazmak sonraki test modüllerine
    SIZAR ve "ESP kapalı" kapılarını sessizce yeşile boyardı.
    """
    monkeypatch.setenv("PEMF_ESP_ENABLED", "1")


@pytest.fixture(scope="module")
def client():
    from pemf_backend.api import api_server

    return TestClient(api_server.app)


def test_emergency_stop_reports_transport_status(client):
    # Audit P2: emergency_stop status'u artik transport sonuclarindan TURETIR (eskiden kosulsuz
    # 'success' donuyordu = yanlis-guvence; STM hatasi + broker cokuk olsa bile UI 'ciktilar kesildi'
    # saniyordu). Endpoint 200 doner + honest status (success/partial/error) + confirmed alani gelir.
    r = client.post("/api/hardware/emergency_stop")
    assert r.status_code == 200
    body = r.json()
    assert body.get("status") in ("success", "partial", "error")
    assert isinstance(body.get("confirmed"), bool)
    # D5 devri (DALGA-1 §7 · 1-H inc. O-11.1): küme iddiası tek başına TOTOLOJİKTİ — durumu sabit "success" yapan mutant bu
    # dosyada 5/5 YEŞİL kalıyordu (k5 ölçümü). Dürüst durum, teyitle TUTARLI olmalı: "success" YALNIZ iki taşıma da teyitliyse.
    assert (body["status"] == "success") is body["confirmed"], body


def test_double_session_start_conflicts(client):
    payload = {"coil_ids": sorted(TUM_ESP), "frequency": 50, "duty": 25, "duration_minutes": 10, "mode": "Test"}
    # önce temizle
    client.post("/api/session/stop")
    r1 = client.post("/api/session/start", json=payload)
    assert r1.status_code == 200
    r2 = client.post("/api/session/start", json=payload)
    assert r2.status_code == 409
    client.post("/api/session/stop")


def test_emergency_stop_deactivates_session(client):
    payload = {"coil_ids": sorted(TUM_ESP), "frequency": 50, "duty": 25, "duration_minutes": 10, "mode": "Test"}
    client.post("/api/session/start", json=payload)
    client.post("/api/hardware/emergency_stop")
    active = client.get("/api/session/active").json()
    is_active = active.get("is_active") or (active.get("session") or {}).get("is_active")
    assert not is_active


def test_session_start_rejects_oversized_coil_ids(client):
    """DENETIM P1 regresyonu: /api/session/start bobin listesi sınırsız olmamalı.

    Hata: `coil_ids: list = []` (eleman tipi/uzunluk kısıtı yok) → {"coil_ids": [6]*20000}
    ESP bobin başına AYRI daemon-thread açıyordu (her biri socket+paho connect) → thread/handle
    tükenmesi; aynı anda süren gerçek tedavide süre-watchdog açlık çekip bobinler planlanandan
    uzun enerjili kalabilirdi. /api/coil/batch zaten `_seen[:8]` ile korunuyordu.
    """
    r = client.post("/api/session/start", json={"coil_ids": [6] * 20000, "duration_minutes": 1})
    assert r.status_code == 422, "8'den uzun bobin listesi sınırda reddedilmeli"


def test_session_start_dedups_coil_ids(client, tmp_path, monkeypatch):
    """Tekrarlı/aralık-dışı bobin id'leri normalize edilmeli (derinlemesine savunma).

    ⚠️ D1.36 (B-10.110): bu test eskiden `state.hardware` olmadan koşuyordu → STM bobinli seans
    503 alıyor, `if r.status_code == 200:` iddiayı hiç koşturmuyordu (dedup filtresi `if True:`
    yapılsa YEŞİL). Artık GERÇEK HardwareController (kayıtçı kuyruk) + tmp tedavi DB'si ile 200'e
    ULAŞILIR; aralık dışı (9) ve tekrarlar düşer, her bobin donanıma TEK KEZ başlatılır."""
    from pemf_backend.api import api_server as api
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.device import live_state
    from pemf_backend.session import coil_run_tracker

    from pemf_testkit.kayitci_donanim import gercek_hc

    db = TreatmentHistoryDB(tmp_path)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(coil_run_tracker, "_treatment_db_getter", lambda: db)
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda *a, **k: None)
    live_state.stm_komut_kabulu_bildir()
    with gercek_hc() as hc:
        baslatilan = []
        _orj = hc.update_coil

        def _sayan(coil_id, *a, **k):
            baslatilan.append(coil_id)
            return _orj(coil_id, *a, **k)

        hc.update_coil = _sayan
        monkeypatch.setattr(api.state, "hardware", hc)
        try:
            r = client.post(
                "/api/session/start",
                json={"coil_ids": [1, 1, 2, 2, 9], "duration_minutes": 1, "patient_name": "T"},
            )
            assert r.status_code == 200, f"seans başlamadı — dedup iddiası koşmaz: {r.status_code} {r.text[:200]}"
            assert r.json()["session"]["coil_ids"] == [1, 2]
            with api._session_lock:
                assert api._active_session.get("coil_ids") == [1, 2]
            assert sorted(baslatilan) == [1, 2], f"donanıma başlatılan bobinler {baslatilan} (her biri TEK kez olmalı)"
        finally:
            client.post("/api/session/stop")
            db.close_connections()

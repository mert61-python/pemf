# Author: mertaygn, cglrgrkn
"""Faz-1 (B-2.2 session-state ayrımı — refactor-ÖNCESİ DAVRANIŞ KİLİDİ).

`_active_session` + `start_session` / `stop_session` / `start_ai_session` — seansın in-memory
yaşam-döngüsü. B-2.2 son kademesinde `_active_session` `backend/server/src/pemf_backend/session/session_state.py`'ye taşınacak;
bunun ÖN KOŞULU `start_session`/`start_ai_session`'daki REBIND'i (`_active_session = {...}`) in-place
mutasyona (`.clear()+.update()`) normalize etmek (aksi halde alias kopar). Bu testler MEVCUT gözlenen
davranışı kilitler → normalizasyon + taşıma sonrası AYNI testler yeşil kalmalı = davranış birebir.

ESP-only bobinler (6-8) → STM donanımı gerekmez; MQTT/DB/broker mock'lanır. `asyncio.run` ile
doğrudan çağrı (TestClient YOK → watchdog thread'i kurulan seansı bozmaz, deterministik)."""

import asyncio

import pytest

from pemf_testkit.topoloji import TUM_ESP  # faz 4: literal bobin numarasi YASAK


class _SahteIstek:
    """`start_session` 2026-08-09'da `request` almaya başladı: kaydın SAHİBİNİ artık sunucu
    belirliyor (bkz. pemf_backend.security.auth.cozumlenmis_operator) — `operator_email` istemci beyanı
    olmaktan çıktı. Bu dosya HTTP katmanını atlayıp fonksiyonu doğrudan çağırdığı için asgari
    bir istek nesnesi gerekiyor. Jeton yok → beyan yolu (cihazda kayıtlı operatör olmadığından
    beyan kabul edilir; kimlik kapısı backend/server/tests/test_operator_identity_server_side.py'de test edilir).
    """

    headers: dict = {}
    query_params: dict = {}


@pytest.fixture()
def api(monkeypatch):
    """İzole api_server: MQTT/DB/broker mock + tüm seans state'i temiz."""
    from pemf_backend.api import api_server

    # ⚠️ ESP ALT SİSTEMİ AÇIK (2026-09-12): bu dosya ESP bobinleriyle seans açıyor
    # (STM donanımı gerektirmesin diye). ESP kapalıyken `/session/start` artık o bobinleri
    # kapsamdan ÇIKARIYOR ve "hiçbir bobin sürülmedi" diye reddediyor — hayalet bobin-8
    # kaydını önleyen düzeltme (sahip bildirimi: "bobin 8 görünüyor ama çalışmıyor").
    # Deponun kuralı: kod SİLİNMEZ, testler `PEMF_ESP_ENABLED=1` ile KOŞMAYA DEVAM EDER.
    monkeypatch.setenv("PEMF_ESP_ENABLED", "1")
    monkeypatch.setattr(api_server, "_mqtt_publish", lambda *a, **k: True)
    # ⚠️ Y65 (sahip, 1-G): tedavi kaydının DB satırı AÇILAMAYAN seans BAŞLAMAZ (503) — eskiden burada DB `None` verilip
    # seans "best-effort" satırsız başlatılıyordu. Bu dosyanın konusu BELLEK-İÇİ yaşam döngüsü, DB değil → satırı açan
    # asgari sahte DB (yerleşik desen: `test_operator_identity_server_side.py` `_SahteDB`). Y65'in kendisi:
    # `test_Y65_tedavi_kaydi_ACILAMAZSA_seans_BASLAMAZ.py`.
    import itertools

    sayac = itertools.count(1)

    class _SahteDB:
        def start_session(self, **_kw):
            return next(sayac)

        def __getattr__(self, _ad):
            return lambda *a, **k: None

    _db = _SahteDB()
    monkeypatch.setattr(api_server, "_get_treatment_db", lambda: _db)
    # ⚠️ 2026-08-09: DB hazır değilse seans 503 ile reddediliyor (kayıtsız tedavi kapısı). Bu dosyanın konusu
    # BELLEK-İÇİ yaşam döngüsü, DB değil → kapıyı da devre dışı bırak. Kapının KENDİSİ `test_db_ready_gate.py`'de.
    monkeypatch.setattr(api_server, "_kayit_db_hazir", lambda: (True, ""))
    monkeypatch.setattr(api_server, "_broker_reachable", lambda: True)
    # ⚠️ 2-B D2.41: `_SahteIstek` varsayımı ("cihazda kayıtlı operatör YOK → beyan kabul", Kural 2) EN ALT katta sabitlenir.
    # Seans `operator_name`i artık kayıtlı operatör listesine bakıyor; başka bir dosyanın süreçte bıraktığı operatör bu
    # dosyayı sessizce "kayıtlı operatörlü cihaz" kipine sokuyordu (ölçüldü: test_operators_api / test_audit_trail sonrası).
    from pemf_backend.security import auth_db as _adb

    class _OperatorsuzKayit:
        def operator_exists(self, _e, kati=False):
            return False

        def list_operators(self, kati=False):
            return []

    monkeypatch.setattr(_adb, "get_auth_db", lambda: _OperatorsuzKayit())
    with api_server._session_lock:
        api_server._active_session.clear()
    with api_server._active_coil_runs_lock:
        api_server._active_coil_runs.clear()
    with api_server._coil_run_stats_lock:
        api_server._coil_run_stats.clear()
    with api_server._sensor_sample_buffer_lock:
        api_server._sensor_sample_buffer.clear()
    return api_server


def _payload(api, **kw):
    base = dict(
        coil_ids=sorted(TUM_ESP),
        mode="Manuel",
        operator_name="op",
        frequency=50,
        duty=25,
        intensity=2.0,
        phase=0,
        duration_minutes=20,
    )
    base.update(kw)
    return api.SessionStartPayload(**base)


# ── start_session: _active_session doğru doldurulur ──────────────────────────
def test_start_session_populates_active_session(api):
    resp = asyncio.run(api.start_session(_payload(api), _SahteIstek()))
    assert resp["status"] == "success"
    with api._session_lock:
        s = dict(api._active_session)
    assert s["is_active"] is True
    assert s["coil_ids"] == sorted(TUM_ESP)
    assert s["mode"] == "Manuel"
    assert s["operator_name"] == "op"
    assert s["session_id"].startswith("react_")
    assert s["db_session_id"] == 1  # Y65: sahte DB'nin açtığı satır (satırsız seans artık BAŞLAMAZ)


def test_start_session_rejects_double_start(api):
    asyncio.run(api.start_session(_payload(api), _SahteIstek()))
    with pytest.raises(Exception) as ei:  # HTTPException 409
        asyncio.run(api.start_session(_payload(api), _SahteIstek()))
    assert getattr(ei.value, "status_code", None) == 409


# ── stop_session: aktif→pasif + boş→ok ───────────────────────────────────────
def test_stop_session_no_active_returns_ok(api):
    resp = asyncio.run(api.stop_session())
    assert resp["status"] == "ok"
    assert "Aktif seans yok" in resp["message"]


def test_stop_session_marks_inactive(api):
    asyncio.run(api.start_session(_payload(api), _SahteIstek()))
    asyncio.run(api.stop_session())
    with api._session_lock:
        assert api._active_session.get("is_active") is False


# ── start_ai_session: AI modu + manuel seansı devralma ───────────────────────
def test_start_ai_session_sets_ai_mode(api):
    api.start_ai_session(freq=10, duty=25, duration_minutes=15, coil_ids=[6, 7], mode="AI")
    with api._session_lock:
        s = dict(api._active_session)
    assert s["is_active"] is True
    assert s["mode"] == "AI"
    assert s["session_id"].startswith("ai_")
    assert s["coil_ids"] == [6, 7]


# ── B-2.2 extraction invariantı: _active_session kimliği SABİT (rebind YOK) → alias çalışır ─────
def test_active_session_identity_stable_across_start(api):
    """start_session artık `_active_session`'ı REBIND etmez (in-place clear+update) → dict kimliği
    korunur. session_state alias'ının doğruluğu buna bağlı (rebind olsaydı alias eski dict'e kalırdı)."""
    before = api._active_session
    asyncio.run(api.start_session(_payload(api), _SahteIstek()))
    assert api._active_session is before, "start_session _active_session'ı rebind etti (alias kopardı)"


def test_active_session_identity_stable_across_ai_start(api):
    before = api._active_session
    api.start_ai_session(freq=10, duty=25, duration_minutes=10, coil_ids=[6], mode="AI")
    assert api._active_session is before, "start_ai_session _active_session'ı rebind etti (alias kopardı)"


def test_active_session_shared_with_session_state_module(api):
    """State gerçekten `backend/server/src/pemf_backend/session/session_state.py`'ye taşındı + api_server aynı nesneye alias'lı."""
    from pemf_backend.session import session_state

    assert api._active_session is session_state._active_session
    assert api._session_lock is session_state._session_lock
    # coil_run_tracker'a enjekte edilen getter da session_state üzerinden okur
    with api._session_lock:
        api._active_session.update({"is_active": True, "db_session_id": 99})
    assert session_state.current_db_session_id() == 99
    # D1.66 (B-1.2): seans bitince (is_active False) kimlik koşuya VERİLMEZ (bitmiş seansa koşu bağlanmasın).
    with api._session_lock:
        api._active_session["is_active"] = False
    assert session_state.current_db_session_id() is None


def test_start_ai_session_takes_over_active_manual(api):
    # Aktif MANUEL seans (db_session_id'li) kur → AI başlayınca düzgün devralmalı (orphan önle)
    with api._session_lock:
        api._active_session.clear()
        api._active_session.update(
            {
                "is_active": True,
                "session_id": "react_x",
                "mode": "Manuel",
                "coil_ids": sorted(TUM_ESP),
                "db_session_id": None,
                "start_time": 1.0,
            }
        )
    api.start_ai_session(freq=10, duty=25, duration_minutes=15, coil_ids=[6], mode="AI")
    with api._session_lock:
        s = dict(api._active_session)
    # Yeni AI seansı manueli devraldı (mode AI, yeni session_id, yeni coil kapsamı)
    assert s["mode"] == "AI"
    assert s["session_id"].startswith("ai_")
    assert s["coil_ids"] == [6]
    assert s["is_active"] is True


@pytest.fixture(autouse=True)
def _aktif_seans_SIZMAZ():
    """D1.41 (B-10.243): bu dosyanın testleri seansı AKTİF bırakıyordu (tam süitte ölçüldü) — sonraki dosyanın
    ilk seans testi 409 alır, çalışan bir süre-watchdog'u başka testin seansını durdururdu. Test sonrası
    seans durumu temizlenir; `conftest._seans_ve_watchdog_nobeti` bunu doğrular."""
    yield
    from pemf_backend.api import api_server as _api

    with _api._session_lock:
        _api._active_session.clear()

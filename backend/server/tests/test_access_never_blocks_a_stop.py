# Author: mertaygn, cglrgrkn
"""2.4.5 · Y839 — erişim kilidi AÇIKKEN de her durdurma karta gider.

Kilidin en sert hâli kurulur (kapalı klinik, hiçbir izin yok) ve ölçüt KUYRUKTAKİ PAKETTİR: gerçek uçlar, gerçek `HardwareController`,
firmware aynasıyla çözülen paket. Başlatma aynı koşulda reddedilir ve pakete hiçbir sürüş girmez."""

import pytest
from fastapi.testclient import TestClient
from pemf_backend.device import estop_latch

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.access_lock import ALL, lock, person
from pemf_testkit.recorder_hardware import gercek_hc, paket_coz
from pemf_testkit.shared.KT1b_two_starts_per_coil_time_Y402 import _govde, _paketler, ortam  # noqa: F401

_BLOCKED = person({"seans": "none", "ai-pro-kedi": "none"}, permissions=(), clinic=False)
_NO_START = person(permissions=[p for p in ALL if p not in ("session.start", "aipro.start")])
_COILS = [1, 2]


def _duty(hc) -> list:
    return paket_coz(_paketler(hc)[-1])[0]


@pytest.fixture
def driving(ortam, monkeypatch):  # noqa: F811
    """1 ve 2 numaralı bobinler sürülüyor (seans yok), sonra kilit en sert hâliyle açılıyor."""
    o = ortam
    for coil in _COILS:
        assert o.hc.update_coil(coil, 100.0, 30.0, 0.0, 5, start=True)
    assert all(_duty(o.hc)[c - 1] > 0 for c in _COILS)
    o.asked = lock(monkeypatch, _BLOCKED)
    o.before = len(_paketler(o.hc))
    return o


_START = {"start": True, "freq": 100, "duty": 25, "phase": 0, "duration": 60}
_STOPS = {
    "acil durdur": ("/api/hardware/emergency_stop", {}, _COILS),
    "kapanış": ("/api/hardware/kapanis_durdur", {"onay": True}, _COILS),
    "seans durdur": ("/api/session/stop", {}, _COILS),
    "bobin durdur": ("/api/coil/1/control", {**_START, "start": False}, [1]),
    "bobin 0 Hz": ("/api/coil/1/control", {**_START, "freq": 0}, [1]),
    "toplu durdur": ("/api/coil/batch", {**_START, "start": False, "coil_ids": _COILS}, _COILS),
    "toplu 0 Hz": ("/api/coil/batch", {**_START, "freq": 0, "coil_ids": _COILS}, _COILS),
    "toplu, her bobin 0 Hz": (
        "/api/coil/batch",
        {
            **_START,
            "coil_ids": _COILS,
            "bobin_parametreleri": [{"coil_id": c, "frequency": 0, "duty": 25, "phase": 0} for c in _COILS],
        },
        _COILS,
    ),
    "komut stop_coil": ("/api/hardware/command", {"command": "stop_coil", "params": {"coil_id": 1}}, [1]),
    "komut stop_all": ("/api/hardware/command", {"command": "stop_all_coils", "params": {}}, _COILS),
    "komut start_coil 0 Hz": (
        "/api/hardware/command",
        {"command": "start_coil", "params": {"coil_id": 1, "freq": 0}},
        [1],
    ),
    "komut start_all 0 Hz": ("/api/hardware/command", {"command": "start_all_coils", "params": {"freq": 0}}, _COILS),
    "seans 0 Hz": ("/api/session/start", _govde(_COILS, frequency=0), _COILS),
    "PWM sıfırla": ("/api/hardware/reset_pwm", {}, _COILS),
    "AI Pro durdur": ("/api/ai/pro/stop", {}, _COILS),
}


@pytest.mark.parametrize("name", _STOPS)
def test_every_stop_reaches_the_board_while_locked(driving, name):
    path, body, coils = _STOPS[name]
    o = driving
    o.c = TestClient(o.api.app, client=("127.0.0.1", 5000), raise_server_exceptions=False)
    r = o.c.post(path, json=body)
    assert ap.bekle(lambda: len(_paketler(o.hc)) > o.before), (
        f"{name}: karta paket gitmedi ({r.status_code} {r.text[:200]})"
    )
    assert ap.bekle(lambda: all(_duty(o.hc)[c - 1] == 0 for c in coils)), f"{name}: {_duty(o.hc)}"
    assert o.asked == [], f"{name}: durdurma erişim kapısına soruldu"
    assert r.status_code not in (401, 402, 403) and "X-PEMF-Neden" not in r.headers


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/api/coil/1/control", _START),
        ("/api/coil/batch", {**_START, "coil_ids": _COILS}),
        ("/api/hardware/command", {"command": "start_coil", "params": {"coil_id": 1, "freq": 100, "duty": 25}}),
        ("/api/hardware/command", {"command": "START_ALL_COILS", "params": {"freq": 100, "duty": 25}}),
        ("/api/session/start", _govde(_COILS)),
    ],
)
def test_start_is_refused_and_nothing_is_driven(ortam, monkeypatch, path, body):  # noqa: F811
    o = ortam
    before = len(_paketler(o.hc))
    lock(monkeypatch, _NO_START)
    r = o.c.post(path, json=body)
    assert (r.status_code, r.headers["X-PEMF-Neden"]) == (403, "forbidden")
    assert _paketler(o.hc)[before:] == [] and not o.api._active_session.get("is_active")
    lock(monkeypatch, person())
    assert o.c.post(path, json=body).status_code == 200 and any(d > 0 for d in _duty(o.hc))


def test_someone_not_signed_in_can_still_run_a_session(ortam, monkeypatch):  # noqa: F811
    """Seans paketi herkese açıktır (Y822)."""
    from pemf_testkit.access_lock import NOBODY

    lock(monkeypatch, NOBODY)
    assert ortam.c.post("/api/session/start", json=_govde(_COILS)).status_code == 200


def test_emergency_latch_speaks_before_the_lock(ortam, monkeypatch):  # noqa: F811
    asked = lock(monkeypatch, _NO_START)
    estop_latch.mandalla("test")
    try:
        for path, body in (
            ("/api/coil/1/control", _START),
            ("/api/coil/batch", {**_START, "coil_ids": _COILS}),
            ("/api/hardware/command", {"command": "start_coil", "params": {"coil_id": 1, "freq": 100}}),
            ("/api/session/start", _govde(_COILS)),
        ):
            assert ortam.c.post(path, json=body).status_code == 409, path
        assert asked == []
    finally:
        estop_latch.sifirla("test")


@pytest.mark.parametrize("path", ["/api/coil/batch", "/api/session/start"])
def test_parked_coil_is_stopped_even_when_the_rest_is_refused(driving, monkeypatch, path):
    """Karma istek: 1 numara 0 Hz (durdurma), 2 numara yeni başlatma. Ret gelse de 1 numaraya STOP gider, 2 numaraya dokunulmaz."""
    lock(monkeypatch, _NO_START)
    rows = [
        {"coil_id": 1, "frequency": 0, "duty": 25, "phase": 0},
        {"coil_id": 2, "frequency": 120, "duty": 40, "phase": 0},
    ]
    body = {**_START, "coil_ids": _COILS} if path.endswith("batch") else _govde(_COILS)
    assert driving.c.post(path, json={**body, "bobin_parametreleri": rows}).status_code == 403
    duty = _duty(driving.hc)
    assert duty[0] == 0 and duty[1] == pytest.approx(0.30)


def test_parked_eighth_coil_is_left_alone_when_that_board_is_off(driving, monkeypatch):
    """8 numaralı bobinin kartı kapalıyken ona STOP denemek yanlış «durdurma teyit edilemedi» uyarısı üretir."""
    lock(monkeypatch, _NO_START)
    stopped = []
    monkeypatch.setattr(driving.api, "_stop_session_coils", lambda coils, *a, **k: stopped.append(list(coils)) or [])
    rows = [{"coil_id": c, "frequency": 0, "duty": 25, "phase": 0} for c in (1, 8)]
    for enabled, expected in ((False, [1]), (True, [1, 8])):
        monkeypatch.setattr(driving.api.live_state, "esp_etkin", lambda enabled=enabled: enabled)
        body = {**_START, "coil_ids": [1, 2, 8], "bobin_parametreleri": rows}
        assert driving.c.post("/api/coil/batch", json=body).status_code == 403
        assert stopped.pop() == expected
    monkeypatch.setattr(driving.api.live_state, "esp_etkin", lambda: False)
    body = {**_START, "coil_ids": [2, 8], "bobin_parametreleri": rows[1:]}
    assert driving.c.post("/api/coil/batch", json=body).status_code == 403 and stopped == []


def test_running_session_is_not_asked_again(ortam, monkeypatch):  # noqa: F811
    """Hak seansın ortasında biterse seans sürer: bobin ayarı yeni iş değildir. Yeni seans ise sorulur."""
    o = ortam
    lock(monkeypatch, person())
    assert o.c.post("/api/session/start", json=_govde(_COILS)).status_code == 200
    asked = lock(monkeypatch, _BLOCKED)
    r = o.c.post("/api/coil/1/control", json={**_START, "duty": 40})
    assert r.status_code == 200 and _duty(o.hc)[0] == pytest.approx(0.40) and asked == []
    asked = lock(monkeypatch, _NO_START)
    assert o.c.post("/api/session/start", json=_govde(_COILS)).status_code == 403 and len(asked) == 1


# ── AI Pro ──
@pytest.fixture
def ai_pro(monkeypatch, tmp_path):
    with gercek_hc() as hc:
        o = ap.kur(monkeypatch, tmp_path)
        o.hc = hc
        monkeypatch.setattr(o.api.state, "hardware", hc)
        monkeypatch.setattr(o.air, "_kedi_aipro_surus_kapisi", lambda *a, **k: None)
        monkeypatch.setattr(o.air.cabin_camera, "secili_kamera", lambda: 0)
        try:
            yield o
        finally:
            o.c.post("/api/ai/pro/stop")
            o.geri()


def test_running_ai_pro_session_keeps_driving_and_stops_while_locked(ai_pro, monkeypatch):
    """Süren AI Pro döngüsü ve kareleri kapısızdır; kilit seansın ortasında açılsa da sürer, Durdur karta gider."""
    o = ai_pro
    lock(monkeypatch, person())
    _, started = ap.onayli_baslat(o)
    assert started.status_code == 200, started.text
    asked = lock(monkeypatch, _BLOCKED)
    before = ap.paket_sayisi(o)
    assert ap.kare(o).status_code == 200 and ap.surus_paketleri(o, before)
    assert o.c.post("/api/ai/pro/stop").status_code == 200
    assert ap.bekle(lambda: not ap.calisan(o)) and all(d == 0 for d in _duty(o.hc)) and asked == []


def test_refused_ai_pro_start_keeps_the_approval(ai_pro, monkeypatch):
    """Ret onayı TÜKETMEZ: hak açılınca aynı onayla başlar."""
    o = ai_pro
    lock(monkeypatch, person({"ai-pro-kedi": "expired"}))
    proposal, r = ap.onayli_baslat(o)
    assert r.status_code == 402 and r.json()["detail"]["module"] == "ai-pro-kedi"
    assert ap.surus_paketleri(o, 0) == [] and not o.air._ai_loop_active
    lock(monkeypatch, person())
    assert o.c.post("/api/ai/pro/start", json={"proposal_id": proposal}).status_code == 200


def test_latch_speaks_before_the_lock_in_ai_pro(ai_pro, monkeypatch):
    asked = lock(monkeypatch, _BLOCKED)
    estop_latch.mandalla("test")
    assert ap.onayli_baslat(ai_pro)[1].status_code == 409 and asked == []


def test_starting_a_session_writes_its_patient_row_without_the_patient_permission(ortam, monkeypatch):  # noqa: F811
    """Seansın hastası geçmişte bir satır açar; bu, hasta kaydı yazma izni istemez (izin yalnız Hastalar ekranınındır)."""
    lock(monkeypatch, person(permissions=["session.start"]))
    r = ortam.c.post("/api/patients", json={"name": "Pamuk"})
    assert (r.status_code, r.headers["X-PEMF-Neden"]) == (403, "forbidden")
    assert ortam.c.post("/api/session/start", json=_govde(_COILS)).status_code == 200
    with ortam.db._get_connection() as conn:
        assert [tuple(row) for row in conn.execute("SELECT name FROM patients")] == [("Pamuk",)]
    assert ortam.db.get_session_history()[0]["patient_name"] == "Pamuk"

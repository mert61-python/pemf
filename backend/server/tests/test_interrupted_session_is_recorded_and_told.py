# -*- coding: utf-8 -*-
"""BG79 (2.4.3 gerçek kullanıcı denemesi, T08) · Y777 (2): program seans ortasında ölünce kayıtta süre "0 sn" kalıyor, durum "Elektrik
Kesintisi" yazıyor (elektrik kesilmese de), açılışta hiçbir yerde söylenmiyordu. Süre yalnız kabin sensörünün dakikalık örneğinden
okunuyordu: sensör yoksa 0, varsa son dakikaya kadar eksik.

SÖZLEŞME: seans sürerken son görülme anı 5-10 sn'de bir kayda düşer (`session/last_seen.py`); açılış kurtarması süreyi ondan okur; AI Pro'da
süre bobinlerin SÜRDÜĞÜ süredir (Y776). `/api/session/interrupted` son yarım kalan seansı bir kez söyler. Tabloya sütun EKLENMEZ: 2.4.3
aynı veritabanını okur. Bobin SÜRÜLMEZ, seans kendiliğinden yeniden BAŞLAMAZ."""

from __future__ import annotations

import time
import types

import pytest


@pytest.fixture
def db(tmp_path):
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    return TreatmentHistoryDB(tmp_path)


def _open_session(db, started_ago_s: float, mode="Manuel", patient="Boncuk", profile=None) -> tuple[int, float]:
    from datetime import datetime

    started = float(int(time.time() - started_ago_s))
    sid = db.start_session(treatment_mode=mode, target_condition=None, patient_name=patient, profil=profile)
    at = datetime.fromtimestamp(started)
    with db._get_connection() as c:
        c.execute(
            "UPDATE treatment_sessions SET session_date=?, start_time=?, started_epoch=? WHERE id=?",
            (at.strftime("%Y-%m-%d"), at.strftime("%H:%M:%S"), started, sid),
        )
        c.execute(
            "INSERT INTO session_coil_runs (session_id, coil_id, started_epoch, frequency_hz, duty_percent, created_at) "
            "VALUES (?, 1, ?, 100, 40, ?)",
            (sid, started, started),
        )
        c.commit()
    return sid, started


def _row(db, sid) -> dict:
    with db._get_connection() as c:
        r = c.execute("SELECT * FROM treatment_sessions WHERE id=?", (sid,)).fetchone()
        run = c.execute("SELECT duration_seconds FROM session_coil_runs WHERE session_id=?", (sid,)).fetchone()
    return {**dict(r), "run_s": run[0]}


def _param(db, sid, name):
    return ((db.get_session_details(sid) or {}).get("parameters", {}).get(name) or {}).get("value")


def _tick(db, sid, now, session_id="s1", **extra):
    from pemf_backend.session import last_seen

    return last_seen.tick({"is_active": True, "session_id": session_id, "db_session_id": sid, **extra}, lambda: db, now)


@pytest.fixture(autouse=True)
def _fresh_clock():
    from pemf_backend.session import last_seen

    last_seen.reset()
    yield
    last_seen.reset()


# ── Süre ────────────────────────────────────────────────────────────────────────────────────


def test_recovery_reads_the_duration_from_the_last_seen_mark_without_any_sensor(db):
    sid, started = _open_session(db, 600)
    db.set_session_parameter(sid, "son_gorulme_epoch", f"{started + 130:.1f}", "epoch")
    assert db.recover_stale_active_sessions(max_age_hours=0) == 1
    r = _row(db, sid)
    assert (r["session_status"], r["duration_minutes"], r["run_s"]) == ("ABORTED_DUE_TO_POWER", 2, pytest.approx(130))
    assert r["end_time"] == time.strftime("%H:%M:%S", time.localtime(started + 130)), "bitiş son görülme anı olmalı"


@pytest.mark.parametrize("value", ["999999999999", "bozuk", ""])
def test_unusable_last_seen_mark_is_ignored(db, value):
    """Gelecekteki / bozuk değer süreyi uydurmaz: kanıt yoksa bugünkü gibi 0."""
    sid, _ = _open_session(db, 600)
    db.set_session_parameter(sid, "son_gorulme_epoch", value, "epoch")
    assert db.recover_stale_active_sessions(max_age_hours=0) == 1
    assert _row(db, sid)["duration_minutes"] == 0


def test_ai_pro_recovery_records_the_driven_time_not_the_wall_clock(db):
    sid, started = _open_session(db, 900, mode="AI Pro · Petri Kuyu")
    db.set_session_parameter(sid, "son_gorulme_epoch", f"{started + 400:.1f}", "epoch")
    db.set_session_parameter(sid, "son_gorulme_surus_sn", "95.5", "sn")
    db.recover_stale_active_sessions(max_age_hours=0)
    assert _row(db, sid)["duration_minutes"] == 1
    assert _param(db, sid, "surus_suresi_sn") == "95.5", "Geçmiş ve PDF süreyi bu alandan okur"


def test_ai_pro_mark_that_is_not_a_number_falls_back_to_the_clock(db):
    sid, started = _open_session(db, 900, mode="AI Pro · Petri Kuyu")
    db.set_session_parameter(sid, "son_gorulme_epoch", f"{started + 125:.1f}", "epoch")
    db.set_session_parameter(sid, "son_gorulme_surus_sn", "bozuk", "sn")
    db.recover_stale_active_sessions(max_age_hours=0)
    assert (_row(db, sid)["duration_minutes"], _param(db, sid, "surus_suresi_sn")) == (2, None)


# ── Damganın yazılması ──────────────────────────────────────────────────────────────────────


def test_mark_is_written_at_once_and_then_every_5_to_10_seconds(db):
    from pemf_backend.session import last_seen

    sid, _ = _open_session(db, 5)
    written = [t for t in range(0, 61, 2) if _tick(db, sid, 1000.0 + t)]
    gaps = {b - a for a, b in zip(written, written[1:])}
    assert written[0] == 0 and gaps and max(gaps) <= 10 and min(gaps) >= 5, written
    assert abs(float(_param(db, sid, last_seen.PARAMETER)) - time.time()) < 5
    assert _param(db, sid, last_seen.DRIVEN_PARAMETER) is None, "elle seansta sürüş süresi ayrı tutulmaz"


def test_new_session_is_marked_at_once_even_right_after_the_previous_one(db):
    a, _ = _open_session(db, 5)
    b, _ = _open_session(db, 1)
    assert _tick(db, a, 1000.0) and not _tick(db, a, 1002.0)
    assert _tick(db, b, 1002.0, session_id="s2")


def test_failed_write_is_retried_on_the_next_turn(db, monkeypatch):
    sid, _ = _open_session(db, 5)
    monkeypatch.setattr(db, "set_session_parameter", lambda *a, **k: False)
    assert not _tick(db, sid, 1000.0)
    monkeypatch.undo()
    assert _tick(db, sid, 1002.0), "yazılamayan damga bir sonraki turda yeniden denenmeli"


@pytest.mark.parametrize("session", [{}, {"is_active": False, "db_session_id": 3}, {"is_active": True}])
def test_nothing_is_written_without_a_running_recorded_session(session):
    from pemf_backend.session import last_seen

    assert last_seen.tick(session, lambda: pytest.fail("veritabanı istenmemeli"), 1000.0) is False


def test_closed_database_does_not_raise(db):
    from pemf_backend.session import last_seen

    assert last_seen.tick({"is_active": True, "session_id": "s", "db_session_id": 1}, lambda: None, 1.0) is False


def test_ai_pro_mark_also_carries_the_driven_seconds(db, monkeypatch):
    from pemf_backend.ai import ai_pro_drive_accounting as acc

    sid, _ = _open_session(db, 60, mode="AI Pro · Petri Kuyu")
    monkeypatch.setattr(acc, "surulen_s", lambda s: 37.25 if s == sid else None)
    assert _tick(db, sid, 1000.0, tur="ai_pro")
    assert _param(db, sid, "son_gorulme_surus_sn") == "37.2"


def test_background_loop_writes_the_mark_with_no_cabin_sensor(monkeypatch, db):
    """Asıl kusur: sensör yokken hiçbir iz düşmüyordu → gerçek `_sensor_persistence_loop` turu, çalışan bobin telemetrisi olmadan."""
    from pemf_backend.api import api_server as api

    from pemf_testkit.loop_one_turn import bir_tur_kos

    sid, _ = _open_session(db, 60)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(api, "_active_session", {"is_active": True, "session_id": "s", "db_session_id": sid})
    assert bir_tur_kos(api._sensor_persistence_loop) == (1, [])
    assert _param(db, sid, "son_gorulme_epoch")


def test_mark_failure_does_not_stop_the_sensor_loop(monkeypatch):
    from pemf_backend.api import api_server as api
    from pemf_backend.session import last_seen

    from pemf_testkit.loop_one_turn import bir_tur_kos

    seen = []
    monkeypatch.setattr(last_seen, "tick", lambda *a, **k: (_ for _ in ()).throw(OSError("disk")))
    monkeypatch.setattr(api, "_dongu_hatasini_bildir", seen.append)
    monkeypatch.setattr(api, "_active_session", {"is_active": True, "session_id": "s", "db_session_id": 1})
    assert bir_tur_kos(api._sensor_persistence_loop) == (1, [])
    assert seen == ["seans son görülme anı yazılamadı"]


# ── 2.4.3'e dönüş ───────────────────────────────────────────────────────────────────────────


def test_no_table_or_column_is_added_so_the_older_version_can_read_the_file(db):
    """2.4.3 → 2.4.4 → 2.4.3: damga yalnız var olan `session_parameters` satırıdır; şema ve seans satırının sütunları aynı."""

    def schema():
        with db._get_connection() as c:
            return [tuple(r) for r in c.execute("SELECT type, name, sql FROM sqlite_master ORDER BY name").fetchall()]

    before = schema()
    sid, started = _open_session(db, 300)
    _tick(db, sid, 1000.0)
    db.recover_stale_active_sessions(max_age_hours=0)
    db.interrupted_session()
    db.mark_interruption_seen(sid)
    assert schema() == before
    names = set(db.get_session_details(sid)["parameters"])
    assert names == {"son_gorulme_epoch", "yarida_kaldi_goruldu"}


# ── Açılışta söyleme ────────────────────────────────────────────────────────────────────────


def _interrupted(db, seconds=41.0, ago=600, **k):
    sid, started = _open_session(db, ago, **k)
    db.set_session_parameter(sid, "son_gorulme_epoch", f"{started + seconds:.1f}", "epoch")
    db.set_session_parameter(sid, "planlanan_sure_dk", "5", "dk")
    db.recover_stale_active_sessions(max_age_hours=0)
    return sid


def test_interrupted_session_is_told_once_with_name_and_seconds(db):
    sid = _interrupted(db)
    told = db.interrupted_session()
    assert {k: told[k] for k in ("id", "patient_name", "driven_seconds", "planned_minutes", "mode")} == {
        "id": sid,
        "patient_name": "Boncuk",
        "driven_seconds": 41,
        "planned_minutes": 5,
        "mode": "Manuel",
    }
    assert db.mark_interruption_seen(sid) is True
    assert db.interrupted_session() is None, "görüldü denilen seans yeniden söylenmez"


def test_ai_pro_interruption_tells_the_driven_seconds(db):
    sid, started = _open_session(db, 900, mode="AI Pro · Petri Kuyu")
    db.set_session_parameter(sid, "son_gorulme_epoch", f"{started + 400:.1f}", "epoch")
    db.set_session_parameter(sid, "son_gorulme_surus_sn", "95.5", "sn")
    db.recover_stale_active_sessions(max_age_hours=0)
    told = db.interrupted_session()
    assert (told["driven_seconds"], told["planned_minutes"]) == (95, None)


def test_only_the_latest_session_is_told(db):
    """Yarım kalandan SONRA yeni bir seans yapıldıysa satır artık yanıltır."""
    _interrupted(db)
    later, _ = _open_session(db, 10)
    db.end_session(later, duration_minutes=1)
    assert db.interrupted_session() is None


def test_old_interruption_and_records_from_before_2_4_4_are_not_told(db):
    sid = _interrupted(db)
    with db._get_connection() as c:
        c.execute("UPDATE treatment_sessions SET started_epoch = started_epoch - 8*86400 WHERE id=?", (sid,))
        c.commit()
    assert db.interrupted_session() is None, "bir haftadan eski"
    _open_session(db, 600)
    db.recover_stale_active_sessions(max_age_hours=0)
    assert db.interrupted_session() is None, "son görülme damgası olmayan eski kaydın süresi bilinmez"


def test_each_profile_is_told_only_its_own_session(db):
    _interrupted(db, profile="researcher")
    assert db.interrupted_session("veterinarian") is None
    assert db.interrupted_session("researcher")["patient_name"] == "Boncuk"


def test_normally_closed_session_cannot_be_marked(db):
    sid, _ = _open_session(db, 60)
    db.end_session(sid, duration_minutes=1)
    assert db.mark_interruption_seen(sid) is False and db.mark_interruption_seen(987654) is False


@pytest.fixture
def client(db, monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as api

    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    return types.SimpleNamespace(c=TestClient(api.app, client=("127.0.0.1", 5555)), api=api, monkeypatch=monkeypatch)


def test_endpoint_tells_and_then_forgets(client, db):
    assert client.c.get("/api/session/interrupted").json() == {"session": None}
    sid = _interrupted(db, profile="veterinarian")
    h = {"X-PEMF-Profil": "veterinarian"}
    assert client.c.get("/api/session/interrupted", headers=h).json()["session"]["driven_seconds"] == 41
    assert client.c.get("/api/session/interrupted", headers={"X-PEMF-Profil": "pet_owner"}).json() == {"session": None}
    assert client.c.post(f"/api/session/interrupted/{sid}/seen", json={}).json() == {"status": "ok"}
    assert client.c.get("/api/session/interrupted", headers=h).json() == {"session": None}
    assert client.c.post("/api/session/interrupted/987654/seen", json={}).status_code == 404


def test_endpoint_is_quiet_while_a_session_runs_or_the_database_is_closed(client, db):
    _interrupted(db)
    client.monkeypatch.setattr(client.api, "_active_session", {"is_active": True})
    assert client.c.get("/api/session/interrupted").json() == {"session": None}
    client.monkeypatch.setattr(client.api, "_active_session", {"is_active": False})
    client.monkeypatch.setattr(client.api, "_get_treatment_db", lambda: None)
    assert client.c.get("/api/session/interrupted").json() == {"session": None}
    assert client.c.post("/api/session/interrupted/1/seen", json={}).status_code == 503


def test_status_says_cut_short_instead_of_power_outage():
    from pemf_backend.common import translate as ceviri

    assert ceviri.t("seans.durum.aborted_due_to_power", dil="tr") == "Yarıda Kesildi"
    assert ceviri.t("seans.durum.aborted_due_to_power", dil="en") == "Cut Short"


@pytest.mark.parametrize("sample_after_s, expected", [(None, 18), (21.5, 20)])
def test_record_and_interrupted_line_give_the_same_seconds(db, sample_after_s, expected):
    """GK6 YENİ-C9: Seans ekranında iki satır aynı seansı anlatır; süreleri aynı damgalardan gelir. Saniyeye yuvarlanmış saatlerin farkı
    (10:00:00.9 → 10:00:19.5) 19 diyordu; damgadan sonra gelen sensör örneği kaydı uzatıyor, satırı uzatmıyordu."""
    from pemf_backend.api.history_router import get_session_full_details

    sid, whole = _open_session(db, 60)
    started = whole + 0.9
    db.set_session_meta(sid, started_epoch=started)
    db.set_session_parameter(sid, "son_gorulme_epoch", f"{started + 18.6:.1f}", "epoch")
    if sample_after_s is not None:
        with db._get_connection() as c:
            c.execute(
                "INSERT INTO sensor_samples (session_id, coil_id, sample_ts, created_at) VALUES (?, 1, ?, 0)",
                (sid, whole + sample_after_s),
            )
            c.commit()
    db.recover_stale_active_sessions(max_age_hours=0)
    record = get_session_full_details(sid, db=db)["session"]
    assert (int(record["damga_sn"]), db.interrupted_session()["driven_seconds"]) == (expected, expected)

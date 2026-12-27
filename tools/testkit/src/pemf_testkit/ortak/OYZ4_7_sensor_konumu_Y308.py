# -*- coding: utf-8 -*-
"""`test_OYZ4_7_sensor_konumu_Y308` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest


@pytest.fixture
def kok(tmp_path, monkeypatch):
    import pemf_backend.security.secrets_manager as sm
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    sm._cache = None
    monkeypatch.delenv("PEMF_ENCRYPT_AT_REST", raising=False)
    monkeypatch.setattr(TreatmentHistoryDB, "_import_sqlcipher", lambda self: None)
    yield tmp_path / "veri"
    sm._cache = None


@pytest.fixture
def db(kok):
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    d = TreatmentHistoryDB(kok)
    yield d
    d.close_connections()


def _seans(db, bas=1000.0, bit=1600.0) -> int:
    with db._get_connection() as c:
        cur = c.execute(
            "INSERT INTO treatment_sessions (session_date, start_time, session_status, treatment_mode, started_epoch, ended_epoch) "
            "VALUES ('2026-11-19', '18:07:00', 'stopped', 'AI Pro · Petri Kuyu', ?, ?)",
            (bas, bit),
        )
        c.commit()
        return int(cur.lastrowid)

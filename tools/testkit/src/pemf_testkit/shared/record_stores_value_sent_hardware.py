# -*- coding: utf-8 -*-
"""`test_record_stores_value_sent_hardware` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import pytest

from pemf_testkit.topology import TUM_STM

_B1, _B2 = sorted(TUM_STM)[:2]


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as api
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.session import coil_run_tracker

    from pemf_testkit.recorder_hardware import gercek_hc

    db = TreatmentHistoryDB(tmp_path)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(coil_run_tracker, "_treatment_db_getter", lambda: db)
    monkeypatch.setattr(api, "_mqtt_publish", lambda topic, payload: False)
    import pemf_backend.database.treatment_history_db as thdb

    monkeypatch.setattr(thdb, "get_treatment_db", lambda *_a, **_k: db)  # parametre_guncelle aynı DB'ye yazsın
    with api._session_lock:
        eski = dict(api._active_session)
    with gercek_hc() as hc:
        monkeypatch.setattr(api.state, "hardware", hc)
        monkeypatch.setattr(api.state, "core", hc.core)
        c = TestClient(api.app)
        try:
            yield api, hc, db, c
        finally:
            c.post("/api/session/stop")
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update(eski)


def _seans(c, frekans, duty):
    r = c.post(
        "/api/session/start",
        json={
            "mode": "Manuel",
            "frequency": frekans,
            "duty": duty,
            "phase": 0,
            "duration_minutes": 5,
            "coil_ids": [_B1],
            "patient_name": "Pamuk",
        },
    )
    assert r.status_code == 200, f"seans baslamadi: {r.status_code} {r.text[:200]}"

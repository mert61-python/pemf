# -*- coding: utf-8 -*-
"""`test_KT1_seans_bobin_basina_parametre_TEK_paket_Y395` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest

from pemf_testkit.topoloji import TUM_STM

_BOBINLER = sorted(TUM_STM)


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    import pemf_backend.database.treatment_history_db as thdb
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as api
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.session import coil_run_tracker

    from pemf_testkit.kayitci_donanim import gercek_hc

    db = TreatmentHistoryDB(tmp_path)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(coil_run_tracker, "_treatment_db_getter", lambda: db)
    monkeypatch.setattr(thdb, "get_treatment_db", lambda *_a, **_k: db)
    yayinlar: list = []
    monkeypatch.setattr(api, "_mqtt_publish", lambda topic, payload: yayinlar.append((topic, dict(payload))) or True)
    monkeypatch.setattr(api, "_broker_reachable", lambda timeout=0.3: False)
    with api._session_lock:
        eski = dict(api._active_session)
        api._active_session.clear()
    with gercek_hc() as hc:
        monkeypatch.setattr(api.state, "hardware", hc)
        monkeypatch.setattr(api.state, "core", hc.core)
        c = TestClient(api.app, raise_server_exceptions=False)
        try:
            yield api, hc, db, c, yayinlar
        finally:
            c.post("/api/session/stop")
            hc.stop_all_coils()
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update(eski)


def _govde(bobinler, bobin_parametreleri=None, **ek):
    g = {
        "mode": "Manuel", "frequency": 100, "duty": 25, "phase": 0, "duration_minutes": 5,
        "coil_ids": bobinler, "patient_name": "Pamuk",
    }  # fmt: skip
    if bobin_parametreleri is not None:
        g["bobin_parametreleri"] = bobin_parametreleri
    g.update(ek)
    return g

# -*- coding: utf-8 -*-
"""`test_KT1b_iki_baslat_bobin_basina_sure_Y402` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import time
import types

import pytest

from pemf_testkit.topoloji import TUM_STM

_BOBINLER = sorted(TUM_STM)
_FREKANS = [76.0, 100.0, 107.0, 147.0, 63.0, 88.0, 121.0]
_DUTY = [20.0, 25.0, 30.0, 35.0, 40.0, 45.0, 50.0]  # ≤ %50 (çift yönlü tavan, Y221 · Y20)
_FAZ = [0.0, 45.0, 90.0, 135.0, 180.0, 225.0, 300.0]


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    import pemf_backend.database.treatment_history_db as thdb
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as api
    from pemf_backend.api import history_router
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.device import hardware_controller as hcm
    from pemf_backend.session import coil_run_tracker

    from pemf_testkit.kayitci_donanim import gercek_hc

    db = TreatmentHistoryDB(tmp_path)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(coil_run_tracker, "_treatment_db_getter", lambda: db)
    monkeypatch.setattr(thdb, "get_treatment_db", lambda *_a, **_k: db)
    api.app.dependency_overrides[history_router.get_db] = lambda: db
    yayinlar: list = []
    monkeypatch.setattr(api, "_mqtt_publish", lambda topic, payload: yayinlar.append((topic, dict(payload))) or True)
    monkeypatch.setattr(api, "_broker_reachable", lambda timeout=0.3: False)
    # Sahte saat YALNIZ HardwareController modülünde (bobin son tarihleri + keep-alive turu).
    saat = [10_000.0]
    monkeypatch.setattr(hcm, "time", types.SimpleNamespace(monotonic=lambda: saat[0], sleep=time.sleep, time=time.time))
    with api._session_lock:
        eski = dict(api._active_session)
        api._active_session.clear()
    with gercek_hc() as hc:
        monkeypatch.setattr(api.state, "hardware", hc)
        monkeypatch.setattr(api.state, "core", hc.core)
        c = TestClient(api.app, raise_server_exceptions=False)
        try:
            yield types.SimpleNamespace(api=api, hc=hc, db=db, c=c, yayinlar=yayinlar, saat=saat)
        finally:
            c.post("/api/session/stop")
            hc.stop_all_coils()
            api.app.dependency_overrides.pop(history_router.get_db, None)
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update(eski)


def _govde(bobinler, satirlar=None, **ek):
    g = {
        "mode": "Manuel", "frequency": 100, "duty": 25, "phase": 0, "duration_minutes": 20,
        "coil_ids": bobinler, "patient_name": "Pamuk",
    }  # fmt: skip
    if satirlar is not None:
        g["bobin_parametreleri"] = satirlar
    g.update(ek)
    return g


def _satirlar(sureler: dict) -> list:
    """bobin → süre (dk): her bobin KENDİ f / duty / faz / süresiyle."""
    return [
        {
            "coil_id": b,
            "frequency": _FREKANS[b - 1],
            "duty": _DUTY[b - 1],
            "phase": _FAZ[b - 1],
            "duration_minutes": dk,
        }  # fmt: skip
        for b, dk in sureler.items()
    ]


def _paketler(hc) -> list:
    return hc.core._hw_send_queue.paketler


def _parametreler(db, sid: int) -> dict:
    return (db.get_session_details(sid) or {}).get("parameters") or {}


def _seans_kimligi(o, bekle_s: float = 3.0):
    t_son = time.monotonic() + bekle_s
    while time.monotonic() < t_son:
        sid = o.api._active_session.get("db_session_id")
        if sid:
            return sid
        time.sleep(0.02)
    raise AssertionError("seans DB satırı açılmadı")

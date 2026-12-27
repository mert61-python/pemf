# -*- coding: utf-8 -*-
"""`test_stm_red_ve_watchdog_seansi_DURDURUR` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import copy
import threading
import time

import pytest


class _KaydediciDonanim:
    def __init__(self):
        self.stop_all = 0

    def on_disconnect(self):
        return True

    def stop_all_coils(self):
        self.stop_all += 1
        return True


@pytest.fixture
def ortam(tmp_path, monkeypatch):
    import pemf_backend.event_bus as eb
    from pemf_backend.api import api_server as api
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.device import live_state as ls

    db = TreatmentHistoryDB(tmp_path)
    hw = _KaydediciDonanim()
    bildirimler: list = []
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(api.state, "hardware", hw)
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda *a, **k: None)
    monkeypatch.setattr(api, "_push_notification", lambda m, t="info": bildirimler.append((m, t)))
    yeni_bus = eb.EventBus()
    monkeypatch.setattr(eb, "_event_bus_instance", yeni_bus)
    monkeypatch.setattr(api, "_event_bus_registered", False)
    ls.stm_komut_kabulu_bildir()  # süreç-geneli red sayacı önceki testten sızmasın
    with api._session_lock:
        eski_seans = dict(api._active_session)
    with ls._live_state_lock:
        eski_canli = copy.deepcopy(ls._live_state)
    try:
        api._register_event_bus_handlers()
        yield api, db, hw, bildirimler
    finally:
        ls.stm_komut_kabulu_bildir()
        with api._session_lock:
            api._active_session.clear()
            api._active_session.update(eski_seans)
        with ls._live_state_lock:
            ls._live_state.clear()
            ls._live_state.update(eski_canli)
        yeni_bus.shutdown()


def _aktif_seans_kur(api, db, coil_ids):
    sid = db.start_session(treatment_mode="Manuel", target_condition="test", patient_name="Pamuk")
    with api._session_lock:
        api._active_session.clear()
        api._active_session.update(
            {
                "is_active": True,
                "session_id": "d131-stm-red",
                "coil_ids": list(coil_ids),
                "db_session_id": sid,
                "started_epoch": time.time() - 60,
                "start_mono": time.monotonic() - 60,
            }
        )
    return sid


def _estop_bekle(sure: float = 15.0) -> list[str]:
    """`estop-…` iş parçacıkları bitene kadar bekle; görülen adları döndür."""
    bitis = time.monotonic() + sure
    gorulen: list[str] = []
    while time.monotonic() < bitis:
        canli = [t for t in threading.enumerate() if t.name.startswith("estop-stm")]
        gorulen.extend(t.name for t in canli if t.name not in gorulen)
        if not canli:
            return gorulen
        for t in canli:
            t.join(timeout=0.2)
    raise AssertionError(f"E-stop iş parçacığı {sure} sn'de bitmedi: {gorulen}")

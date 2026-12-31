# -*- coding: utf-8 -*-
"""`test_KP_api_server_ai_session_others` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import copy
import sqlite3
import threading
from types import SimpleNamespace

import pytest

from pemf_testkit.time_limit import DUZENEK_SN
from pemf_testkit.topology import STM_BOBIN


@pytest.fixture
def ortam(monkeypatch):
    from pemf_backend.api import api_server as a
    from pemf_backend.device import live_state as ls
    from pemf_backend.field import efield_live

    yayin: list = []
    ef: list = []
    monkeypatch.setattr(a, "_ws_broadcast_sync", lambda m: yayin.append(m))
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m: yayin.append(m))
    monkeypatch.setattr(a, "_push_notification", lambda m, s="info", mesajlar=None: None)
    monkeypatch.setattr(a, "_mqtt_publish", lambda t, p: False)
    monkeypatch.setattr(a, "get_patient_database", lambda *x, **k: None)
    monkeypatch.setattr(efield_live, "seans_basladi", lambda tur="", model=None: ef.append((tur, model)))
    monkeypatch.setattr(a.state, "hardware", None)
    seans_kilidi = a._session_lock
    with a._live_state_lock:
        canli_once = {k: copy.deepcopy(v) for k, v in a._live_state.items()}
    with seans_kilidi:
        seans_once = dict(a._active_session)
    with a._sensor_sample_buffer_lock:
        tampon_once = list(a._sensor_sample_buffer)
    with a._minute_acc_lock:
        dakika_once = copy.deepcopy(a._minute_acc)
    try:
        yield SimpleNamespace(a=a, yayin=yayin, ef=ef)
    finally:
        for t in [t for t in threading.enumerate() if t.name == "kvkk-vacuum"]:
            t.join(DUZENEK_SN)
        with seans_kilidi:
            a._active_session.clear()
            a._active_session.update(seans_once)
        with a._live_state_lock:
            for k, v in canli_once.items():
                a._live_state[k] = v
        with a._sensor_sample_buffer_lock:
            a._sensor_sample_buffer[:] = tampon_once
        with a._minute_acc_lock:
            a._minute_acc.clear()
            a._minute_acc.update(dakika_once)


class _Db:
    """Tedavi DB'si yerine: `bozuk` yöntemler `sqlite3.OperationalError` verir; `kanca` `start_session` SIRASINDA koşar."""

    def __init__(self, *bozuk, sid=501, kanca=None):
        self.bozuk, self.sid, self.kanca = set(bozuk), sid, kanca
        self.cagri: list = []

    def _kaydet(self, ad, *x):
        self.cagri.append((ad, *x))
        if ad in self.bozuk:
            raise sqlite3.OperationalError("database is locked")

    def upsert_patient(self, d):
        self._kaydet("upsert_patient", d.get("name"))
        return 77

    def start_session(self, **k):
        self._kaydet("start_session", k.get("treatment_mode"), k.get("patient_name"))
        if self.kanca:
            self.kanca()
        return self.sid

    def end_session(self, sid, duration_minutes=0, session_status="completed"):
        self._kaydet("end_session", sid, session_status)

    def set_session_meta(self, sid, **k):
        self._kaydet("set_session_meta", sid, k.get("patient_id"))

    def set_session_parameter(self, sid, ad, deger, birim=""):
        self._kaydet("set_session_parameter", sid, ad, deger)

    def add_sensor_samples_batch(self, sid, rows):
        return len(rows)

    def bekleyen_vacuum_calistir(self):
        self._kaydet("bekleyen_vacuum_calistir")


def _ai_baslat(a, **k):
    arg = dict(freq=40, duty=30, duration_minutes=10, coil_ids=[STM_BOBIN], mode="AI Pro", tur="ai_pro")
    arg.update(k)
    return a.start_ai_session(**arg)

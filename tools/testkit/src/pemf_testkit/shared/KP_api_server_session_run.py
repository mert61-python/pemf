# -*- coding: utf-8 -*-
"""`test_KP_api_server_session_run` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.topology import STM_BOBIN

GOVDE = {"mode": "Manuel", "frequency": 100, "duty": 40, "phase": 0, "duration_minutes": 20, "coil_ids": [STM_BOBIN]}


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_backend.api import api_server as _api0

    from pemf_testkit.recorder_hardware import gercek_hc

    gercek_hazir = _api0._kayit_db_hazir  # aparat "hep hazır" yamasından ÖNCE
    ns = ap.kur(monkeypatch, tmp_path)
    ns.gercek_hazir = gercek_hazir
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            try:
                yield ns
            finally:
                if ns.api._active_session.get("is_active"):
                    ns.c.post("/api/session/stop")
                ns.c.close()
    finally:
        ns.geri()

# -*- coding: utf-8 -*-
"""`test_KP_api_server_seans_baslat` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_aparati as ap
from pemf_testkit.topoloji import STM_BOBIN

GOVDE = {"mode": "Manuel", "frequency": 100, "duty": 40, "phase": 0, "duration_minutes": 20, "coil_ids": [STM_BOBIN]}


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_backend.api import api_server as _api0

    from pemf_testkit.kayitci_donanim import gercek_hc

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

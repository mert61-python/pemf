# -*- coding: utf-8 -*-
"""`test_SHP22_BLDK_cihaz_bildirimi_SECILMIS_alt_kume` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import copy
from types import SimpleNamespace

import pytest


@pytest.fixture
def ortam(monkeypatch):
    from pemf_backend.device import live_state as ls

    yayin: list = []
    saat = {"t": 5000.0}
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m, **k: yayin.append(copy.deepcopy(m)))
    monkeypatch.setattr(ls, "_bildirim_saati", lambda: saat["t"])
    with ls._live_state_lock:
        once_n = copy.deepcopy(ls._live_state["notifications"])
        once_p = copy.deepcopy(ls._live_state.get("patient"))
        ls._live_state["notifications"].clear()
    ls._son_bildirim.clear()
    ls._cihaz_son.clear()
    try:
        yield SimpleNamespace(ls=ls, yayin=yayin, saat=saat)
    finally:
        with ls._live_state_lock:
            ls._live_state["notifications"][:] = once_n
            ls._live_state["patient"] = once_p
        ls._son_bildirim.clear()
        ls._cihaz_son.clear()


def _cihaz(yayin):
    return [m["data"] for m in yayin if m.get("type") == "cihaz_bildirimi"]


def _zil(yayin):
    return [m["data"] for m in yayin if m.get("type") == "notification"]

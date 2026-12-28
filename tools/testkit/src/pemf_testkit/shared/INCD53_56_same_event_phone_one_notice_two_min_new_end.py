# -*- coding: utf-8 -*-
"""`test_INCD53_56_same_event_phone_one_notice_two_min_new_end` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import copy
import threading
import time
from types import SimpleNamespace

import pytest

from pemf_testkit.shared.Y45_no_session_link_loss_watchdog_sets_latch import _B
from pemf_testkit.shared.Y45_no_session_link_loss_watchdog_sets_latch import ortam as y45


@pytest.fixture
def o(y45, monkeypatch):  # noqa: F811
    """Y45 düzeneği + bildirim zinciri gerçek; ACİL DURDUR iş parçacığı yalnız kaydedilir (STOP yolu Y45 testlerinin konusu)."""
    api, ls = y45.api, y45.ls
    yayin: list = []
    saat = {"t": 5000.0}
    durdurma: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m, **k: yayin.append(copy.deepcopy(m)))
    monkeypatch.setattr(api, "_push_notification", ls._push_notification)
    monkeypatch.setattr(ls, "_bildirim_saati", lambda: saat["t"])
    monkeypatch.setattr(api, "_emergency_stop_async", lambda **k: durdurma.append(k.get("reason")))
    with ls._live_state_lock:
        once_n = copy.deepcopy(ls._live_state["notifications"])
        ls._live_state["notifications"].clear()
    ls._son_bildirim.clear()
    ls._cihaz_son.clear()
    with api._session_lock:
        once_s = dict(api._active_session)
    try:
        yield SimpleNamespace(**vars(y45), yayin=yayin, saat=saat, durdurma=durdurma)
    finally:
        with ls._live_state_lock:
            ls._live_state["notifications"][:] = once_n
        ls._son_bildirim.clear()
        ls._cihaz_son.clear()
        with api._session_lock:
            api._active_session.clear()
            api._active_session.update(once_s)


def _seans_ac(o, **ek) -> None:
    with o.api._session_lock:
        o.api._active_session.update({"is_active": True, "session_id": "s53", "coil_ids": [_B], **ek})


def _telefon(o):
    return [m["data"] for m in o.yayin if m.get("type") == "cihaz_bildirimi"]


def _zil(o):
    return [m["data"]["message"] for m in o.yayin if m.get("type") == "notification"]


def _t(anahtar, dil="tr", **k):
    from pemf_backend.common import translate as ceviri

    return ceviri.t(anahtar, dil=dil, **k)


@pytest.fixture
def saat(monkeypatch):
    s = {"t": 1000.0}
    ana, asil = threading.get_ident(), time.monotonic
    monkeypatch.setattr(time, "monotonic", lambda: s["t"] if threading.get_ident() == ana else asil())
    return s

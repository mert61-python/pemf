# -*- coding: utf-8 -*-
"""`test_Y45_seanssiz_kopma_watchdog_CALISIRKEN_mandal_kurar` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import copy
import logging
import re
import threading
from types import SimpleNamespace

import pytest

from pemf_testkit import kok
from pemf_testkit.topoloji import TUM_STM

_KOK = kok()
_MAIN_C = _KOK / "firmware" / "stm32_pemf" / "Core" / "Src" / "main.c"
_B = min(TUM_STM)


def _watchdog_satiri() -> str:
    adaylar = re.findall(r'"([^"\n]*Watchdog Timeout[^"\n]*)"', _MAIN_C.read_text(encoding="utf-8", errors="replace"))
    assert len(adaylar) == 1
    return adaylar[0].replace("\\r", "").replace("\\n", "").strip()


@pytest.fixture
def ortam(monkeypatch):
    import pemf_backend.event_bus as eb
    import pemf_backend.headless_core as hcm
    from pemf_backend.api import api_server as api
    from pemf_backend.common.simple_signal import SimpleSignal
    from pemf_backend.device import estop_mandali
    from pemf_backend.device import live_state as ls

    from pemf_testkit.kayitci_donanim import gercek_hc

    sira: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m: None)
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda *a, **k: None)
    monkeypatch.setattr(api, "_push_notification", lambda *a, **k: None)
    monkeypatch.setattr(api, "_mqtt_publish", lambda topic, payload: False)
    yeni_bus = eb.EventBus()
    monkeypatch.setattr(eb, "_event_bus_instance", yeni_bus)
    monkeypatch.setattr(api, "_event_bus_registered", False)
    monkeypatch.setitem(api._active_session, "is_active", False)
    orj_mandalla = estop_mandali.mandalla

    def _sayan_mandalla(neden=""):
        sira.append(("mandal", neden))
        return orj_mandalla(neden)

    monkeypatch.setattr(estop_mandali, "mandalla", _sayan_mandalla)
    with ls._live_state_lock:
        eski_stm = ls._live_state["stm"]
        eski_bobinler = copy.deepcopy(ls._live_state["coils"])
    core = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    core.logger = logging.getLogger("test-y45")
    core.event_bus = yeni_bus
    core._stm_state_lock = threading.RLock()
    core.stm_is_connected = False
    core.stm_kimlik = None
    core.stm_uyumlu = None
    core.stm_uyumsuzluk_sebebi = ""
    core.stm_connected_signal = SimpleSignal()
    core.stm_connected_signal.connect(core._on_stm_connected_slot)
    monkeypatch.setattr(api.state, "core", core)
    try:
        api._register_event_bus_handlers()
        with gercek_hc(stm_cevrimici=False) as hc:
            orj_disc, orj_stop = hc.on_disconnect, hc.stop_all_coils

            def _disc():
                sira.append(("stop", "on_disconnect"))
                return orj_disc()

            def _stop():
                sira.append(("stop", "stop_all_coils"))
                return orj_stop()

            hc.on_disconnect = _disc
            hc.stop_all_coils = _stop
            monkeypatch.setattr(api.state, "hardware", hc)
            core._set_stm_connected(True)
            estop_mandali.sifirla("y45-aparat")
            sira.clear()
            yield SimpleNamespace(api=api, ls=ls, core=core, hc=hc, mandal=estop_mandali, sira=sira)
    finally:
        yeni_bus.shutdown()
        with ls._live_state_lock:
            ls._live_state["stm"] = eski_stm
            ls._live_state["coils"] = eski_bobinler


def _sur(o) -> None:
    assert o.hc.update_coil(_B, 100.0, 40.0, 0.0, 5, start=True) is True, "aparat: bobin baslamadi"
    assert o.hc.coils_state[_B]["is_running"] is True

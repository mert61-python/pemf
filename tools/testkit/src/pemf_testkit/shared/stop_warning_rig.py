# Author: mertaygn, cglrgrkn
"""Durdurma uyarılarının düzeneği: gerçek `live_state` + `api_server`, yayınlar listeye yazılır (2.4.5 #58, YE-13)."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

ACIL = "bildirim.acilDurdurTeyitsiz"


@pytest.fixture
def o(monkeypatch):
    from pemf_backend.api import api_server as api
    from pemf_backend.common import translate as ceviri
    from pemf_backend.device import estop_latch
    from pemf_backend.device import live_state as ls

    yayin: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", yayin.append)
    monkeypatch.setattr(api, "_ws_broadcast_sync", yayin.append)
    monkeypatch.setattr(ls, "esp_etkin", lambda: False)
    monkeypatch.setitem(ls._live_state, "notifications", [])
    monkeypatch.setitem(ls._live_state, "estopTeyit", None)
    monkeypatch.setitem(ls._live_state, "stm", "online")
    monkeypatch.setattr(ls, "_cozum_bekleyen", {})
    estop_latch.sifirla("test-58")
    yayin.clear()

    def _yaz(anahtar, tur, olay=None, meta=None):
        ls._bildir(lambda d: ceviri.t(anahtar, dil=d), "error", meta=meta or ls.cihaz_meta(tur, olay=olay))

    def _olay(ad, **veri):
        api._handle_backend_event(SimpleNamespace(event_type=ad, data=veri))

    def _acik():
        """Ana Ekran'ın ölçütü (`DashboardScreen` hataBildirimi): okunmamış hata satırları — ilk sözcükleriyle."""
        return [
            n["message"] for n in ls._live_state["notifications"] if n["level"] == "error" and n.get("read") is not True
        ]

    yield SimpleNamespace(
        api=api, ls=ls, latch=estop_latch, yaz=_yaz, olay=_olay, acik=_acik, yayin=yayin, ceviri=ceviri
    )
    estop_latch.sifirla("test-58")

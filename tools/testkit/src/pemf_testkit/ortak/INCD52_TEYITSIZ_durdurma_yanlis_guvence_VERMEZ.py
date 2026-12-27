# -*- coding: utf-8 -*-
"""`test_INCD52_TEYITSIZ_durdurma_yanlis_guvence_VERMEZ` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import copy
from types import SimpleNamespace

import pytest


@pytest.fixture
def ortam(monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as a
    from pemf_backend.device import estop_mandali
    from pemf_backend.device import live_state as ls
    from pemf_backend.session.seans_alan_kaydi import SeansAlanKaydi

    yayin: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m, **k: yayin.append(copy.deepcopy(m)))
    monkeypatch.setattr(a, "_ws_broadcast_sync", lambda m, **k: yayin.append(copy.deepcopy(m)))
    monkeypatch.setattr(a, "_mqtt_publish", lambda t, p: False)  # ESP sökülü (varsayılan): yayın yok → `devre_disi`
    # Önceki testin açık bıraktığı alan kaydı burada kapanıp zile "CSV yazıldı" düşürmesin (ortak modül nesnesi).
    monkeypatch.setattr(a, "_seans_alan", SeansAlanKaydi())
    with a._session_lock:
        seans_once = dict(a._active_session)
        a._active_session.clear()
    with ls._live_state_lock:
        canli_once = copy.deepcopy(ls._live_state)
        ls._live_state["notifications"].clear()
    ls._son_bildirim.clear()
    ls._cihaz_son.clear()

    def donanim(yanit="kabul", yazildi=True, calisiyor=False):
        core = SimpleNamespace(
            hw_yazim_isareti=lambda: 1,
            hw_stop_sirasi_yazildi_bekle=lambda s, t: yazildi,
            hw_stop_yazildi_bekle=lambda i, t: yazildi,
            hw_stop_yaniti_bekle=lambda s, t: yanit,
        )
        hc = SimpleNamespace(
            core=core,
            son_stop_sirasi=lambda: 5,
            stop_all_coils=lambda *x, **k: True,
            update_coil=lambda *x, **k: True,
            coils_state={1: {"is_running": calisiyor}},
        )
        monkeypatch.setattr(a.state, "hardware", hc)

    def uc(yol, **k):
        with TestClient(a.app, client=("127.0.0.1", 50252)) as cl:
            yayin.clear()  # açılışın kendi iletileri ölçüme karışmaz
            return cl.post(yol, **k)

    try:
        yield SimpleNamespace(a=a, ls=ls, yayin=yayin, donanim=donanim, uc=uc, mp=monkeypatch)
    finally:
        with a._session_lock:
            a._active_session.clear()
            a._active_session.update(seans_once)
        with ls._live_state_lock:
            ls._live_state.clear()
            ls._live_state.update(canli_once)
        ls._son_bildirim.clear()
        ls._cihaz_son.clear()
        estop_mandali.sifirla("test")


def _cihaz(o):
    return [m["data"] for m in o.yayin if m.get("type") == "cihaz_bildirimi"]


KART_RED = "⛔ Cihaz kartı STOP komutunu reddetti — bobinler durmamış olabilir. Cihazın gücünü kesin ya da USB kablosunu çıkarın."
KART_YANITSIZ = "⛔ Cihaz kartı STOP komutuna yanıt vermedi — bobinler durmamış olabilir. Cihazın gücünü kesin ya da USB kablosunu çıkarın."
ULASMADI = (
    "⛔ ACİL DURDUR doğrulanamadı — STOP komutu cihaz kartına ulaşmamış olabilir, bobinler durmamış olabilir. "
    "Cihazın gücünü kesin ya da USB kablosunu çıkarın."
)
KOLLAR = [
    pytest.param({"yanit": "red"}, KART_RED, id="kart-reddetti"),
    pytest.param({"yanit": "yanitsiz"}, KART_YANITSIZ, id="kart-yanitsiz"),
    pytest.param({"yazildi": False}, ULASMADI, id="porta-yazilamadi"),
]

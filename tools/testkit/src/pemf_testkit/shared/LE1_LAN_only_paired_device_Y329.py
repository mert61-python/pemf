# -*- coding: utf-8 -*-
"""`test_LE1_LAN_only_paired_device_Y329` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

KOD = "K7M2Q9XA"
TUNEL = {"cf-connecting-ip": "203.0.113.4", "cf-ray": "9b-IST"}
LAN = ("192.168.137.20", 52001)
LAN2 = ("192.168.137.21", 52002)
YEREL = ("127.0.0.1", 52003)
TUNEL_SOKET = ("127.0.0.1", 52004)


@pytest.fixture
def o(monkeypatch, tmp_path):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server
    from pemf_backend.common import path_utils
    from pemf_backend.security import pairing as eslesme
    from pemf_backend.security import secrets_manager as sm

    monkeypatch.setenv("PEMF_ENABLE_TUNNEL", "1")
    monkeypatch.delenv("PEMF_API_TOKEN", raising=False)
    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(eslesme, "_dosya_yolu", tmp_path / eslesme.KAYIT_ADI)
    eslesme._sifirla_test_icin()
    _gercek = sm.get_secret
    monkeypatch.setattr(sm, "get_secret", lambda k, *a, **kw: KOD if k == "pairing_code" else _gercek(k, *a, **kw))
    monkeypatch.setattr(path_utils, "get_pairing_code", lambda: KOD)

    def c(adres, **kw):
        return TestClient(api_server.app, client=adres, **kw)

    try:
        yield type("O", (), {"c": staticmethod(c), "auth": auth, "es": eslesme, "api": api_server, "tmp": tmp_path})
    finally:
        eslesme._sifirla_test_icin()


@pytest.fixture
def donanim(o, monkeypatch):
    from pemf_testkit.recorder_hardware import gercek_hc

    with gercek_hc() as hc:
        monkeypatch.setattr(o.api.state, "hardware", hc)
        monkeypatch.setattr(o.api.state, "core", hc._core if hasattr(hc, "_core") else object())
        yield hc

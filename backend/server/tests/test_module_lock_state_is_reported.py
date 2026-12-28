# -*- coding: utf-8 -*-
"""DS-11 (K-b50 · GK3 BG63): modül kilidi üründe UYGULANMIYOR (`PEMF_TIER_ENFORCED` kapalı) ama Analizler ekranı araştırma modüllerine
"Kilitli" yazıyordu. Ekran kilidin uygulanıp uygulanmadığını bilmiyordu: `/api/system/info` artık bildirir (`moduleLockEnforced`), rozet
ve açıklama yalnız `true` iken çizilir. Bildirilen değer kapının KENDİ okuduğu değerdir (ikisi ayrışamaz)."""

from __future__ import annotations

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pemf_backend.api import api_server
from pemf_backend.security import entitlement
from starlette.requests import Request


def _bildirilen() -> object:
    yanit = TestClient(api_server.app).get("/api/system/info")
    assert yanit.status_code == 200
    return yanit.json()["moduleLockEnforced"]


def _modul_acik() -> bool:
    """Eklentisi olmayan, giriş yapmamış istek araştırma modülüne girebiliyor mu (kapının gerçek davranışı)?"""
    try:
        entitlement.require_research(Request({"type": "http", "headers": []}))
    except HTTPException as e:
        assert e.status_code == 402
        return False
    return True


@pytest.mark.parametrize("zorlama", [False, True])
def test_the_reported_state_is_what_the_gate_really_does(monkeypatch, zorlama):
    monkeypatch.setattr(entitlement, "TIER_ENFORCED", zorlama)
    assert _bildirilen() is zorlama
    assert _modul_acik() is not zorlama


def test_the_product_ships_with_modules_open():
    """Sahip kararı: modüller açık; bayrak ortamdan açılmadıkça ekran kilit yazmaz."""
    assert entitlement.TIER_ENFORCED is False
    assert _bildirilen() is False

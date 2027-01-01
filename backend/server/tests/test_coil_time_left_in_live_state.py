# -*- coding: utf-8 -*-
"""2.4.5 göz R1-11 — seans dışında tek bobin sürülürken ekranda kalan süre yoktu: sunucu bobinin ne zaman duracağını bildirmiyordu.

Yayın artık çalışan bobinin kendi süresinin bitmesine kalan saniyeyi taşır (`remainingSec`, yalnız-ek). Değer sürücünün süre sınırından OKUNUR;
süreyi uygulayan yine sürücüdür. Okunamazsa None gider, yayın düşmez."""

from __future__ import annotations

import time
from types import SimpleNamespace

import pytest


@pytest.fixture
def canli(monkeypatch):
    import pemf_backend.api.api_server as api
    from pemf_backend.device import live_state as ls

    yayin: list[dict] = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", yayin.append)
    monkeypatch.setitem(ls._live_state, "stm", "online")
    monkeypatch.setitem(ls._live_state, "coils", {i: dict(c) for i, c in ls._live_state["coils"].items()})
    son: dict = dict.fromkeys(range(1, 8))
    monkeypatch.setattr(api.state, "hardware", SimpleNamespace(_coil_deadline=son))
    yaz = lambda bobin=3, calisiyor=True: ls.update_live_coil_from_stm(bobin, 20.0, 100.0, 0.0, 20, calisiyor)  # noqa: E731
    return SimpleNamespace(api=api, ls=ls, yayin=yayin, son=son, yaz=yaz)


def test_KRITIK_calisan_bobinin_kalan_suresi_yayinda_ve_anlik_goruntude(canli):
    canli.son[3] = time.monotonic() + 95.5
    canli.yaz()
    assert canli.yayin[-1]["type"] == "stm_coil_update" and canli.yayin[-1]["data"]["remainingSec"] in (95, 96)
    canli.son[3] = time.monotonic() + 30.5  # süre değiştirildi: sonraki yayın yenisini söyler
    bobinler = canli.ls._build_ws_snapshot()["coils"]
    assert bobinler[2]["remainingSec"] in (30, 31)
    assert [b["remainingSec"] for i, b in enumerate(bobinler) if i != 2] == [None] * 7
    assert "remainingSec" not in canli.ls._live_state["coils"][2], "saklanan kopya bayatlar; alan yalnız yayında"


def test_duran_sinirsiz_ve_suresi_gecmis_bobin(canli):
    canli.son[3] = time.monotonic() + 60
    canli.yaz(calisiyor=False)
    assert canli.yayin[-1]["data"]["remainingSec"] is None
    canli.son[3] = None
    canli.yaz()
    assert canli.yayin[-1]["data"]["remainingSec"] is None
    canli.son[3] = time.monotonic() - 2
    canli.yaz()
    assert canli.yayin[-1]["data"]["remainingSec"] == 0


def test_KRITIK_surucu_yokken_ya_da_okunamazken_yayin_DUSMEZ(canli, monkeypatch):
    monkeypatch.setattr(canli.api.state, "hardware", None)
    canli.yaz()
    assert canli.yayin[-1]["data"]["running"] is True and canli.yayin[-1]["data"]["remainingSec"] is None
    monkeypatch.setattr(canli.api.state, "hardware", object())
    canli.yaz()
    assert canli.yayin[-1]["data"]["running"] is True and canli.yayin[-1]["data"]["remainingSec"] is None
    monkeypatch.setattr(canli.ls, "bobin_son_tarihi", None)
    canli.yaz()
    assert canli.yayin[-1]["data"]["remainingSec"] is None

# -*- coding: utf-8 -*-
"""`test_DY1_canlilik_boslugu_gecikmis_RUN_bobini_YENIDEN_ACMAZ` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

WATCHDOG = "-> STM_ERR: Watchdog Timeout! Tum bobinler sifirlandi."


def _olay_sayaci(core) -> list:
    yayinlanan = []
    orj = core._publish_event

    def _sayan(tur, veri=None, *a, **k):
        yayinlanan.append((tur, dict(veri or {})))
        return orj(tur, veri, *a, **k)

    core._publish_event = _sayan
    return yayinlanan


def _wd(yayinlanan) -> list:
    return [v for t, v in yayinlanan if t == "hardware.stm.watchdog_timeout"]

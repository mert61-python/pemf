# -*- coding: utf-8 -*-
"""`test_Y285_backend_MLX_BEKCISI_KULLANICIYI_uyarir` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import logging
import threading

import pytest

TELE_B = "-> STM_TELE: C=6,B=0.050,N=344,XN=0.030,XP=0.030,YN=0.000,YP=0.000,ZN=-0.040,ZP=-0.040,GS=0,RS=0"


class _Saat:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def _bekci(saat, esik=10.0):
    from pemf_backend.device.mlx_bekci import MlxBekci

    return MlxBekci(saat=saat, esik_s=esik)


# ── headless_core: satır → bekçi → olay ─────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def yalin():
    import pemf_backend.headless_core as hcm
    from pemf_backend.common.simple_signal import SimpleSignal

    c = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    c.logger = logging.getLogger("test-y285")
    c._stm_state_lock = threading.RLock()
    c.stm_kimlik = None
    c.stm_uyumlu = None
    c.stm_uyumsuzluk_sebebi = ""
    c.stm_is_connected = False
    c.stm_connected_signal = SimpleSignal()
    c.olaylar = []
    c._publish_event = lambda tur, veri=None, **k: c.olaylar.append((tur, veri))
    c.saat = _Saat()
    c._mlx_bekci_durumu = _bekci(c.saat)
    return c


def _kayip(c):
    return [v for t, v in c.olaylar if t == "hardware.stm.telemetry" and v.get("alan_kayip")]

# -*- coding: utf-8 -*-
"""`test_TD1_kart_paket_uyumu_Y68` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import logging
import threading

import pytest

YENI_KIMLIK = "-> STM_ID: DDS v2.3 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121"


@pytest.fixture
def cekirdek():
    import pemf_backend.headless_core as hcm

    c = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    c.logger = logging.getLogger("test-td1")
    c._stm_state_lock = threading.RLock()
    c.stm_kimlik = None
    c.stm_uyumlu = None
    c.stm_uyumsuzluk_sebebi = ""
    c.stm_is_connected = False
    c.olaylar = []
    c._set_stm_connected = lambda v: setattr(c, "stm_is_connected", v)
    c._publish_event = lambda tur, veri=None, **k: c.olaylar.append((tur, veri))
    return c


def _besle(c, *satirlar):
    for s in satirlar:
        c._handle_stm_line(s, retry_last_payload=lambda: None)


def _uyum_olaylari(c):
    return [v for t, v in c.olaylar if t == "hardware.stm.uyum"]

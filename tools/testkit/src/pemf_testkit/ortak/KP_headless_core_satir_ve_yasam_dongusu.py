# -*- coding: utf-8 -*-
"""`test_KP_headless_core_satir_ve_yasam_dongusu` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import logging
import queue
import threading
from pathlib import Path

import pemf_backend.headless_core as hcm
import pytest
from pemf_backend.common.simple_signal import SimpleSignal
from pemf_backend.event_bus import EventPriority

GUNLUK = "HeadlessCore"


class _Veriyolu:
    """Olay veriyolu (EN ALT kat): `publish(event_type, data, priority, source)` kaydı; `patlat` → yayın istisnası."""

    def __init__(self, patlat: bool = False):
        self.kayit: list[tuple] = []
        self.patlat = patlat
        self._kilit = threading.Lock()

    def publish(self, event_type, data, priority=EventPriority.NORMAL, source=None, correlation_id=None):
        if self.patlat:
            raise RuntimeError("test: olay veriyolu kapandi")
        with self._kilit:
            self.kayit.append((event_type, data, priority, source))
        return True

    def turler(self) -> list[str]:
        with self._kilit:
            return [k[0] for k in self.kayit]

    def hepsi(self, tur: str) -> list[tuple]:
        with self._kilit:
            return [k for k in self.kayit if k[0] == tur]


def _cekirdek(bus, tmp_path) -> hcm.HeadlessCore:
    """`__init__`'in iş parçacığı ve DB açılışı DIŞINDAKİ alanları (aynı değerlerle) — sinyal / slot / yayın GERÇEK."""
    c = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    c.logger = logging.getLogger(GUNLUK)
    c.app_data_dir = Path(tmp_path)
    c.api_port = 8123
    c.event_bus = bus
    c.stm_connected_signal = SimpleSignal()
    c.stm_is_connected = False
    c.stm_kimlik = None
    c.stm_uyumlu = None
    c.stm_uyumsuzluk_sebebi = ""
    c.stm_uyum_kodu = None
    c._stm_state_lock = threading.RLock()
    c.stm_connected_signal.connect(c._on_stm_connected_slot)
    c.db_acilis_hatalari = {}
    c.db_acilis_ayrintilari = {}
    c.mosquitto_supervisor = None
    c.network_status_service = None
    c.udp_discovery_service = None
    c._hw_send_queue = queue.Queue(maxsize=4)
    c._hw_sender_stop = threading.Event()
    c._hw_izlemeyi_kur()
    return c


@pytest.fixture
def bus():
    return _Veriyolu()


@pytest.fixture
def c(bus, tmp_path):
    return _cekirdek(bus, tmp_path)

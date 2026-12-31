# -*- coding: utf-8 -*-
"""`test_TD1_STM_reader_joins_half_line_SGI_3_1` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import logging
import queue
import struct
import threading
import time

import pytest

from pemf_testkit.time_limit import DUZENEK_SN

YENI_BANNER = "-> STM_READY: DDS v2.3 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands..."
YENI_KIMLIK = "-> STM_ID: DDS v2.3 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121"


class _Kart:
    """Uyumlu kart: kimlik sorgusuna Y68 yanıtı, pakete GERÇEK biçimli `STM_OK`. `readline` kuyruktaki parçayı AYNEN döner."""

    def __init__(self):
        from pemf_backend.device.stm32_transport import STM_KIMLIK_SORGUSU, STM_PAKET_BOBIN_SAYISI, STM_PAKET_BOYU

        self.port = "COM_SGI31"
        self.is_open = True
        self.q: queue.Queue = queue.Queue()
        self.q.put((YENI_BANNER + "\r\n").encode())
        self._sorgu, self._boy, self._n = STM_KIMLIK_SORGUSU, STM_PAKET_BOYU, STM_PAKET_BOBIN_SAYISI

    def readline(self):
        try:
            return self.q.get(timeout=0.02)
        except queue.Empty:
            return b""

    def write(self, b):
        b = bytes(b)
        if b == self._sorgu:
            self.q.put((YENI_KIMLIK + "\r\n").encode())
        elif len(b) == self._boy and b[:2] == b"\xaa\x55":
            d = struct.unpack_from(f"<{self._n}f", b, 2)
            z = ",".join("0" for _ in range(self._n))
            duty = ",".join(str(int(round(x))) for x in d)
            ack = f"-> STM_OK: D={duty} P={z} F=" + ",".join("100" for _ in d) + f" T={z} K=96 E={duty}"
            self.q.put((ack + "\r\n").encode())
        return len(b)

    def close(self):
        self.is_open = False


@pytest.fixture
def cekirdek(monkeypatch):
    import socket as _s
    import types

    import pemf_backend.headless_core as hcm
    from pemf_backend.device import stm32_transport as st

    monkeypatch.setattr(st, "VCP_SETTLE_TIME_SEC", 0.0)
    monkeypatch.setattr(st, "HANDSHAKE_PASSIVE_LISTEN_SEC", 0.05)
    monkeypatch.setattr(hcm, "_PORT_CHECK_S", 0.05)

    def _soket_yok(*_a, **_k):
        raise OSError("test: UDP soketi kurulmaz")

    monkeypatch.setattr(
        hcm,
        "socket",
        types.SimpleNamespace(
            socket=_soket_yok,
            AF_INET=_s.AF_INET,
            SOCK_DGRAM=_s.SOCK_DGRAM,
            SOL_SOCKET=_s.SOL_SOCKET,
            SO_BROADCAST=_s.SO_BROADCAST,
        ),
    )
    kart = _Kart()

    class _T(st.Stm32SerialTransport):
        def __init__(self, logger, *a, **k):
            super().__init__(logger, handshake_timeout_sec=2.0)

        def _select_candidate(self):
            return st.Stm32PortCandidate(device=kart.port, description="test")

        def _open_serial(self, candidate):
            return kart

        def port_hala_var(self, _port):
            return True

    monkeypatch.setattr(hcm, "Stm32SerialTransport", _T)
    core = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    core.logger = logging.getLogger("test-sgi31")
    core._hw_sender_stop = threading.Event()
    core._hw_send_queue = queue.Queue()
    core._stm_state_lock = threading.RLock()
    core.stm_kimlik = None
    core.stm_uyumlu = None
    core.stm_uyumsuzluk_sebebi = ""
    core.baglanti, core.olaylar = [], []
    core._set_stm_connected = lambda v: core.baglanti.append(v)
    core._publish_event = lambda tur_, veri=None, **k: core.olaylar.append((tur_, veri))
    t = threading.Thread(target=core._hw_sender_worker, daemon=True, name="test-HWSender-SGI31")
    core._hw_sender_thread = t  # gerçek kurucu gibi (gönderici bekçisi bunu okur)
    t.start()
    try:
        bitis = time.monotonic() + 8.0
        while time.monotonic() < bitis and core.baglanti[-1:] != [True]:
            time.sleep(0.01)
        assert core.baglanti[-1:] == [True], f"aparat: bağlantı kurulmadı {core.baglanti}"
        time.sleep(1.8)  # el sıkışma doğrulama yoklaması bitsin (≤ 1,5 sn)
        yield core, kart
    finally:
        core._hw_sender_stop.set()
        t.join(DUZENEK_SN)

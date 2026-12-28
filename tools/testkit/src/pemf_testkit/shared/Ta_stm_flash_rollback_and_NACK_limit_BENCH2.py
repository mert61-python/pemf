# -*- coding: utf-8 -*-
"""`test_Ta_stm_flash_rollback_and_NACK_limit_BENCH2` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import queue

SAHA_BANNER = "-> STM_READY: DDS v2.3 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) Waiting for commands..."
YENI_BANNER = "-> STM_READY: DDS v2.5 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands..."
YENI_KIMLIK = "-> STM_ID: DDS v2.5 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121"
CRC_NACK = "-> STM_NACK: CRC"
TELE = "-> STM_TELE: C=1,I= "
GERCEK_ACK = (
    "-> STM_OK: D=0,0,0,0,0,0,0 P=0,0,0,0,0,0,0 F=100,100,100,100,100,100,100 T=0,0,0,0,0,0,0 K=96 E=0,0,0,0,0,0,0"
)


class _Kart:
    """Bayt düzeyinde kart öykünmesi (`serial.Serial` yerine). Türler:
    `eski`   — 120 B saha imajı: kimlik sorgusunu yok sayar, her 121 B pakete CRC NACK — ama TELEMETRİ basarken her 3. NACK'i DÜŞÜRÜR
               (tezgâh: 3 yoklamaya 2 NACK); `sessiz` — banner basar, paketlere hiç yanıt vermez; `yeni` — STM_ID + STM_OK."""

    def __init__(self, tur: str):
        from pemf_backend.device.stm32_transport import STM_KIMLIK_SORGUSU, STM_PAKET_BOYU

        self.tur = tur
        self.is_open = True
        self._q: queue.Queue = queue.Queue()
        self._sorgu = STM_KIMLIK_SORGUSU
        self._boy = STM_PAKET_BOYU
        self.paket = 0
        self.yazilan: list[bytes] = []
        self._koy(YENI_BANNER if tur == "yeni" else SAHA_BANNER)
        if tur == "eski":
            self._koy(TELE)

    def _koy(self, satir: str) -> None:
        self._q.put((satir + "\r\n").encode())

    def __enter__(self):
        return self

    def __exit__(self, *_a):
        self.is_open = False
        return False

    def readline(self):
        try:
            return self._q.get(timeout=0.02)
        except queue.Empty:
            return b""

    def read(self, _n=1):
        return self.readline()

    def write(self, b):
        b = bytes(b)
        self.yazilan.append(b)
        if b == self._sorgu:
            if self.tur == "yeni":
                self._koy(YENI_KIMLIK)
        elif len(b) == self._boy and b[:2] == b"\xaa\x55":
            self.paket += 1
            if self.tur == "yeni":
                self._koy(GERCEK_ACK)
            elif self.tur == "eski":
                self._koy(TELE)
                if self.paket % 3:  # her 3. NACK telemetri yüzünden DÜŞER (eski firmware: TX meşgul)
                    self._koy(CRC_NACK)
        return len(b)

    def close(self):
        self.is_open = False

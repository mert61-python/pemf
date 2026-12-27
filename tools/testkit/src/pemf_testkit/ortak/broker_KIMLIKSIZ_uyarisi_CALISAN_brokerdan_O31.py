# -*- coding: utf-8 -*-
"""`test_broker_KIMLIKSIZ_uyarisi_CALISAN_brokerdan_O31` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import socket
import threading


class _SahteBroker:
    """CONNECT'i okuyup `rc` ile CONNACK döner; rc=None → yanıt vermeden kapatır (ölçülemeyen broker)."""

    def __init__(self, rc: int | None):
        self.rc = rc
        self.connect = []
        self.s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.s.bind(("127.0.0.1", 0))
        self.s.listen(4)
        self.port = self.s.getsockname()[1]
        threading.Thread(target=self._dongu, daemon=True).start()

    def _dongu(self):
        while True:
            try:
                c, _ = self.s.accept()
            except OSError:
                return
            with c:
                c.settimeout(2.0)
                try:
                    self.connect.append(c.recv(512))
                    if self.rc is not None:
                        c.sendall(bytes([0x20, 0x02, 0x00, self.rc]))
                        c.recv(16)
                except OSError:
                    pass

    def kapat(self):
        self.s.close()

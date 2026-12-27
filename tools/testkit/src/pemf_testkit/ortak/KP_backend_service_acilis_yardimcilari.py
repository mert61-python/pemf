# -*- coding: utf-8 -*-
"""`test_KP_backend_service_acilis_yardimcilari` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import logging
import threading


class _Toplayici(logging.Handler):
    def __init__(self):
        super().__init__(logging.DEBUG)
        self.kayitlar: list[logging.LogRecord] = []

    def emit(self, record):
        self.kayitlar.append(record)

    def metinler(self, duzey: int | None = None) -> list[str]:
        out = []
        for r in self.kayitlar:
            if duzey is not None and r.levelno != duzey:
                continue
            try:
                out.append(r.getMessage())
            except Exception:
                out.append(str(r.msg))
        return out


_SAYAC = {"n": 0}


def _gunlukcu(ad: str):
    _SAYAC["n"] += 1
    lg = logging.getLogger(f"kp_bs_acilis.{ad}.{_SAYAC['n']}")
    lg.handlers[:] = []
    h = _Toplayici()
    lg.addHandler(h)
    lg.setLevel(logging.DEBUG)
    lg.propagate = False
    return lg, h


class _SatirIciThread(threading.Thread):
    """Gerçek Thread kurucusu (imza doğrulaması korunur); `start` işi SATIR İÇİ koşar → test bitince canlı iş parçacığı yok."""

    def start(self):
        self.run()

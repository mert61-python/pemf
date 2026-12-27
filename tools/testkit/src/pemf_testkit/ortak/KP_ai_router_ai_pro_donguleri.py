# -*- coding: utf-8 -*-
"""`test_KP_ai_router_ai_pro_donguleri` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import time
import types

from pemf_backend.api import ai_router as air

_GERCEK_LOKALIZE = air._localize_organ
_GERCEK_TAHMIN = air._predict_and_drive


class _Kamera:
    """Sahte kabin kamerası: `kareler` sırayla okunur (None = okunamadı); son karede `bitir()` çağrılır."""

    def __init__(self, kareler, bitir):
        self.kareler = list(kareler)
        self.bitir = bitir
        self.okunan = 0
        self.birakildi = False

    def isOpened(self):  # noqa: N802
        return True

    def set(self, *a):
        return True

    def get(self, *a):
        return 0.0

    def read(self):
        self.okunan += 1
        kare = self.kareler.pop(0) if self.kareler else None
        if not self.kareler:
            self.bitir()
        return (kare is not None), kare

    def release(self):
        self.birakildi = True


def _sahte_zaman(monkeypatch, uykular, her_uykuda=None):
    def _uyu(s):
        uykular.append(round(float(s), 2))
        if her_uykuda is not None:
            her_uykuda(len(uykular))

    monkeypatch.setattr(air, "time", types.SimpleNamespace(time=time.time, monotonic=time.monotonic, sleep=_uyu))


def _kamera_kur(monkeypatch, kamera):
    acilan = []

    def _ac(indeks, *a):
        acilan.append(indeks)
        return kamera

    monkeypatch.setattr(air.cv2, "VideoCapture", _ac)
    return acilan

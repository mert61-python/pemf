# -*- coding: utf-8 -*-
"""`test_ODK_kedi_oneri_onay_ODAK` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

# Çapraz duran kedi (backend mm): göğüs önde-solda, karın arkada-sağda → θ ≠ 0, ±90 (işaret hatası yakalanır).
GOGUS = {7: (60.0, -150.0, 40.0), 9: (50.0, -150.0, 55.0), 10: (70.0, -150.0, 25.0), 3: (35.0, -150.0, 20.0)}
KARIN = {4: (-60.0, -150.0, -45.0), 6: (-40.0, -150.0, -25.0)}
BOBREK = (0.0, -150.0, 0.0)


def _org(P, rel=0.9):
    return {"coord_cabin_cm": [v / 10.0 for v in P], "reliability": rel}


def _organlar(**ek):
    d = {k: _org(P) for k, P in {**GOGUS, **KARIN}.items()}
    d[2] = _org(BOBREK)
    d.update(ek)
    return d

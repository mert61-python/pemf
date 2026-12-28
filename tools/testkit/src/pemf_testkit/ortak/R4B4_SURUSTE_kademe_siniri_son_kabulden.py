# -*- coding: utf-8 -*-
"""`test_R4B4_SURUSTE_kademe_siniri_son_kabulden` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations


def _pg():
    from pemf_ai.inference_petri_dish.petri_cv_v2 import plate_grid

    return plate_grid


def _izgara_sayaci(monkeypatch):
    pg = _pg()
    cagri = []
    asil = pg.detect_plate_wells

    def _say(*a, **k):
        cagri.append(k.get("pembe_esigi"))
        return asil(*a, **k)

    monkeypatch.setattr(pg, "detect_plate_wells", _say)
    return cagri

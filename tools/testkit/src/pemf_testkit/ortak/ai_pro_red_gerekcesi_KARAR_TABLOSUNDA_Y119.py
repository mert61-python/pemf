# -*- coding: utf-8 -*-
"""`test_ai_pro_red_gerekcesi_KARAR_TABLOSUNDA_Y119` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import time

import pytest

from pemf_testkit import ai_pro_aparati as ap


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_testkit.kayitci_donanim import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            yield ns
    finally:
        ns.geri()


def _oner(o, hasta_id: str = "", hasta_adi: str = "") -> str:
    o.air._ai_organ_id = 2
    with o.air._ai_cache_lock:
        o.air._ai_organ_cache.update(
            {
                "x_mm": 1.0,
                "y_mm": 2.0,
                "z_mm": 3.0,
                "reliability": 0.9,
                "localized": True,
                "overlay_bgr": None,
                "at": time.time(),
                "organ_id": 2,
                "kedi_var": True,
                "guven_dokumu": None,
                "model": "kedi",
            }
        )
    r = o.c.post(
        "/api/ai/pro/propose",
        json={"organ_id": 2, "duration_minutes": 5, "patient_id": hasta_id, "patient_name": hasta_adi},
    )
    assert r.status_code == 200, r.text[:300]
    return r.json()["proposalId"]

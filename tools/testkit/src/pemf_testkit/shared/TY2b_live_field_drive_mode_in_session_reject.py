# -*- coding: utf-8 -*-
"""`test_TY2b_live_field_drive_mode_in_session_reject` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import json
import os

import pytest

from pemf_testkit import live_field_rig as ap
from pemf_testkit import kok

KOK = str(kok())
TEK_EK = os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_one_add.json")
#: Çalışan bobinler: 1 ve 3 çift yönlü sürülebilir, 6 donanımda zaten tek yönlü.
BOBIN = [(1, 100.0, 0.4, 0.0), (3, 100.0, 0.3, 90.0), (6, 100.0, 0.25, 180.0)]
DURUM = {b: {"freq": f, "duty": d, "phase": p} for b, f, d, p in BOBIN}


@pytest.fixture(scope="module")
def T():
    return ap.tablo()


@pytest.fixture(scope="module")
def Kt():
    K = ap.kalibrasyon()
    with open(TEK_EK, encoding="utf-8") as fh:
        K["duty_egrisi_olcum_tek"] = json.load(fh)["duty_egrisi_olcum_tek"]
    return K


def _saglayici(K, T, cagri=None):
    """Hesapçının model sağlayıcısı (`varsayilan_model` sözleşmesi): (f) → çift yönlü, (f, bipolar=…) → bobin başına kip."""
    from pemf_ai.focus.field import AlanModeli

    onb = {}

    def sag(f, **k):
        if cagri is not None:
            cagri.append((f, k))
        anahtar = (f, k.get("bipolar"))
        if anahtar not in onb:
            onb[anahtar] = AlanModeli(K, tablo=T, f_hz=f, **k)
        return onb[anahtar]

    return sag


def _istek(bobinler, **ek):
    return {"bobinler": [list(b) for b in bobinler], **ek}

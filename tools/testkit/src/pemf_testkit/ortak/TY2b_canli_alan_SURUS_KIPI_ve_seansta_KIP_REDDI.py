# -*- coding: utf-8 -*-
"""`test_TY2b_canli_alan_SURUS_KIPI_ve_seansta_KIP_REDDI` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import json
import os

import pytest

from pemf_testkit import canli_alan_aparati as ap
from pemf_testkit import kok

KOK = str(kok())
TEK_EK = os.path.join(KOK, "backend", "server", "tests", "veri", "odak_kalibrasyon_tek_ek.json")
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
    from pemf_ai.odak.alan import AlanModeli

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

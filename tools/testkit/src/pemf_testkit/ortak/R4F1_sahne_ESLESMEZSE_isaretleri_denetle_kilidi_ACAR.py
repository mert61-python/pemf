# -*- coding: utf-8 -*-
"""`test_R4F1_sahne_ESLESMEZSE_isaretleri_denetle_kilidi_ACAR` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import hashlib

import numpy as np

from pemf_testkit.ortak.R4B3_kucuk_kamera_kaymasi_ISARETLERI_DENETLE_kilidi_ACAR import _sd, kok


def _iz(a) -> str:
    return hashlib.sha256(np.ascontiguousarray(a).tobytes()).hexdigest()


def _eski_referans_ESLESMEZ(monkeypatch, kok):
    sd = _sd()
    kal, _h = sd.yukle(kok["yol"])
    eski = _iz(kal["_referans_gri"])
    asil = sd.sahne_kaymasi

    def _olc(ref, kare, **k):
        if _iz(ref) == eski:
            return {"olculdu": False, "neden": "az_eslesme", "eslesme": 12}
        return asil(ref, kare, **k)

    monkeypatch.setattr(sd, "sahne_kaymasi", _olc)

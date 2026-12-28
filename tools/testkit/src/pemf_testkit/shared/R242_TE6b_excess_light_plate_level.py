# -*- coding: utf-8 -*-
"""`test_R242_TE6b_excess_light_plate_level` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

from pemf_testkit import ka_fixture_helper as fy

#: Gerçek P (bütün laboratuvar ışıkları) kareleri — 2.4.1 / ed2f3b73'te ikisi de geometri kapısında REDDEDİLİYORDU (kısmi dörtgen).
P_KARELER = ("06_plate_mid_P__b_focus_150", "12_plate_ringedge_P__b_focus_150")


def _sd():
    from pemf_ai.cv_common import fixed_plane

    return fixed_plane


def _hat(tmp_path):
    """AI Pro petri hattı (sabit düzlem kalibrasyonu REF, YOLO yalnız ipucu → Hough + ECC; KP1 testinin hattı)."""
    from pemf_testkit.shared.KD_fixed_plane_calibration import _petri

    _sd().kaydet(tmp_path, fy.kal_sozlugu("ref"))
    duz = _sd().yukle(tmp_path)
    assert duz[0] is not None, duz
    return _petri(duz, tmp_path, kamera_indeksi=0)

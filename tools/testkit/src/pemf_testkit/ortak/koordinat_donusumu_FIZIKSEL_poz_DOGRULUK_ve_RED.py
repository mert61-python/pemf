# -*- coding: utf-8 -*-
"""`test_koordinat_donusumu_FIZIKSEL_poz_DOGRULUK_ve_RED` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import numpy as np


def _ct():
    from pemf_ai.cv_ortak import coord_transform as ct

    return ct


def _red_sinifi():
    ct = _ct()
    return getattr(ct, "KesisimGecersiz", ValueError)  # düzeltme öncesi ağaçta sınıf yok


def _aruco_yamala(mod, monkeypatch, cozulemeyen, yalniz_kabul=None):
    """ArUco kipini aç: poz var; `cozulemeyen` piksellerde dönüşüm REDDEDER, diğerlerinde kabin içi nokta döner."""

    class _Poz:
        marker_id = 0
        tvec = np.zeros((3, 1))
        # TD4: fiziksel DÜZ işaret (üst kenarı görüntüde yukarı, yüzü kameraya). `R = I` kâğıdı TERS gösterir
        # (işaretin +Y'si kamerada aşağı) → hat artık `marker_upside_down` der ve sonuç sürülmez.
        R = np.diag([1.0, -1.0, -1.0])
        rvec = np.zeros((3, 1))
        reproj_error_px = 0.5
        marker_pos_cabin_mm = np.zeros(3)

    Red = _red_sinifi()

    def _p2c(px, *a, **k):
        # yalniz_kabul verilirse YALNIZ o piksel cozulur (kuyu merkezi), diger HER piksel (kontur) reddedilir.
        if yalniz_kabul is not None and not (abs(px[0] - yalniz_kabul[0]) < 0.5 and abs(px[1] - yalniz_kabul[1]) < 0.5):
            raise Red('kesisim kabin DISINDA (test)')
        if any(abs(px[0] - c[0]) < 0.5 and abs(px[1] - c[1]) < 0.5 for c in cozulemeyen):
            raise Red("isin hedef duzlemini kameranin ARKASINDA kesiyor (test)")
        return np.array([-40.0 + 0.01 * px[0], 1.0, -10.0])

    monkeypatch.setattr(mod, "detect_aruco_marker", lambda *a, **k: type("M", (), {"corners_px": np.zeros((4, 2))})())
    monkeypatch.setattr(mod, "solve_cabin_pose", lambda *a, **k: _Poz())
    monkeypatch.setattr(mod, "pixel_to_cabin_mm", _p2c)

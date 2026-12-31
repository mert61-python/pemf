# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Kabin işareti (ArUco) boş kabin karesinde görünüyor mu (2.4.5, INC-Y)."""

from __future__ import annotations

from . import cabin_config


def cabin_marker_visible(img) -> bool:
    """İşaret karede mi ve kabin konumu ondan çözülebilir mi (yapılandırma ve kamera bilgisi yerinde). Hayvan gerekmez."""
    yol = cabin_config.varsayilan_kabin_yaml()
    cfg = cabin_config.load_cabin_config(yol)
    if yol is None or not cabin_config.has_perspective_data(cfg):
        return False
    import cv2

    sozluk = cv2.aruco.getPredefinedDictionary(getattr(cv2.aruco, cfg["aruco"]["dict"]))
    return cv2.aruco.ArucoDetector(sozluk).detectMarkers(img)[1] is not None

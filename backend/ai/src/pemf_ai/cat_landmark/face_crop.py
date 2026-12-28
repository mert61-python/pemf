# -*- coding: utf-8 -*-
"""Yüz ağrısı puanının verildiği yüzün kırpılmış önizlemesi (DS-12): karede iki kedi varken ya da yüz küçükken hekim puanın HANGİ yüze ait
olduğunu görsün. Gömülü uç (`ai_router`) ile GPU servisi aynı kırpmayı verir."""

from __future__ import annotations

import cv2
import numpy as np

#: Yüz kutusunun çevresine eklenen pay (kulak uçları kutunun kenarına değer) ve önizlemenin uzun kenarı.
MARGIN = 0.12
MAX_SIDE = 480


def crop_face(img: np.ndarray, box) -> np.ndarray | None:
    """`box` = (x1, y1, x2, y2) piksel. Görüntüyle kesişmeyen / bozuk kutuda None (önizleme yok, puan etkilenmez)."""
    x1, y1, x2, y2 = (float(v) for v in box)
    if not np.isfinite([x1, y1, x2, y2]).all():
        return None
    h, w = img.shape[:2]
    mx, my = MARGIN * (x2 - x1), MARGIN * (y2 - y1)
    a, b = max(0, int(x1 - mx)), max(0, int(y1 - my))
    c, d = min(w, int(np.ceil(x2 + mx))), min(h, int(np.ceil(y2 + my)))
    if c - a < 2 or d - b < 2:
        return None
    face = img[b:d, a:c]
    scale = MAX_SIDE / max(face.shape[:2])
    if scale < 1:
        size = (max(1, round(face.shape[1] * scale)), max(1, round(face.shape[0] * scale)))
        return cv2.resize(face, size, interpolation=cv2.INTER_AREA)
    return face.copy()

# -*- coding: utf-8 -*-
"""Kan yayması sonucunun görüntüsü ve sayımı: gömülü uç (`ai_router`) ile GPU servisi AYNI çizimi verir.

BG22: motorun kendi çizimi her kutunun üstüne kalın İngilizce etiket ("punctate reticulocyte 0.87") basıyor, hücreyi örtüyordu. Burada
yalnız sınıf renginde ince çerçeve çizilir; hangi rengin ne olduğunu ekran kendi dilinde yazar (`CLASS_COLORS`, yanıtta `class_colors`)."""

from __future__ import annotations

import cv2
import numpy as np

from pemf_ai.cv_common import image_findings

CLASS_NAMES = ("erythrocyte", "punctate reticulocyte", "aggregate reticulocyte")
#: Renk körlüğünde de ayrılan üçlü (mavi / turuncu / pembe), boyalı yaymanın mor tonundan uzak.
CLASS_COLORS = {
    "erythrocyte": "#0072B2",
    "punctate reticulocyte": "#E69F00",
    "aggregate reticulocyte": "#D81B60",
}


def _bgr(hex_color: str) -> tuple:
    return tuple(int(hex_color[i : i + 2], 16) for i in (5, 3, 1))


def findings(results) -> list[dict]:
    """Numaralı bulgular: `draw_and_count`un çizdiği hücreler, aynı sırada."""
    return image_findings.yolo_findings(results, lambda i: CLASS_NAMES[i] if 0 <= i < len(CLASS_NAMES) else None)


def draw_and_count(img: np.ndarray, results) -> tuple[np.ndarray, dict]:
    """→ (çerçeveleri çizilmiş KOPYA, {sınıf adı: adet}). Tanınmayan sınıf numarası sayılmaz ve çizilmez."""
    out = img.copy()
    counts = {name: 0 for name in CLASS_NAMES}
    thickness = max(1, round(min(img.shape[:2]) / 400))
    for r in results:
        for box in r.boxes if r.boxes is not None else ():
            i = int(box.cls[0])
            if not 0 <= i < len(CLASS_NAMES):
                continue
            name = CLASS_NAMES[i]
            counts[name] += 1
            x1, y1, x2, y2 = (int(round(float(v))) for v in box.xyxy[0])
            cv2.rectangle(out, (x1, y1), (x2, y2), _bgr(CLASS_COLORS[name]), thickness, cv2.LINE_AA)
    return out, counts

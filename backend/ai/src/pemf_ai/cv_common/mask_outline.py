# -*- coding: utf-8 -*-
"""Segmentasyon maskesi → fotoğraf üstünde TEK RENK sınır çizgisi (2.4.4 tasarım s. 59: iç doldurulmaz, fotoğraf görünür kalır).

Tek uygulama: gömülü uç (`api/ai_router.py:analyze_segmentation`) ve GPU mikroservisi (`pemf_ai_service/app.py:infer_segmentation`)
aynı `ciz`i çağırır. Yalnız cv2 / numpy.

⚠️ HİZA: YOLO `r.masks.data` maskesi model girdisi ölçüsündedir (640 × 640) ve fotoğraf oraya kenar payıyla (letterbox) oturtulur. Maske
fotoğraf ölçüsüne düz esnetilirse kare olmayan fotoğrafta sınır hayvanın YANINA düşer (ölçüldü, 810 × 1080: gerçek kutu x 44–77, düz
esnetme 135–159, örtüşme 0). Kenar payı bu yüzden önce kırpılır.
"""

from __future__ import annotations

import cv2
import numpy as np

#: Uygulamanın sarı vurgusu (#FFC24B), BGR.
CIZGI_RENGI = (75, 194, 255)
#: Uzun kenarın bu kadarda biri kalınlık (1920 px → 6 px; küçültülmüş gösterimde de seçilir).
KALINLIK_PAYI = 320
ASGARI_KALINLIK = 2


def fotografa_oturt(maske: np.ndarray, yukseklik: int, genislik: int) -> np.ndarray:
    """Model ölçüsündeki maske (0–1) → fotoğraf ölçüsünde 0 / 1 uint8; kenar payı kırpılır."""
    mh, mw = maske.shape[:2]
    oran = min(mh / yukseklik, mw / genislik)
    ic_h, ic_w = max(1, round(yukseklik * oran)), max(1, round(genislik * oran))
    ust, sol = (mh - ic_h) // 2, (mw - ic_w) // 2
    ic = np.asarray(maske[ust : ust + ic_h, sol : sol + ic_w], dtype=np.float32)
    return (cv2.resize(ic, (genislik, yukseklik), interpolation=cv2.INTER_LINEAR) > 0.5).astype(np.uint8)


def ciz(bgr: np.ndarray, maskeler) -> np.ndarray:
    """`bgr`nin kopyası + her maskenin dış sınırı. `maskeler`: ultralytics `Masks` (ya da None / boş → görüntü aynen döner)."""
    if maskeler is None or len(maskeler) == 0:
        return bgr
    cikti = bgr.copy()
    h, w = bgr.shape[:2]
    kalinlik = max(ASGARI_KALINLIK, round(max(h, w) / KALINLIK_PAYI))
    for veri in maskeler.data:
        sinirlar, _ = cv2.findContours(
            fotografa_oturt(veri.cpu().numpy(), h, w), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE
        )
        cv2.drawContours(cikti, sinirlar, -1, CIZGI_RENGI, kalinlik, cv2.LINE_AA)
    return cikti

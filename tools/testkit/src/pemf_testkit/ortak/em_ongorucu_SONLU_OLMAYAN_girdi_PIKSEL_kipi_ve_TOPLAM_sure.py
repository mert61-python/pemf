# -*- coding: utf-8 -*-
"""`test_em_ongorucu_SONLU_OLMAYAN_girdi_PIKSEL_kipi_ve_TOPLAM_sure` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import numpy as np
import pytest


@pytest.fixture
def fantom_hatti(monkeypatch):
    """GERÇEK `PhantomCvPipeline.process_image` (6. adım: piksel→mm, alan, öngörücü çağrısı); algılama/segmentasyon
    sentetik bölgelerle. AI-2 C6: hocanın v3'ü (`phantom_cv_v3`) — v3 önce kendi lacivert-hale tespitini dener, yapısal
    tümör bulamazsa v1 HSV yoluna (`find_phantoms` / `segment_phantom`) düşer: sentetik bölgeler o yoldan girer."""
    from pemf_ai.inference_em_fantom.phantom_cv_v3 import pipeline as pl
    from pemf_ai.inference_em_fantom.phantom_cv_v3.color_segment import PhantomDetection, Region

    maske = np.zeros((480, 640), np.uint8)
    fantom = PhantomDetection(
        centroid_px=(320.0, 240.0),
        area_px=40000,
        bbox_px=(220, 140, 200, 200),
        contour_px=np.zeros((4, 1, 2), np.int32),
        mask=maske,
        solidity=0.95,
        aspect_ratio=1.0,
        n_blue_inside=1,
        score=0.9,
    )
    tumor = Region(
        organ_id=1,
        label="tumor",
        centroid_px=(330.0, 230.0),
        area_px=167,
        bbox_px=(320, 220, 20, 20),
        contour_px=np.zeros((4, 1, 2), np.int32),
        mask=maske,
    )
    monkeypatch.setattr(pl, "find_phantoms", lambda *a, **k: [fantom])
    monkeypatch.setattr(pl, "segment_phantom", lambda *a, **k: {"tumor": [tumor], "healthy": []})
    monkeypatch.setattr(pl, "detect_aruco_marker", lambda *a, **k: None)

    class _KayitciOngorucu:
        def __init__(self):
            self.cagri = []

        def predict(self, **k):
            self.cagri.append(k)
            return {
                **{f"D{i}": 0.3 for i in range(1, 8)},
                **{f"P{i}": 0.0 for i in range(1, 8)},
                "result_E_healthy": 0.02,
                "result_E_cancer": 0.05,
                "result_E_avg": 0.035,
            }

    def _kos(**pkw):
        hat = pl.PhantomCvPipeline(None, manual_fallback=False, **pkw)
        hat._predictor = _KayitciOngorucu()
        sonuc, _ctx = hat.process_image(np.zeros((480, 640, 3), np.uint8))
        assert sonuc.success, sonuc.error
        return sonuc, hat._predictor

    return pl, _kos


def _renkli_kare():
    rng = np.random.default_rng(7)
    taban = np.dstack([np.full((480, 640), 40), np.full((480, 640), 140), np.full((480, 640), 210)])
    return np.clip(taban + rng.integers(-25, 25, taban.shape), 0, 255).astype(np.uint8)


class _KayitciDoz:
    session = None  # sahte tahminci arayüzü (servis bu alanı okumaz)

    def __init__(self, hata=None):
        self.cagri, self.hata = [], hata

    def predict(self, **k):
        self.cagri.append(k)
        if self.hata is not None:
            raise self.hata
        return {
            **{f"D{i}": 0.3 for i in range(1, 8)},
            **{f"P{i}": 0.0 for i in range(1, 8)},
            "result_E_healthy": 0.02,
            "result_E_cancer": 0.05,
            "result_E_avg": 0.035,
        }


@pytest.fixture
def petri_hatti(monkeypatch):
    """GERÇEK `PetriCvPipeline.process_image` (+ gerçek render); YOLO sahte (tek dairesel kuyu), ArUco yok.
    AI-2 C6: hocanın v2'si (`petri_cv_v2`) TEKİL kap kipinde (`plate_type=0`) — v1'in ölçtüğü YOLO yolu; plaka kipinin
    D1.E07 / D1.100 kapıları `test_petri_cv_v2_KAHIN_MAKULLIK_ONNX_AI2_C1.py`de."""
    import cv2 as _cv2
    from pemf_ai.inference_petri_dish.petri_cv_v2 import pipeline as pp
    from pemf_ai.inference_petri_dish.petri_cv_v2.petri_detector import PetriDetection

    maske = np.zeros((480, 640), np.uint8)
    _cv2.circle(maske, (320, 240), 100, 255, -1)
    kont, _ = _cv2.findContours(maske, _cv2.RETR_EXTERNAL, _cv2.CHAIN_APPROX_NONE)
    kuyu = PetriDetection(
        bbox_xyxy=(220.0, 140.0, 420.0, 340.0),
        conf=0.9,
        mask=maske,
        contour=kont[0],
        centroid_px=(320.0, 240.0),
        area_px=int((maske > 0).sum()),
        radius_px=100.0,
    )

    class _Yolo:
        imgsz = 640

        def detect(self, img, conf=None, iou=None):
            return [kuyu]

    monkeypatch.setattr(pp, "PetriYoloDetector", lambda *a, **k: _Yolo())  # .pt ağırlığı depoda yok
    monkeypatch.setattr(pp, "detect_aruco_marker", lambda *a, **k: None)
    monkeypatch.setattr(pp._plaus, "evaluate", lambda *a, **k: (True, {}))

    def _kos(ong=None, **pkw):
        hat = pp.PetriCvPipeline(None, yolo_device="cpu", plate_type=0, **pkw)
        hat.yolo = _Yolo()
        hat._predictor = ong or _KayitciDoz()
        sonuc, ctx = hat.process_image(_renkli_kare())
        assert sonuc.success, sonuc.error
        return hat, sonuc, ctx

    return pp, _kos, _Yolo

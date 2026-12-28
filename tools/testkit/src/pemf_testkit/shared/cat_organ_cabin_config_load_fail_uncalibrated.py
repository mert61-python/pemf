# -*- coding: utf-8 -*-
"""`test_cat_organ_cabin_config_load_fail_uncalibrated` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import os

import numpy as np
import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

cv2 = capraz.paket_yoksa_atla("cv2")
KOK = str(kok())
IMG = os.path.join(KOK, "backend/ai/src/pemf_ai", "inference_cat_organ", "test_img", "synthetic_aruco_test.jpg")


@pytest.fixture
def ongorucu(monkeypatch, tmp_path):
    """kol ∈ {"var", "yok", "bozuk", "gercek_yok"} → GERÇEK CatOrganPredictor (yalnız ONNX koşucuları sahte).

    ⚠️ İNCELEME-2 i5-F-1: "yok" kolu `varsayilan_kabin_yaml`ı var OLMAYAN BİR YOLA yamalar (istisna dalı); üründe paketli
    dosya gerçekten yoksa işlev None döner ve istisna HİÇ oluşmaz → "gercek_yok" modülün KENDİ varsayılan yolunu yok eder."""
    from pemf_ai.inference_cat_organ import catorgan_predictor as cp
    from pemf_ai.inference_cat_organ.lib import cabin_config as lcc
    from pemf_ai.inference_cat_organ.lib import runners
    from pemf_ai.inference_cat_organ.lib.canonical import KEYPOINT_NAMES
    from pemf_ai.inference_cat_organ.lib.geometry import CANONICAL_CAT_3D

    h, w = cv2.imread(IMG).shape[:2]
    xs = np.array([CANONICAL_CAT_3D[n][0] for n in KEYPOINT_NAMES])
    ys = np.array([CANONICAL_CAT_3D[n][1] for n in KEYPOINT_NAMES])
    s = 0.5 * w / (xs.max() - xs.min())
    u = (xs - xs.min()) * s + 0.25 * w
    v = (-(ys - ys.max())) * s + 0.30 * h
    kp = np.column_stack([u, v, np.full(len(u), 0.9)])
    bbox = [float(u.min()) - 10, float(v.min()) - 10, float(u.max()) + 10, float(v.max()) + 10]
    monkeypatch.setattr(runners, "run_yolo_segmentation", lambda p, device="cpu": {"bbox": bbox, "n_detections": 1})
    # FK · K1: `run_pose` kedi (segmentasyon) kutusunu da alır (`kedi_kutusu=`) — sahte imza onu kabul eder.
    monkeypatch.setattr(runners, "run_pose", lambda p, device="cpu", **_k: {"keypoints": kp})
    monkeypatch.setattr(cp.CatOrganPredictor, "_resolve_models", lambda self, d: None)
    gercek_yaml = cp.varsayilan_kabin_yaml()

    def _kur(kol: str):
        if kol == "gercek_yok":
            monkeypatch.setattr(lcc, "DEFAULT_CONFIG_YAML", tmp_path / "paketli_yok" / "cabin_config_example.yaml")
            assert cp.varsayilan_kabin_yaml() is None, "aparat: paketli kabin YAML yolu hâlâ çözülüyor"
        elif kol == "yok":
            monkeypatch.setattr(cp, "varsayilan_kabin_yaml", lambda: str(tmp_path / "yok_kabin.yaml"))
        elif kol == "bozuk":
            bozuk = tmp_path / "bozuk_kabin.yaml"
            bozuk.write_text("geometry: [kapanmayan\n  : :", encoding="utf-8")
            monkeypatch.setattr(cp, "varsayilan_kabin_yaml", lambda: str(bozuk))
        else:
            monkeypatch.setattr(cp, "varsayilan_kabin_yaml", lambda: gercek_yaml)
        return cp.CatOrganPredictor(device="cpu")

    return _kur

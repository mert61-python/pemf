# -*- coding: utf-8 -*-
"""TG1b-3 — görüntü analizi uçları NUMARALI bulgu listesi verir (`image_findings`): yazısız görüntü + sıra no, sınıf anahtarı,
güven, o görüntünün pikselinde kutu / merkez. Alan YALNIZ-EK: model, eşik ve sonuç değişmez.

`BEFORE` sayıları 28-12-2026'da alan eklenmeden ÖNCEKİ kodla (`110490f56`) aynı görüntülerde ölçüldü (gömülü uç ve GPU servisi ayrı ayrı,
gerçek ağırlıklarla); bugünkü yanıtın eski alanları onlara eşit kalır, numaralı liste de aynı sayıları verir.
Gerçek ağırlıklı (`golden.artifact`: yoksa ATLA, `PEMF_GOLDEN_REQUIRED=1`'de DÜŞ).
"""

from __future__ import annotations

import base64
import re
from collections import Counter
from types import SimpleNamespace

import cv2
import numpy as np
import pytest
from pemf_ai.cv_common import image_findings

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
INPUTS = KOK / "backend/ai/src/pemf_ai/PEMF_AI_Test_Girdileri"
SEGMENTATION_MODEL = "ai_hub/cat_segmentation/yolov8m-seg.onnx"
MODELS = (
    SEGMENTATION_MODEL,
    "ai_hub/feline_reticulocytes/yolov8s.onnx",
    "ai_hub/inference_human_kidney_ct/yolov8s.onnx",
    "ai_hub/inference_cat_organ/models/yolov8m-seg.onnx",
)
ORGANS = "mide bobrek karaciger mesane pankreas bagirsak kalp dalak akciger_sag akciger_sol".split()
BLOOD = {"erythrocyte": 2, "punctate reticulocyte": 1, "aggregate reticulocyte": 1}
STONE = {"Kidney Stone": 1, "Kidney": 2}
#: uç → (görüntü, eski alanlar, sınıf başına bulgu sayısı)
BEFORE = {
    "segmentation": ("02_Segmentasyon_kedi.jpeg", {"cat_count": 1}, {"cat": 1}),
    "reticulocytes": ("04a_Retikulosit.jpg", {"counts": BLOOD}, BLOOD),
    "em_fantom": ("05_FantomTumor.jpeg", {"n_tumor": 2, "n_healthy": 1}, {"tumor": 2, "healthy": 1}),
    "cat_organ": ("09_KediOrgan.jpg", {"n_organs": 10}, dict.fromkeys(ORGANS, 1)),
    "kidney_ct": ("07a_BobrekCT_tas.jpg", {"n_detections": 3, "class_counts": {**STONE, "Kidney Cyst": 0}}, STONE),
}
#: kök görüntüsü zaten yazısız olan uçlar (yanıta ikinci görüntü eklenmez)
ROOT_IS_PLAIN = {"segmentation", "reticulocytes"}


def _decode(b64: str) -> np.ndarray:
    return cv2.imdecode(np.frombuffer(base64.b64decode(b64), np.uint8), cv2.IMREAD_COLOR)


@pytest.fixture(scope="module")
def clients():
    from fastapi.testclient import TestClient
    from golden.artifact import atla, eser_var_mi

    if not eser_var_mi(*MODELS) or not all((INPUTS / g).is_file() for g, _, _ in BEFORE.values()):
        atla("görüntü analizi ağırlıkları ya da test girdileri yok")
    capraz.paket_yoksa_atla("ultralytics")
    import pemf_ai_service.app as svc
    from pemf_backend.ai.model_downloader import find_installed_model
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(air, "ai_service_enabled", lambda: False)
        mp.setitem(api_server.app.dependency_overrides, air.require_research, lambda: None)
        mp.setattr(svc.predictors, "MODELS_DIR", str(find_installed_model(SEGMENTATION_MODEL)).split("ai_hub")[0])
        mp.setattr(svc.predictors, "_cache", {})
        yield {
            "embedded": (TestClient(api_server.app, client=("127.0.0.1", 51234)), "/api/ai/vision/"),
            "service": (TestClient(svc.app), "/infer/"),
        }


@pytest.mark.parametrize("side", ["embedded", "service"])
@pytest.mark.parametrize("endpoint", list(BEFORE))
def test_findings_are_numbered_and_old_numbers_do_not_change(clients, endpoint, side):
    name, old_fields, per_class = BEFORE[endpoint]
    client, prefix = clients[side]
    source = (INPUTS / name).read_bytes()
    r = client.post(prefix + endpoint, files={"file": (name, source, "image/jpeg")})
    assert r.status_code == 200, r.text[:300]
    j = r.json()
    assert {k: j[k] for k in old_fields} == old_fields

    block = j["image_findings"]
    items = block["items"]
    assert Counter(i["class_key"] for i in items) == per_class
    assert [i["no"] for i in items] == list(range(1, len(items) + 1))
    assert (block["image_base64"] is None) == (endpoint in ROOT_IS_PLAIN)
    root = _decode(j["image_base64"])
    plain = root if block["image_base64"] is None else _decode(block["image_base64"])
    height, width = plain.shape[:2]
    assert (block["image_w"], block["image_h"]) == (width, height)
    for i in items:
        x, y = i["center"]
        assert 0 <= x < width and 0 <= y < height, i
        assert (i["box"] is None) == (endpoint == "cat_organ")
        if i["box"]:
            x1, y1, x2, y2 = i["box"]
            assert 0 <= x1 <= x <= x2 <= width and 0 <= y1 <= y <= y2 <= height, i
        assert (i["confidence"] is None) if endpoint == "em_fantom" else 0 < i["confidence"] <= 1

    if endpoint not in ROOT_IS_PLAIN:  # yazısız = girdinin kendisi (yalnız küçültme + JPEG)
        original = cv2.imdecode(np.frombuffer(source, np.uint8), cv2.IMREAD_COLOR)
        original = cv2.resize(original, (width, height), interpolation=cv2.INTER_AREA)
        assert float(np.abs(original.astype(int) - plain.astype(int)).mean()) < 3.0
    if endpoint == "cat_organ":  # çizili görüntünün işareti tam o noktada: listedeki konum ile çizim AYNI yeri gösterir
        assert root.shape == plain.shape
        difference = np.abs(root.astype(int) - plain.astype(int)).max(axis=2)
        for i in items:
            x, y = (int(round(v)) for v in i["center"])
            assert difference[max(0, y - 3) : y + 4, max(0, x - 3) : x + 4].max() > 60, i
        assert [i["class_key"] for i in items] == [o["name"] for o in j["organs"]]
    if endpoint == "em_fantom":
        scale = width / cv2.imdecode(np.frombuffer(source, np.uint8), cv2.IMREAD_COLOR).shape[1]
        expected = [t["centroid_px"] for t in j["tumor_regions"] + j["healthy_regions"]]
        assert [i["center"] for i in items] == [[pytest.approx(v * scale, abs=0.06) for v in c] for c in expected]
    if endpoint == "kidney_ct":
        assert [i["box"] for i in items] == [[round(v, 1) for v in d["bbox_xyxy"]] for d in j["detections"]]


@pytest.mark.parametrize("side", ["embedded", "service"])
def test_cat_not_found_gives_an_empty_list(monkeypatch, side):
    import pemf_ai_service.app as svc
    from fastapi.testclient import TestClient
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server

    def _no_cat(*_a, **_k):
        raise RuntimeError("segmentasyon: kedi tespit edilemedi")

    predictor = SimpleNamespace(predict=_no_cat, device="cpu")
    real = air._get_or_load_model
    monkeypatch.setattr(air, "_get_or_load_model", lambda ad, y: predictor if ad == "cat_organ" else real(ad, y))
    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(svc.predictors, "get", lambda ad: predictor)
    cat = (KOK / "backend/ai/src/pemf_ai/cat_landmark/results/00000005_020.jpg").read_bytes()
    client, url = {
        "embedded": (TestClient(api_server.app, client=("127.0.0.1", 51234)), "/api/ai/vision/cat_organ"),
        "service": (TestClient(svc.app), "/infer/cat_organ"),
    }[side]
    r = client.post(url, files={"file": ("k.jpg", cat, "image/jpeg")}, data={"bulunamadi_bilgi": "1"})
    assert r.status_code == 200, r.text[:300]
    j = r.json()
    size = {"image_w": j["image_w"], "image_h": j["image_h"]}
    assert j["image_findings"] == {"image_base64": None, **size, "items": []}


def test_no_phantom_found_points_at_the_root_image():
    def _never(_img):
        raise AssertionError("tespit yokken ikinci görüntü kodlanmaz")

    size = {"image_w": 800, "image_h": 600}
    assert image_findings.region_block(SimpleNamespace(success=False), {}, size, _never) == {
        "image_base64": None,
        **size,
        "items": [],
    }


def test_region_and_organ_positions_follow_the_shrunk_image():
    region = SimpleNamespace(bbox_px=(100, 200, 40, 20), centroid_px=(118.0, 211.0))
    result = SimpleNamespace(success=True, tumor_regions=[region], healthy_regions=[region])
    ctx = {"img_und": np.zeros((1000, 2000, 3), np.uint8)}
    b = image_findings.region_block(result, ctx, {}, lambda img: (b"jpeg", {"image_w": 1000, "image_h": 500}))
    assert (b["image_base64"], b["image_w"], b["image_h"]) == (base64.b64encode(b"jpeg").decode(), 1000, 500)
    assert b["items"][0] == {
        "no": 1,
        "class_key": "tumor",
        "confidence": None,
        "box": [50.0, 100.0, 70.0, 110.0],
        "center": [59.0, 105.5],
    }
    assert b["items"][1]["class_key"] == "healthy"
    organs = {
        "10": {"name": "b", "pixel_xy": [30.0, 40.0]},
        "2": {"name": "a", "pixel_xy": [10, 20], "reliability": 0.12345},
    }
    a, late = image_findings.organ_findings(organs, 0.5)  # numara sırası: "10" metin sırasıyla "2"den önce gelirdi
    assert a == {"class_key": "a", "confidence": 0.123, "box": None, "center": [5.0, 10.0]}
    assert late == {"class_key": "b", "confidence": None, "box": None, "center": [15.0, 20.0]}


def test_unknown_class_is_skipped_and_empty_result_is_an_empty_list():
    box = SimpleNamespace(conf=[0.87654], cls=[1], xyxy=[[10, 20, 30, 60]])
    other = SimpleNamespace(conf=[0.5], cls=[7], xyxy=[[0, 0, 1, 1]])
    results = [SimpleNamespace(boxes=None), SimpleNamespace(boxes=[box, other])]
    assert image_findings.yolo_findings(results, {1: "cell"}.get) == [
        {"class_key": "cell", "confidence": 0.877, "box": [10.0, 20.0, 30.0, 60.0], "center": [20.0, 40.0]}
    ]
    from pemf_ai.feline_reticulocytes import cell_boxes

    assert [f["class_key"] for f in cell_boxes.findings(results)] == [cell_boxes.CLASS_NAMES[1]]


def test_older_apps_do_not_store_the_new_field_in_history():
    """Eski istemci analiz geçmişine `isHeavyKey` ile süzerek yazar: yeni alan o süzgece TAKILMALI (kayıtta ikinci görüntü birikmez)."""
    source = (KOK / "frontend/ui/src/utils/aiDetail.ts").read_text(encoding="utf-8")
    pattern = re.search(r"isHeavyKey\(k: string\): boolean \{\s*return /(.+?)/i\.test\(k\);", source).group(1)
    assert re.search(pattern, "image_findings", re.I)

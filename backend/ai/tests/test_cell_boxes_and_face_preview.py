# -*- coding: utf-8 -*-
"""BG22: kan yayması görüntüsünde hücreyi örten İngilizce etiket yok, sınıf rengiyle ince çerçeve var. DS-12: yüz ağrısı sonucu puanın
verildiği yüzün önizlemesini taşır. İkisi de gömülü uçta ve GPU servisinde aynı."""

from __future__ import annotations

import base64
import tempfile
from types import SimpleNamespace

import cv2
import numpy as np
import pytest
from pemf_ai.cat_landmark.face_crop import MAX_SIDE, crop_face
from pemf_ai.feline_reticulocytes import cell_boxes
from pemf_ai_service import app as service
from pemf_backend.api import ai_router, api_server

H, W = 400, 600


class _Tensor:
    def __init__(self, a):
        self.a = np.asarray(a, dtype=float)

    def cpu(self):
        return self

    def numpy(self):
        return self.a


def _decode(b64: str) -> np.ndarray:
    return cv2.imdecode(np.frombuffer(base64.b64decode(b64), np.uint8), cv2.IMREAD_COLOR)


def _png(img) -> bytes:
    return cv2.imencode(".png", img)[1].tobytes()


@pytest.fixture(params=["router", "service"])
def call(request, monkeypatch, tmp_path):
    """`call(uç, model, img)` → yanıt; aynı sahte model iki yolda da koşar."""
    from fastapi.testclient import TestClient

    monkeypatch.setenv("PEMF_AI_DOMAIN_GUARD", "0")
    temp = tmp_path / "temp"
    temp.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(temp))

    def run(kind, model, img):
        if request.param == "router":
            monkeypatch.setattr(ai_router, "ai_service_enabled", lambda: False)
            monkeypatch.setattr(ai_router, "_models", {"retic": model, "landmark": model})
            app, url = api_server.app, f"/api/ai/vision/{kind}"
        else:
            monkeypatch.setattr(service.predictors, "get", lambda name: model)
            app, url = service.app, f"/infer/{kind}"
        r = TestClient(app).post(url, files={"file": ("a.png", _png(img), "image/png")})
        assert r.status_code == 200, r.text[:300]
        assert not [p for p in temp.rglob("*") if p.is_file()], "analiz görüntüsü geçici klasörde kaldı"
        return r.json()

    return run


BOXES = {0: (40, 40, 140, 140), 1: (200, 40, 300, 140), 2: (360, 40, 460, 140)}


class _Cells:
    """Motorun kendi çizimi (`save=True` / `plot`) çağrılırsa test düşer: etiketli görüntü oradan geliyordu."""

    def predict(self, *a, save=False, **k):
        assert not save
        boxes = [SimpleNamespace(cls=[c], conf=[0.9], xyxy=[_Tensor(b).a]) for c, b in BOXES.items()]
        extra = [SimpleNamespace(cls=[c], conf=[0.9], xyxy=[_Tensor((500, 200, 560, 260)).a]) for c in (7, -1)]

        class _Boxes(list):
            pass

        return [SimpleNamespace(boxes=_Boxes([*boxes, boxes[2], *extra]), plot=None)]


def test_boxes_have_the_class_color_and_leave_the_cell_visible(call):
    img = np.full((H, W, 3), 200, np.uint8)
    j = call("reticulocytes", _Cells(), img)
    assert j["counts"] == {"erythrocyte": 1, "punctate reticulocyte": 1, "aggregate reticulocyte": 2}
    assert j["class_colors"] == cell_boxes.CLASS_COLORS and len(set(j["class_colors"].values())) == 3
    out = _decode(j["image_base64"]).astype(int)
    assert out.shape == (H, W, 3) and (j["image_w"], j["image_h"]) == (W, H)
    for c, (x1, y1, x2, y2) in BOXES.items():
        color = cell_boxes.CLASS_COLORS[cell_boxes.CLASS_NAMES[c]]
        bgr = [int(color[i : i + 2], 16) for i in (5, 3, 1)]
        edge = out[(y1 + y2) // 2, x1 - 1 : x1 + 2]
        assert np.abs(edge - bgr).sum(axis=1).min() < 150, (c, edge)
        assert np.abs(out[y1 + 8 : y2 - 8, x1 + 8 : x2 - 8] - 200).max() < 25, "hücrenin üstüne yazı / renk bindi"
        assert np.abs(out[y1 - 30 : y1 - 8, x1:x2] - 200).max() < 25, "kutunun üstünde etiket var"
    assert np.abs(out[190:270, 490:570] - 200).max() < 25, "tanınmayan sınıf çizildi"


def test_a_picture_without_cells_comes_back_unchanged():
    img = np.random.default_rng(0).integers(0, 255, (20, 30, 3), np.uint8)
    out, counts = cell_boxes.draw_and_count(img, [SimpleNamespace(boxes=None)])
    assert (out == img).all() and out is not img and set(counts.values()) == {0}


class _Face:
    def __init__(self, box, points=48):
        rng = np.random.default_rng(3)
        x1, y1, x2, y2 = box
        xy = np.column_stack([rng.uniform(x1 + 2, x2 - 2, points), rng.uniform(y1 + 2, y2 - 2, points)])
        keypoints = SimpleNamespace(xy=[_Tensor(xy)], conf=None)
        self.result = SimpleNamespace(keypoints=keypoints, boxes=[SimpleNamespace(xyxy=[_Tensor(box)])])

    def predict(self, *a, **k):
        return [self.result]


def test_the_score_shows_which_face_it_belongs_to(call):
    img = np.zeros((H, W, 3), np.uint8)
    img[100:200, 300:400] = (0, 0, 220)  # puanlanan yüz kırmızı, öteki mavi
    img[100:200, 50:150] = (220, 0, 0)
    j = call("landmark", _Face((300, 100, 400, 200)), img)
    assert j["detected"] is True and 0 <= j["fgs_total"] <= 10
    face = _decode(j["face_image_base64"]).astype(int)
    assert face.shape[:2] == (124, 124), "yüz kutusu + %12 pay"
    assert face[62, 62, 2] > 180 and face[..., 0].max() < 60, "önizleme başka yüzü gösteriyor"
    assert face[14:110, 14:110, 1].max() < 60, "önizlemenin üstünde nokta var"


def test_no_face_means_no_preview(call):
    model = SimpleNamespace(predict=lambda *a, **k: [])
    j = call("landmark", model, np.zeros((H, W, 3), np.uint8))
    assert j["detected"] is False and j["face_image_base64"] is None


def test_the_preview_stays_inside_the_picture_and_small():
    img = np.zeros((2000, 3000, 3), np.uint8)
    assert max(crop_face(img, (0, 0, 3000, 1500)).shape) == MAX_SIDE
    assert crop_face(img, (2900, 1900, 3100, 2100)).shape[:2] == (124, 124)
    assert crop_face(img, (10, 10, 60, 60)).shape[:2] == (62, 62)
    crop = crop_face(img, (10, 10, 60, 60))
    crop[:] = 255
    assert img.max() == 0, "önizleme asıl görüntüyle aynı belleği paylaşıyor"


@pytest.mark.parametrize("box", [(5000, 10, 5100, 60), (float("nan"), 0, 10, 10), (20, 20, 20, 60), (20, 90, 60, 90)])
def test_a_broken_box_gives_no_preview(box):
    assert crop_face(np.zeros((100, 100, 3), np.uint8), box) is None

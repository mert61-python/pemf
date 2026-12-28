# -*- coding: utf-8 -*-
"""BG71: «Yara yönü» görüntüdeki yarayla uyuşmuyorsa sonuç bunu söyler. BG65: A1 köşesini kullanıcı seçtiyse "VARSAYIM" yazılmaz.

Eşikler gerçek modelin 0. ve 24. saat maskelerinden (28-12): yara kuşağının içi / dışı hücre oranı doğru yönde 0,33 ve 0,54, yanlış yönde
1,04 ve 0,91; yarasız dokuda 0,73–1,24."""

from __future__ import annotations

import base64

import numpy as np
import pytest
from pemf_ai.cv_common import pemf_gate
from pemf_ai.inference_scratch_assay import inference_scratch_assay as m

from pemf_testkit import kok


def _tissue(inside: float, outside: float, *, vertical: bool = True, shape=(600, 800)) -> np.ndarray:
    """Ortadaki kuşakta (genişliğin %30'u) `inside`, dışında `outside` yoğunlukta hücre."""
    rng = np.random.default_rng(7)
    h, w = shape if vertical else shape[::-1]
    density = np.full((h, w), outside)
    density[:, int(0.35 * w) : int(0.65 * w)] = inside
    mask = (rng.random((h, w)) < density).astype(np.uint8)
    return mask if vertical else mask.T


@pytest.mark.parametrize("inside, outside", [(0.04, 0.13), (0.29, 0.55)], ids=["0. saat", "24. saat"])
@pytest.mark.parametrize("vertical", [True, False])
def test_the_wrong_direction_is_noticed_and_the_right_one_is_not(inside, outside, vertical):
    mask = _tissue(inside, outside, vertical=vertical)
    right, wrong = ("dikey", "yatay") if vertical else ("yatay", "dikey")
    assert m.yon_supheli(mask, wrong) is True
    assert m.yon_supheli(mask, right) is False


@pytest.mark.parametrize(
    "mask",
    [
        _tissue(0.5, 0.5),
        _tissue(0.40, 0.52),
        np.zeros((60, 80), np.uint8),
        np.ones((1, 1), np.uint8),
    ],
    ids=["yara kapanmış", "yarasız doku farkı", "hücre yok", "tek piksel"],
)
@pytest.mark.parametrize("direction", ["dikey", "yatay"])
def test_a_closed_or_unclear_wound_stays_silent(mask, direction):
    assert m.yon_supheli(mask, direction) is False


@pytest.mark.parametrize("gap, warns", [(0.10, False), (0.45, True)])
def test_a_small_difference_between_the_directions_is_not_enough(gap, warns):
    """İki yönde de ortası seyrek doku: obur yön eşiğin altında olsa da aradaki fark küçükse uyarı çıkmaz."""
    rng = np.random.default_rng(7)
    density = np.full((600, 800), 0.6)
    density[:, 280:520] *= 0.5
    density[210:390, :] *= 0.5 + gap
    mask = (rng.random(density.shape) < density).astype(np.uint8)
    assert m._kusak_orani(mask, True) < m.YON_SEYREK_ORANI and m._kusak_orani(mask, False) > m._kusak_orani(mask, True)
    assert m.yon_supheli(mask, "yatay") is warns


class _Predictor:
    device = "cpu"

    def __init__(self, mask):
        self.mask = mask

    def predict(self, path, *, compute_closure, pixel_mm, scratch_yonu):
        closure = m.compute_closure_metrics(self.mask, pixel_mm=pixel_mm, scratch_yonu=scratch_yonu)
        zero = dict.fromkeys(("coverage_ratio", "cell_area_mean", "cell_area_median", "score_mean", "score_min"), 0.5)
        n = int(self.mask.any())
        return {**zero, "n_cells": n, "image_shape": list(self.mask.shape), "closure": closure, "_binary": self.mask}

    def seg_gorselleri(self, path, res):
        rgb = np.zeros((*self.mask.shape, 3), np.uint8)
        return rgb, rgb


@pytest.fixture
def analyze(monkeypatch):
    """Gerçek uç → gerçek `scratch_analiz`; yalnız model sahte."""
    from fastapi.testclient import TestClient
    from pemf_backend.api import ai_router, api_server

    image = kok() / "backend" / "ai" / "tests" / "xai_data" / "wound_0H_crop_640x600.png"
    payload = base64.b64encode(image.read_bytes()).decode()
    monkeypatch.setattr(ai_router, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(ai_router, "_scratch_kullanildi", lambda: None)
    api_server.app.dependency_overrides[ai_router.require_research] = lambda: None

    def run(mask, direction, lang="tr"):
        monkeypatch.setattr(m, "_PREDICTOR_CACHE", {"cpn": _Predictor(mask)})
        r = TestClient(api_server.app).post(
            "/api/ai/vision/scratch",
            data={"image_base64": payload, "scratch_yonu": direction},
            headers={"X-PEMF-Dil": lang},
        )
        assert r.status_code == 200, r.text[:300]
        return r.json()

    yield run
    api_server.app.dependency_overrides.pop(ai_router.require_research, None)


def test_the_result_says_the_direction_looks_wrong(analyze):
    wound = _tissue(0.04, 0.13)
    tr, en = analyze(wound, "yatay"), analyze(wound, "yatay", "en")
    assert tr["yon_supheli"] is True and tr["closure"]["closure_pct"] > 0
    assert tr["closure_uyari"].startswith("Yara, seçilen yönde görünmüyor: 'Yara yönü' ayarını değiştirip")
    assert en["closure_uyari"].startswith("No wound is visible in the selected direction")
    right = analyze(wound, "dikey")
    assert "closure_uyari" not in right and "yon_supheli" not in right


def test_the_no_cell_message_is_readable_in_both_languages(analyze):
    empty = np.zeros((60, 80), np.uint8)
    assert analyze(empty, "dikey")["uyari"] == "Hücre bulunamadı. Görüntüyü ve objektif seçimini kontrol edin."
    assert analyze(empty, "dikey", "en")["uyari"].startswith("No cells were found.")


def test_the_service_without_a_catalog_says_the_same_in_turkish(monkeypatch, tmp_path):
    import cv2
    from pemf_backend.common import translate as ceviri

    path = tmp_path / "a.png"
    cv2.imwrite(str(path), np.full((64, 80, 3), 120, np.uint8))
    monkeypatch.setattr(m, "_PREDICTOR_CACHE", {"cpn": _Predictor(_tissue(0.04, 0.13))})
    assert m.scratch_analiz(str(path), scratch_yonu="yatay")["closure_uyari"] == ceviri.t(
        "ai.scratch.yonSupheli", dil="tr"
    )


@pytest.mark.parametrize("chosen, assumed", [(True, False), (False, True), (None, True)])
def test_a_chosen_corner_is_not_reported_as_an_assumption(chosen, assumed):
    plate = {"plate_type": "24"} | ({} if chosen is None else {"a1_secildi": chosen})
    codes = [v["kod"] for v in pemf_gate.varsayimlar({"plate": plate, "classification": {}}, model="petri")]
    assert ("a1_kosesi" in codes) is assumed and "kanser_esikleri" in codes


@pytest.mark.parametrize(
    "chosen, expected", [("br", True), ("TL", True), (None, False), ("auto", False), ("tr", False)]
)
def test_the_pipeline_marks_only_a_corner_that_was_really_used(monkeypatch, chosen, expected):
    """Yatay plakada "tr" mümkün değil: ızgara varsayılana döner → kullanıcının seçimi kullanılmamıştır, varsayım satırı kalır."""
    from pemf_ai.inference_petri_dish.petri_cv_v2 import pipeline, plate_grid

    def detect(img, plate_type, *, a1_corner, **_):
        corner, _warning = plate_grid.resolve_a1_corner(True, a1_corner)
        return plate_grid.PlateGridResult(True, a1_corner=corner)

    monkeypatch.setattr(pipeline, "detect_plate_wells", detect)
    monkeypatch.setattr(
        pipeline, "PetriYoloDetector", lambda **_: object()
    )  # model dosyası gerekmez: ızgara yolu ölçülür
    line = pipeline.PetriCvPipeline(None, yolo_device="cpu", plate_type=24, a1_corner=chosen)
    result, _ctx = line.process_image(np.full((480, 640, 3), 120, np.uint8))
    assert result.plate["a1_secildi"] is expected

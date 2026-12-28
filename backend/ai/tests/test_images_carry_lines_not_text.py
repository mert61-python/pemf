# -*- coding: utf-8 -*-
"""2.4.4 tasarım s. 59 / 107 — sunucunun çizdiği sonuç görüntüleri: segmentasyon yalnız SINIR ÇİZGİSİ (iç doldurulmaz, sınır hayvanın
üstünde), Yara Kapanma görüntülerinde YAZI yok (sayılar sonuç panelinde, ekran dilinde).

ÖLÇÜLEN hata (2.4.3): maske kenar payı geri alınmadan fotoğrafa esnetiliyordu → kare olmayan fotoğrafta boya hayvanın yanına düşüyordu;
Kapanma / Analiz görüntülerinin üstünde "ROI closure", "Total cells" gibi İngilizce ölçüler yazılıydı.
"""

from __future__ import annotations

import base64
from types import SimpleNamespace

import numpy as np
import pytest

from pemf_testkit import cross as capraz

cv2 = capraz.paket_yoksa_atla("cv2")

GRAY = 100
PHOTO_H, PHOTO_W = 360, 270  # dikey fotoğraf → 640 × 640 model girdisinde iki yanda 80 px kenar payı
X1, Y1, X2, Y2 = 60, 100, 120, 200  # hayvan (fotoğraf pikseli)


class _Tensor:
    def __init__(self, a):
        self.a = a

    def cpu(self):
        return self

    def numpy(self):
        return self.a


class _Masks:
    def __init__(self, *masks):
        self.data = [_Tensor(m) for m in masks]

    def __len__(self):
        return len(self.data)


def _model_mask() -> np.ndarray:
    scale = 640 / PHOTO_H
    left = (640 - PHOTO_W * scale) / 2
    m = np.zeros((640, 640), dtype=np.float32)
    m[round(Y1 * scale) : round(Y2 * scale), round(left + X1 * scale) : round(left + X2 * scale)] = 1.0
    return m


def _seg_model():
    box = SimpleNamespace(cls=[0], conf=[0.9], xyxy=[[X1, Y1, X2, Y2]])
    return SimpleNamespace(predict=lambda **_k: [SimpleNamespace(boxes=[box], masks=_Masks(_model_mask()))])


def _assert_outline_only(img: np.ndarray):
    assert img.shape[:2] == (PHOTO_H, PHOTO_W)
    changed = np.abs(img.astype(int) - GRAY).max(axis=2) > 40
    ys, xs = np.where(changed)
    assert np.allclose([xs.min(), ys.min(), xs.max(), ys.max()], [X1, Y1, X2, Y2], atol=3), (
        "sınır hayvanın üstünde değil"
    )
    assert not changed[Y1 + 8 : Y2 - 8, X1 + 8 : X2 - 8].any(), "sınırın içi boyanmış"
    b, g, r = (int(v) for v in img[(Y1 + Y2) // 2, X1])  # kenar ortası: uygulamanın sarı vurgusu
    assert r > 200 and 150 < g < 235 and b < 130, (b, g, r)


@pytest.mark.parametrize("side", ["embedded", "service"])
def test_segmentation_draws_only_the_outline_on_the_animal(monkeypatch, side):
    import pemf_ai_service.app as svc
    from fastapi.testclient import TestClient
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server

    monkeypatch.setenv("PEMF_AI_DOMAIN_GUARD", "0")
    if side == "embedded":
        monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
        monkeypatch.setattr(air, "_models", {"seg": _seg_model()})
        client, path = TestClient(api_server.app, client=("127.0.0.1", 51235)), "/api/ai/vision/segmentation"
    else:
        monkeypatch.setattr(svc.predictors, "_cache", {"segmentation": _seg_model()})
        client, path = TestClient(svc.app), "/infer/segmentation"
    rng = np.random.default_rng(3).integers(-3, 4, (PHOTO_H, PHOTO_W, 1))  # düz gri JPEG 200 baytın altına iner
    ok, buf = cv2.imencode(".jpg", (GRAY + np.repeat(rng, 3, axis=2)).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95])
    assert ok
    r = client.post(path, files={"file": ("kedi.jpg", buf.tobytes(), "image/jpeg")})
    assert r.status_code == 200, r.text[:300]
    j = r.json()
    _assert_outline_only(cv2.imdecode(np.frombuffer(base64.b64decode(j["image_base64"]), np.uint8), cv2.IMREAD_COLOR))
    assert j["cat_count"] == 1
    assert j["image_findings"]["items"][0]["box"] == [X1, Y1, X2, Y2]


def test_no_mask_leaves_the_photo_as_it_is():
    from pemf_ai.cv_common import mask_outline

    photo = np.full((20, 30, 3), GRAY, dtype=np.uint8)
    assert mask_outline.ciz(photo, None) is photo
    assert mask_outline.ciz(photo, _Masks()) is photo


def test_outline_does_not_touch_the_source_photo_and_grows_with_it():
    """Girdi dizisi değişmez; 1920 px'lik fotoğrafta çizgi küçültülünce kaybolmasın diye kalınlaşır."""
    from pemf_ai.cv_common import mask_outline

    widths = []
    for side in (320, 1920):
        photo = np.full((side, side, 3), GRAY, dtype=np.uint8)
        mask = np.zeros((640, 640), dtype=np.float32)
        mask[160:480, 160:480] = 1.0
        out = mask_outline.ciz(photo, _Masks(mask))
        assert (photo == GRAY).all()
        widths.append(int((out[side // 2, : side // 2] != GRAY).any(axis=1).sum()))
    assert widths[0] <= 6 and widths[1] >= widths[0] + 3, widths


@pytest.mark.parametrize("upright", [True, False])
def test_wound_images_carry_no_text(upright):
    """Yara boyunca her satır (sütun) aynıdır; yazı olsaydı satırlar birbirinden ayrılırdı. Çizgi ve işaret satırları dışarıda."""
    from pemf_ai.inference_scratch_assay import inference_scratch_assay as m

    binary = np.full((400, 1600), 255, dtype=np.uint8)
    binary[:, 780:820] = 0
    if not upright:
        binary = binary.T.copy()
    metrics = m.compute_closure_metrics(binary, scratch_yonu="dikey" if upright else "yatay")
    analysis, closure = m.draw_analysis(binary, dikey_kusak=upright), m.draw_closure(binary, metrics=metrics)
    if not upright:
        analysis, closure = analysis.transpose(1, 0, 2), closure.transpose(1, 0, 2)
    assert (analysis[12:] == analysis[200]).all(), (
        "Analiz görüntüsünde yazı var"
    )  # ilk 11 satır: sarı yakın hücre işareti
    lines = {metrics["max_gap_hat"], metrics["mean_gap_hat"]}
    rows = [y for y in range(400) if all(abs(y - line) > 3 for line in lines)]
    assert len(rows) > 380 and (closure[rows] == closure[rows[-1]]).all(), "Kapanma görüntüsünde yazı var"

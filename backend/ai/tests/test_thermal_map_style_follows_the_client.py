# -*- coding: utf-8 -*-
"""DA-19 #3 · B-G5AI-4 (2.4.4) — termal haritanın çizimi istemcinin ANLATABİLDİĞİ biçimdedir.

ÖLÇÜLEN: sunucu haritayı her istemciye koşulsuz camgöbeği kontur çiziyordu; 2.4.2 telefonu altına "kırmızı = bu karara güçlü katkı" yazar
→ açıklama görüntüyle çelişir. SÖZLEŞME: `xai_gosterim=kontur` isteyen istemciye kontur, istemeyene eski renkli karışım; GPU servisi aynı.
"""

from __future__ import annotations

import base64

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from pemf_testkit import kok

PATIENT = kok() / "backend" / "ai" / "tests" / "xai_veri" / "termal_hasta_03b_224.png"
UI = kok() / "frontend" / "ui" / "src" / "screens" / "AiHubScreen.tsx"


@pytest.fixture(autouse=True)
def _fake_map(monkeypatch):
    import pemf_ai.cat_thermal.inference_cat_thermal as ict

    yy, xx = np.mgrid[0:224, 0:224].astype(np.float32)
    heat = np.exp(-(((yy - 112) ** 2 + (xx - 112) ** 2) / (2 * 37.0**2)))
    grey = np.full((224, 224, 3), 100, np.uint8)
    monkeypatch.setattr(ict, "termal_cam_haritasi", lambda *a, **k: (grey, heat, "Sick"))
    monkeypatch.delenv("PEMF_AI_DOMAIN_GUARD", raising=False)


class _Model:
    session = type("S", (), {"get_providers": lambda self: ["CPUExecutionProvider"]})()

    def predict(self, path, threshold=0.5):
        return {"label": "Sick", "confidence": 0.9, "prob_sick": 0.9}


def _router(monkeypatch, data) -> dict:
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(air, "_get_or_load_model", lambda name, loader: _Model())
    body = {"image_base64": base64.b64encode(PATIENT.read_bytes()).decode(), "explain": "true", **data}
    return TestClient(apis.app, client=("127.0.0.1", 51234)).post("/api/ai/vision/thermal", data=body).json()


def _service(monkeypatch, data) -> dict:
    from pemf_ai_service import app as svc

    monkeypatch.setattr(svc.predictors, "get", lambda name: _Model())
    files = {"file": ("k.png", PATIENT.read_bytes(), "image/png")}
    return TestClient(svc.app).post("/infer/thermal", files=files, data={"explain": "true", **data}).json()


def _corner_is_untouched(body) -> bool:
    """Kontur görüntüyü karıştırmaz (köşe gri kalır); renkli karışımda haritanın sıfır bölgesi maviye döner."""
    raw = np.frombuffer(base64.b64decode(body["xai_image_base64"]), np.uint8)
    return bool(np.abs(cv2.imdecode(raw, 1)[0:20, 0:20].astype(int) - 100).max() <= 8)


@pytest.mark.parametrize("send", [_router, _service])
@pytest.mark.parametrize(
    "data, contour", [({}, False), ({"xai_gosterim": "kontur"}, True), ({"xai_gosterim": "yeni-bicim"}, False)]
)
def test_the_map_matches_what_the_client_can_explain(monkeypatch, send, data, contour):
    body = send(monkeypatch, data)
    assert _corner_is_untouched(body) is contour, body.get("xai_error")
    assert body["xai_gosterim"] == ("kontur" if contour else None)
    assert body["xai_hedef"] == "Sick"


def test_the_choice_reaches_the_gpu_service(monkeypatch):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    sent = {}

    async def _forward(name, *, file, image_base64, data):
        sent.update(data)
        return {"status": "success"}

    monkeypatch.setattr(air, "ai_service_enabled", lambda: True)
    monkeypatch.setattr(air, "_kapili_devret", _forward)
    body = {"image_base64": "eA==", "explain": "true", "xai_gosterim": "kontur"}
    r = TestClient(apis.app, client=("127.0.0.1", 51234)).post("/api/ai/vision/thermal", data=body)
    assert r.status_code == 200 and sent["xai_gosterim"] == "kontur", (r.text, sent)


@pytest.mark.xfail(strict=True, reason="ARAYÜZ KALANI (DS2): termal isteği xai_gosterim=kontur göndermeli")
def test_our_own_screen_asks_for_the_contour():
    assert 'append("xai_gosterim", "kontur")' in UI.read_text(encoding="utf-8")

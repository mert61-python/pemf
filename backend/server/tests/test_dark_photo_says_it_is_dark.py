# -*- coding: utf-8 -*-
"""2.4.5 #20: karanlık fotoğrafa "gri tonlamalı tıbbi görüntü (CT / röntgen)" denmez; neden "çok karanlık"tır.

🔴 Karanlıkta kanal farkı 12'nin altına iner → her fotoğraf "gri" sayılıyor, kullanıcıya röntgen yükledin deniyordu. ÖLÇÜLDÜ (30-12, depo ve
model test görüntüleri; en parlak %1'in alt sınırı): karartılınca gri sayılan fotoğraflar 5–135, gerçek CT kesitleri 216–238 (ortalamaları
18–23: ortalama ayıramaz). ÖLÇÜT: ayrı metin + `X-PEMF-Neden: goruntu_karanlik`; gerçek gri görüntü tür uyuşmazlığı (`goruntu_turu`) kalır."""

from __future__ import annotations

import base64

import cv2
import numpy as np
import pytest
from fastapi import HTTPException

from pemf_testkit import kok

TR = "Fotoğraf çok karanlık — ışığı açıp yeniden çekin."
DATA = kok() / "backend/ai/tests"
CABIN = DATA / "fixtures/ka/05_plate_mid_N__a_auto_4.jpg"


def read(path) -> np.ndarray:
    return cv2.imdecode(np.fromfile(str(path), np.uint8), cv2.IMREAD_COLOR)


def dark_cabin(k: float = 0.3) -> np.ndarray:
    return (read(CABIN) * k).astype(np.uint8)


def ct_slice() -> np.ndarray:
    """Karanlık zeminde parlak kemik: ortalaması karanlık fotoğraf gibi, en parlak yeri değil."""
    g = np.full((400, 400), 8, np.uint8)
    cv2.ellipse(g, (200, 200), (120, 90), 0, 0, 360, 60, -1)
    cv2.circle(g, (200, 250), 24, 230, -1)
    assert g.mean() < 40
    return cv2.cvtColor(g, cv2.COLOR_GRAY2BGR)


def refusal(img, label, lang="tr"):
    from pemf_backend.api import ai_router as air
    from pemf_backend.common import translate as ceviri

    ok, buf = cv2.imencode(".png", img)
    assert ok
    token = ceviri.istek_dili_var.set(lang)
    try:
        with pytest.raises(HTTPException) as e:
            air._gorsel_coz(buf.tobytes(), label)
    finally:
        ceviri.istek_dili_var.reset(token)
    return e.value.status_code, (e.value.headers or {}).get("X-PEMF-Neden"), e.value.detail


@pytest.mark.parametrize("label", ["landmark", "segmentation", "cat_organ", "em_fantom", "histopath"])
@pytest.mark.parametrize("k", [0.3, 0.05])
def test_CRITICAL_a_dark_photo_is_called_dark_not_a_medical_image(label, k):
    assert refusal(dark_cabin(k), label) == (422, "goruntu_karanlik", TR)


def test_the_real_dark_cabin_photo_and_the_english_text():
    img = read(DATA / "oracle/fk0_2026_12_03/dark.jpg")
    assert refusal(img, "em_fantom")[1:] == ("goruntu_karanlik", TR)
    en = refusal(img, "segmentation", "en")[2]
    assert "dark" in en and "medical" not in en


@pytest.mark.parametrize("label", ["landmark", "segmentation", "em_fantom", "histopath"])
def test_CRITICAL_a_real_grayscale_slice_is_still_a_type_mismatch(label):
    status, code, text = refusal(ct_slice(), label)
    assert (status, code) == (422, "goruntu_turu") and "gri tonlamalı tıbbi görüntü" in text


def test_a_low_exposure_slice_still_goes_to_the_ct_module_and_a_lit_photo_passes():
    from pemf_backend.ai import image_domain as dom

    dom.check((ct_slice() * 0.4).astype(np.uint8), "kidney_ct")  # CT ucu gri bekler: karanlık kesit reddedilmez
    dom.check(read(CABIN), "em_petri")
    dom.check(
        dark_cabin(0.4), "em_petri"
    )  # petri ucu gri kabul eder: loş plaka fotoğrafı baştan reddedilmez, boru hattı dener
    dom.check(
        cv2.cvtColor(np.full((64, 64), 200, np.uint8), cv2.COLOR_GRAY2BGR), "em_petri"
    )  # aydınlık gri plaka karesi


def test_the_guard_switch_still_turns_the_check_off(monkeypatch):
    from pemf_backend.ai import image_domain as dom

    with pytest.raises(dom.DomainMismatch):
        dom.check(dark_cabin(), "landmark")  # açıkken reddeder
    monkeypatch.setenv("PEMF_AI_DOMAIN_GUARD", "0")
    dom.check(dark_cabin(), "landmark")


def test_the_shared_message_is_the_catalog_text():
    """AI mikroservisi (katalogsuz) aynı Türkçeyi söyler."""
    from pemf_backend.ai import image_domain as dom

    with pytest.raises(dom.DomainMismatch) as e:
        dom.check(dark_cabin(), "landmark")
    assert e.value.user_message() == str(e.value) == TR


class _PetriPipeline:
    """Boru hattı "plaka değil" der (karanlıkta da böyle bitiyordu)."""

    def __init__(self, *_a, **_k):
        pass

    def process_image(self, _img):
        return type("R", (), {"error": "not_a_petri_plate", "success": False, "plausibility": {"kip": "plaka"}})(), {}


@pytest.mark.parametrize("remote", [False, True], ids=["embedded", "gpu"])
@pytest.mark.parametrize("as_file", [True, False], ids=["file", "base64"])
@pytest.mark.parametrize("k,code", [(0.3, "goruntu_karanlik"), (1.0, "goruntu_turu")])
def test_CRITICAL_a_plate_not_found_in_the_dark_is_not_called_a_wrong_photo(monkeypatch, remote, as_file, k, code):
    from fastapi.testclient import TestClient
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server as api

    async def _delegate(*_a, **_k):
        return {"error": "not_a_petri_plate", "plausibility": {"kip": "plaka"}}

    monkeypatch.setattr(air, "ai_service_enabled", lambda: remote)
    monkeypatch.setattr(air, "delegate_infer", _delegate)
    cache = {"cls": _PetriPipeline, "cfg": object(), "yolo_path": "x.onnx", "yolo": object()}
    monkeypatch.setattr(air, "_get_or_load_model", lambda *_a: cache)
    raw = cv2.imencode(".jpg", dark_cabin(k))[1].tobytes()
    body = {"files": {"file": ("p.jpg", raw, "image/jpeg")}} if as_file else {"data": {"image_base64": _b64(raw)}}
    r = TestClient(api.app).post("/api/ai/vision/em_petri", headers={"X-PEMF-Dil": "tr"}, **body)
    assert (r.status_code, r.headers.get("X-PEMF-Neden")) == (422, code), r.text[:200]
    assert (r.json()["detail"] == TR) is (code == "goruntu_karanlik")


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def test_the_endpoint_tells_the_reason(monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server as api

    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    b64 = _b64(cv2.imencode(".jpg", dark_cabin())[1].tobytes())
    r = TestClient(api.app).post(
        "/api/ai/vision/segmentation", data={"image_base64": b64}, headers={"X-PEMF-Dil": "tr"}
    )
    assert (r.status_code, r.headers.get("X-PEMF-Neden"), r.json()["detail"]) == (422, "goruntu_karanlik", TR)

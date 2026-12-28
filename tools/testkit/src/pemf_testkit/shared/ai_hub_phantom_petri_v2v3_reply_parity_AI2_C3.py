# -*- coding: utf-8 -*-
"""`test_ai_hub_phantom_petri_v2v3_reply_parity_AI2_C3` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import base64
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KAHIN = kok() / "backend" / "ai" / "tests" / "oracle" / "prof_cv_2026_10"
FANTOM = KAHIN / "phantom" / "WhatsApp Image 2026-10-02 at 19.40.11.jpeg"


def _b64(yol: Path) -> str:
    return base64.b64encode(yol.read_bytes()).decode()


@pytest.fixture(scope="module")
def onbellek():
    """Router'ın KENDİ yükleyicileriyle (v3 / v2) gerçek önbellek — gömülü uç ve servis aynı nesneleri kullanır."""
    from golden.artifact import atla, eser_var_mi

    # Y369: EM doz modelleri silindi — fantom klasik CV (ağırlıksız), petri yalnız YOLO ister.
    yollar = ("ai_hub/inference_petri_dish/yolo11m-seg.onnx",)
    if not eser_var_mi(*yollar):
        atla(f"fantom / petri ağırlıkları ürün çözücüsünde yok {list(yollar)}")
    capraz.paket_yoksa_atla("ultralytics")
    import pemf_backend.api.ai_router as air

    return {"em_fantom_cv": air._yukle_em_fantom_cv(), "em_petri_cv": air._yukle_em_petri_cv()}


@pytest.fixture()
def gomulu(onbellek, monkeypatch):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as api
    from fastapi.testclient import TestClient

    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(air, "_get_or_load_model", lambda ad, y: onbellek[ad])
    api.app.dependency_overrides[air.require_research] = lambda: None
    try:
        yield TestClient(api.app)
    finally:
        api.app.dependency_overrides.pop(air.require_research, None)


@pytest.fixture()
def servis(onbellek, monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_ai_service import app as svc

    harita = {"em_fantom": onbellek["em_fantom_cv"], "em_petri": onbellek["em_petri_cv"]}
    monkeypatch.setattr(svc.predictors, "get", lambda ad: harita[ad])
    return TestClient(svc.app)

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 (Y şeridi): yara kapanma ayrı yapay zekâ servisindeyken servisin iç iletisi («pixel_mm 0.00001-0.01 araliginda olmali …») kullanıcıya gitmez.

Yön, yöntem, ölçek ve görüntü türü servise gitmeden kullanıcının diliyle denetlenir; servis yine de 422 dönerse ekrana çevrilmiş genel ileti,
günlüğe servisin kendi sözü yazılır."""

from __future__ import annotations

import logging

import httpx
import pytest
from fastapi.testclient import TestClient

RAW = "pixel_mm 0.00001-0.01 araliginda olmali (mm/px): 0.5"


@pytest.fixture
def client(monkeypatch):
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server as api

    async def refused(name, **kw):
        response = httpx.Response(422, json={"error": RAW}, request=httpx.Request("POST", "http://ai/infer/scratch"))
        response.raise_for_status()

    monkeypatch.setattr(air, "ai_service_enabled", lambda: True)
    monkeypatch.setattr(air, "_kapili_devret", refused)
    return TestClient(api.app)


def analyse(client, lang, **form):
    data = {"image_base64": "x", **form}
    return client.post("/api/ai/vision/scratch", data=data, headers={"X-PEMF-Dil": lang, "X-PEMF-Profile": "research"})


@pytest.mark.parametrize("lang,text", [("tr", "Geçersiz parametre"), ("en", "Invalid parameter")])
def test_CRITICAL_the_inner_message_of_the_service_stays_in_the_log(client, caplog, lang, text):
    with caplog.at_level(logging.WARNING):
        r = analyse(client, lang)
    assert (r.status_code, r.json()["detail"]) == (422, text), r.text
    assert RAW in caplog.text


@pytest.mark.parametrize("lang,word", [("tr", "ölçe"), ("en", "scale")])
def test_out_of_range_scale_is_refused_before_the_service_in_the_users_language(client, lang, word):
    r = analyse(client, lang, pixel_mm="0.5")
    assert r.status_code == 422 and "pixel_mm" not in r.json()["detail"] and word in r.json()["detail"].lower(), r.text

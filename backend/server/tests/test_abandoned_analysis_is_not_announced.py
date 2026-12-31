# -*- coding: utf-8 -*-
"""DS-06 (2.4.4 · INC-D-82 DG-2) — istemcisi vazgeçen analiz için "Analiz hazır" haberi gitmez.

KUSUR: `_bitince_haber_ver` yalnız ucun dönmesine bakıyordu. İstemci 120 sn'de vazgeçince (ya da ekran kapanınca) sonuç kimseye teslim
edilmez, Geçmiş'e yazılmaz; ama zil ve bütün telefonlar "Analiz hazır" diyordu. Jeton yolu bu durumu zaten tanıyor
(`jeton._istemci_koptu_mu`); haber de aynı soruyu sorar. Bağlı istemcide davranış değişmez.
GERÇEK: üründeki `api_server.app` (üç `@app.middleware("http")` ile), ASGI katı; sahte yalnız `receive` ve GPU servisine devir.
"""

from __future__ import annotations

import asyncio
import inspect
from urllib.parse import urlencode

import pytest
from pemf_backend.api import ai_router as air

ROUTES = [
    ("/api/ai/vision/kidney_ct", "image_base64"),
    ("/api/ai/rna/kidney", "csv_base64"),
    ("/api/ai/vision/histopath", "image_base64"),
    ("/api/ai/vision/scratch", "image_base64"),
]


@pytest.fixture
def sent(monkeypatch):
    from pemf_backend.device import live_state

    async def _delegate(name, *_a, **_k):
        return {"status": "success", "name": name}

    out = []
    monkeypatch.setattr(air, "ai_service_enabled", lambda: True)
    monkeypatch.setattr(air, "delegate_infer", _delegate)
    monkeypatch.setattr(air, "_kapili_devret", _delegate)
    monkeypatch.setattr(live_state, "_ws_broadcast_sync", lambda m: out.append(m))
    monkeypatch.setattr(live_state, "_cihaz_son", {})
    return out


def _post(path: str, field: str, gone: bool) -> int:
    from pemf_backend.api import api_server

    body = urlencode({field: "UGFtdWs="}).encode()
    state = {"read": False}
    replies = []

    async def receive():
        if not state["read"]:
            state["read"] = True
            return {"type": "http.request", "body": body, "more_body": False}
        if gone:
            return {"type": "http.disconnect"}
        await asyncio.Event().wait()

    async def send(m):
        replies.append(m)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [
            (b"host", b"127.0.0.1"),
            (b"content-type", b"application/x-www-form-urlencoded"),
            (b"content-length", str(len(body)).encode()),
        ],
        "client": ("127.0.0.1", 50123),
        "server": ("127.0.0.1", 80),
    }
    asyncio.run(api_server.app(scope, receive, send))
    return next(m["status"] for m in replies if m["type"] == "http.response.start")


def _ready(sent) -> list:
    return [m["data"]["tur"] for m in sent if m.get("type") == "cihaz_bildirimi"]


@pytest.mark.parametrize(("path", "field"), ROUTES)
def test_no_ready_notice_when_the_client_is_gone(sent, path, field):
    assert _post(path, field, gone=True) == 200, "aparat: uç yine de başarıyla biter"
    assert _ready(sent) == [] and not [m for m in sent if m.get("type") == "notification"], sent


def test_the_answer_is_read_even_when_the_time_is_already_up(sent, monkeypatch):
    """Yüklü makinede yoklamanın 20 ms'si, «istemci gitti» yanıtı ara katmanlardan geçmeden dolabilir (CI'da bir kez oldu): yanıt yine okunur."""
    from pemf_backend.security import token as jeton

    monkeypatch.setattr(jeton, "_KOPMA_YOKLAMA_SN", 0)
    assert _post(*ROUTES[0], gone=True) == 200
    assert _ready(sent) == [], sent
    assert _post(*ROUTES[0], gone=False) == 200
    assert _ready(sent) == ["BLD-10"], "bağlı istemcide yoklama biter ve haber gider"


@pytest.mark.parametrize(("path", "field"), ROUTES)
def test_ready_notice_when_the_client_is_still_there(sent, path, field):
    assert _post(path, field, gone=False) == 200
    assert _ready(sent) == ["BLD-10"], sent


def test_endpoint_contract_is_unchanged_by_the_request_parameter():
    """Sarmalayıcının istek parametresi OpenAPI'ye sızmaz; uç doğrudan (isteksiz) çağrılınca bağlı sayılır."""
    from pemf_backend.api import api_server

    op = api_server.app.openapi()["paths"]["/api/ai/vision/scratch"]["post"]
    assert "istek" not in str(op.get("parameters", "")), op.get("parameters")
    assert {"file", "image_base64", "explain"} <= set(inspect.signature(air.analyze_scratch).parameters)


def test_direct_call_without_a_request_still_announces(sent):
    @air._bitince_haber_ver(lambda d: "Analiz hazır: X")
    async def _analysis():
        return {"status": "success"}

    assert asyncio.run(_analysis()) == {"status": "success"}
    assert _ready(sent) == ["BLD-10"]


def test_broken_disconnect_check_does_not_lose_the_result(sent, monkeypatch, caplog):
    from pemf_backend.security import token as jeton

    async def _boom(_r):
        raise RuntimeError("kopma sorulamadı")

    monkeypatch.setattr(jeton, "_istemci_koptu_mu", _boom)
    assert _post(*ROUTES[0], gone=False) == 200
    assert "analiz bildirimi" in caplog.text.lower()

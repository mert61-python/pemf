# -*- coding: utf-8 -*-
"""DS-02 (2.4.4 · INC-D-82 K-d70, INC-B-43 GUV-2) — görüntü çözme, modalite denetimi ve geçici dosya yazımı OLAY DÖNGÜSÜNÜ tutmaz.

KUSUR: `_decode_image` (base64, `cv2.imdecode`, `image_domain.check`) ve `_gecici_gorsel_yaz` (PNG kodlama) `async def` içinde doğrudan
koşuyordu. STOP kendi iş parçacığında gider ama HTTP ACİL DURDUR isteği işlenmeye başlamak için aynı döngüyü bekler: büyük görüntüde
yüzlerce ms (ölçü: `DENETIM/ZINCIR/d24/DS1/rapor.md`). Arayüz, yara modeli hazırlanırken aynı görüntüyü kendiliğinden yeniden yolluyor.
SÖZLEŞME: üç iş de döngünün iş parçacığı DIŞINDA koşar; istek dili (`ceviri`) ve hata kodları aynen kalır.
"""

from __future__ import annotations

import ast
import asyncio
import base64
import threading
import time

import cv2
import numpy as np
import pytest
from pemf_backend.api import ai_router as air
from pemf_backend.common.user_errors import NoMedia

import pemf_testkit

PNG = base64.b64encode(cv2.imencode(".png", np.full((32, 48, 3), 90, np.uint8))[1].tobytes()).decode()


def _run(make):
    """`make()` eşyordamını kendi döngüsünde koştur → (sonuç, döngünün iş parçacığı kimliği)."""

    async def _go():
        return await make(), threading.get_ident()

    return asyncio.run(_go())


class _Upload:
    """Arayüzün gönderdiği dosya alanı (`UploadFile`)."""

    async def read(self, n):
        return base64.b64decode(PNG)[:n]


@pytest.mark.parametrize("source", ["base64", "file"])
def test_decode_and_domain_check_run_off_the_loop_thread(monkeypatch, source):
    from pemf_backend.ai import image_domain

    seen = {}
    real = cv2.imdecode
    monkeypatch.setattr(air.cv2, "imdecode", lambda *a: seen.setdefault("decode", threading.get_ident()) and real(*a))
    monkeypatch.setattr(image_domain, "check", lambda img, label: seen.setdefault("check", threading.get_ident()))
    given = (None, PNG) if source == "base64" else (_Upload(), None)
    img, loop = _run(lambda: air._decode_image(*given, label="landmark"))
    assert img.shape == (32, 48, 3)
    assert set(seen) == {"decode", "check"} and loop not in seen.values(), (seen, loop)


def test_loop_keeps_ticking_while_a_slow_check_runs(monkeypatch):
    from pemf_backend.ai import image_domain

    monkeypatch.setattr(image_domain, "check", lambda img, label: time.sleep(0.6))

    async def _go():
        gaps, done = [], asyncio.Event()

        async def _tick():
            last = time.monotonic()
            while not done.is_set():
                await asyncio.sleep(0.01)
                now = time.monotonic()
                gaps.append(now - last)
                last = now

        t = asyncio.create_task(_tick())
        await air._decode_image(None, PNG, label="landmark")
        done.set()
        await t
        return gaps

    gaps = asyncio.run(_go())
    assert len(gaps) > 5 and max(gaps) < 0.45, f"döngü {max(gaps) * 1000:.0f} ms tutuldu ({len(gaps)} tur)"


def test_refusal_keeps_the_request_language(monkeypatch):
    from fastapi import HTTPException
    from pemf_backend.ai import image_domain
    from pemf_backend.common import translate as ceviri

    def _broken(img, label):
        raise RuntimeError("kapı bozuk")

    monkeypatch.setattr(image_domain, "check", _broken)
    texts = {}
    for lang in ("tr", "en"):
        token = ceviri.istek_dili_var.set(lang)
        try:
            with pytest.raises(HTTPException) as e:
                asyncio.run(air._decode_image(None, PNG, label="landmark"))
        finally:
            ceviri.istek_dili_var.reset(token)
        assert e.value.status_code == 422
        texts[lang] = e.value.detail
    assert texts["tr"] != texts["en"], texts


def test_wound_analysis_writes_its_temporary_image_off_the_loop_thread(monkeypatch):
    from pemf_ai.inference_scratch_assay import inference_scratch_assay as ipd

    seen = {}

    async def _decode(*a, **k):
        return np.zeros((8, 8, 3), np.uint8)

    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(air, "_decode_image", _decode)
    monkeypatch.setattr(air, "_gecici_gorsel_yaz", lambda p, i: seen.setdefault("write", threading.get_ident()))
    monkeypatch.setattr(air, "_scratch_kullanildi", lambda: None)
    monkeypatch.setattr(ipd, "scratch_analiz", lambda *a, **k: {"ok": 1})
    r, loop = _run(
        lambda: air.analyze_scratch(
            file=None,
            image_base64="x",
            scratch_yonu="dikey",
            pixel_mm=0.0016,
            explain=False,
            xai_method="hirescam",
            _res=None,
        )
    )
    assert r == {"status": "success", "ok": 1} and seen["write"] != loop, (r, seen, loop)


def test_no_async_function_writes_the_temporary_image_directly():
    """Yapı: `async def` gövdesinde `_gecici_gorsel_yaz(...)` doğrudan çağrılmaz (yalnız `asyncio.to_thread` ile)."""
    src = pemf_testkit.kok() / "backend" / "server" / "src" / "pemf_backend" / "api" / "ai_router.py"
    tree = ast.parse(src.read_text(encoding="utf-8"))
    direct, passed = [], 0

    def walk(node, in_async):
        nonlocal passed
        for c in ast.iter_child_nodes(node):
            inner = (
                True
                if isinstance(c, ast.AsyncFunctionDef)
                else False
                if isinstance(c, (ast.FunctionDef, ast.Lambda))
                else in_async
            )
            if isinstance(c, ast.Call) and in_async:
                if getattr(c.func, "id", "") == "_gecici_gorsel_yaz":
                    direct.append(c.lineno)
                passed += any(getattr(a, "id", "") == "_gecici_gorsel_yaz" for a in c.args)
            walk(c, inner)

    walk(tree, False)
    assert direct == [], f"olay döngüsünde PNG kodlama: satır {direct}"
    assert passed >= 7, passed


def test_a_request_without_an_image_is_refused():
    with pytest.raises(NoMedia, match="^image$"):
        asyncio.run(air._decode_image(None, None, label="landmark"))

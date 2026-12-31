# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5: `/api/health` kedi organ modellerinin program paketinden yüklenip yüklenmediğini başlatıcıya söyler (`cekirdekModelPakette`).

Başlatıcı `true` görünce eski sürümden kalan kopyaları (~209 MB) uygulama açıkken siler. Yanlış `true` çalışan modeli sildirir: yer okunamıyorsa
yanıt `false`. Alan yalnız bilgisayarın kendisine gider. Okuma süreçte bir kez yapılır (sağlık saniyede birkaç kez sorulur)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def ask(monkeypatch):
    from pemf_backend.ai import model_downloader as md
    from pemf_backend.api import api_server as api
    from pemf_backend.api import system_router as sr

    def _ask(answer, host="127.0.0.1", times=1):
        calls = []

        def read():
            calls.append(1)
            if isinstance(answer, Exception):
                raise answer
            return answer

        monkeypatch.setattr(md, "cekirdek_modeller_pakette", read)
        sr._cekirdek_modeller_pakette.cache_clear()
        client = TestClient(api.app, client=(host, 50000))
        fields = [client.get("/api/health").json()["cekirdekModelPakette"] for _ in range(times)]
        return fields, len(calls)

    yield _ask
    sr._cekirdek_modeller_pakette.cache_clear()


@pytest.mark.parametrize("answer,field", [(True, True), (False, False), (OSError("okunamadı"), False)])
def test_CRITICAL_the_launcher_hears_where_the_core_models_come_from(ask, answer, field):
    assert ask(answer, times=3) == ([field] * 3, 1)


def test_the_field_stays_on_the_computer(ask):
    assert ask(True, host="192.168.1.20") == ([None], 0)


def test_running_from_source_is_not_called_packaged():
    from pemf_backend.api import system_router as sr

    sr._cekirdek_modeller_pakette.cache_clear()
    assert sr._cekirdek_modeller_pakette() is False

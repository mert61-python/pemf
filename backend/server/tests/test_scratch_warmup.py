# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""YARA MODELİ (CPN) AÇILIŞTA ISITILMAZ — INC-D-21 (SHP-15 bellek kolu; sahip isteği 21-12).

GEÇMİŞ: 2026-08-27'de ilk analiz ~33 sn sürdüğü için model sunucu açılışında ısıtılmaya başlandı. 21-12 canlı ölçümü bunun bedelini
gösterdi: araştırma paketi kurulu her makinede program boştayken ~2,5 GB fazla bellek ayırıyordu — modül hiç açılmasa da.
KURAL: model yalnız Yara Kapanma modülü açılınca ısınır (`POST /api/ai/vision/scratch/isit`, INC-D-20), 15 dk kullanılmayınca bırakılır.
Isıtmanın kendisi ve bırakma: backend/server/tests/test_INCD20_wound_model_warms_on_open_freed_on_idle.py.
GERÇEK: sunucu açılışı (`api_server.app` lifespan) ve ısıtma ucu. SAHTE: yalnız modelin yüklenmesi (`isit`, 872 MB) ve torch kurulumu.
"""

from __future__ import annotations

import threading

import pytest
from fastapi.testclient import TestClient

from pemf_testkit.time_limit import DUZENEK_SN


@pytest.fixture()
def acilis(monkeypatch):
    import pemf_ai.inference_scratch_assay.inference_scratch_assay as ipd
    from pemf_backend.api import ai_router, api_server

    cagri: list[str] = []
    isindi = threading.Event()

    def _isit():
        cagri.append(threading.current_thread().name)
        isindi.set()

    # Eski anahtar AÇIK bile olsa açılış ısıtmaz (`tools/testkit/src/pemf_testkit/plugin.py` süitte 0 verir).
    monkeypatch.setenv("PEMF_SCRATCH_WARMUP", "1")
    monkeypatch.setattr(ipd, "isit", _isit)
    monkeypatch.setattr(ipd, "durum", lambda: "yok")
    monkeypatch.setattr(api_server, "_torch_isit", lambda: None)
    monkeypatch.setattr(ai_router, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(ai_router, "_yer_ac", lambda _m: None)  # makinenin o anki boş belleği ölçüye karışmasın
    monkeypatch.setattr(ai_router._scratch_bosta, "used", lambda: None)  # 15 dk'lık zamanlayıcı testte kurulmaz
    import importlib.util as iu

    gercek = iu.find_spec  # `cell` paketi kurulu makine (CI'da model dosyaları yok)
    monkeypatch.setattr(
        iu, "find_spec", lambda ad, *a, **k: object() if ad.endswith(".cell.cpn") else gercek(ad, *a, **k)
    )
    return api_server.app, cagri, isindi


def test_KRITIK_INCD21_acilis_yara_modelini_ISITMAZ_modul_acilinca_isinir(acilis):
    app, cagri, isindi = acilis
    with TestClient(app, client=("127.0.0.1", 51235)) as c:
        assert not isindi.wait(1.0), f"yara modeli açılışta ısıtıldı ({cagri}) — boşta ~2,5 GB bellek"
        assert not any(t.name == "scratch-warmup" for t in threading.enumerate())
        r = c.post("/api/ai/vision/scratch/isit", json={})  # KARŞIT KANIT: aynı süreçte modül ucu ısıtır
        assert r.status_code == 200 and r.json()["durum"] == "hazirlaniyor", r.text
        assert isindi.wait(DUZENEK_SN)
    assert cagri == ["scratch-isit"]

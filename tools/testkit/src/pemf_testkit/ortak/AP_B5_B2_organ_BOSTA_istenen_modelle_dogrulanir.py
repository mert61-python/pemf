# -*- coding: utf-8 -*-
"""`test_AP_B5_B2_organ_BOSTA_istenen_modelle_dogrulanir` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def ortam(monkeypatch):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    adlar = (
        "_ai_hedef_modeli",
        "_ai_organ_id",
        "_ai_loop_active",
        "_ai_hazirlik_active",
        "_ai_owner_client",
        "_ai_relocalize",
    )
    snap = {a: getattr(air, a) for a in adlar}
    snap_cache = dict(air._ai_organ_cache)
    with apis._session_lock:
        sess = dict(apis._active_session)
        apis._active_session.clear()
        apis._active_session.update({"is_active": False, "mode": "Sistem Hazır"})
    air._ai_hedef_modeli = "kedi"  # /ai/pro/stop sonrası
    air._ai_organ_id = 0
    air._ai_loop_active = False
    air._ai_hazirlik_active = False
    air._ai_owner_client = ""
    yield air, TestClient(apis.app)
    for a, v in snap.items():
        setattr(air, a, v)
    air._ai_organ_cache.clear()
    air._ai_organ_cache.update(snap_cache)
    with apis._session_lock:
        apis._active_session.clear()
        apis._active_session.update(sess)

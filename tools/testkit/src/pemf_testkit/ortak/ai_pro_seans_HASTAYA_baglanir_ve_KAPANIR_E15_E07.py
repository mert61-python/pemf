# -*- coding: utf-8 -*-
"""`test_ai_pro_seans_HASTAYA_baglanir_ve_KAPANIR_E15_E07` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest

U1 = "boncuk-kimlik-e15-01"


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_backend.security import operator_tokens

    from pemf_testkit import ai_pro_aparati as ap
    from pemf_testkit.kayitci_donanim import gercek_hc

    o = ap.kur(monkeypatch, tmp_path)
    o.kok = tmp_path / "gecmis"
    operator_tokens.temizle_hepsi()
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(o.api.state, "hardware", hc)
            o.hc = hc
            yield o
            o.c.post("/api/ai/pro/stop")
    finally:
        o.air._ai_loop_active = False
        o.geri()


def _taze_lokalizasyon(air, organ: int = 2):
    import time

    air._ai_organ_id = organ
    with air._ai_cache_lock:
        air._ai_organ_cache.update(
            {
                "x_mm": 1.0,
                "y_mm": 2.0,
                "z_mm": 3.0,
                "reliability": 0.9,
                "localized": True,
                "overlay_bgr": None,
                "at": time.time(),
                "organ_id": organ,
                "kedi_var": True,
                "guven_dokumu": None,
                "model": "kedi",
            }
        )


def _oner_onayla_baslat(o, oneri_ek: dict, baslat_ek: dict | None = None, baslik=None):
    _taze_lokalizasyon(o.air)
    r = o.c.post("/api/ai/pro/propose", json={"organ_id": 2, "duration_minutes": 5, **oneri_ek})
    assert r.status_code == 200, r.text[:300]
    pid = r.json()["proposalId"]
    r = o.c.post("/api/ai/pro/approve", json={"proposal_id": pid, "operator_email": "hekim@test.local"}, headers=baslik)
    assert r.status_code == 200, r.text[:300]
    r = o.c.post("/api/ai/pro/start", json={"proposal_id": pid, **(baslat_ek or {})}, headers=baslik)
    assert r.status_code == 200, r.text[:300]
    with o.api._session_lock:
        return o.api._active_session.get("db_session_id")

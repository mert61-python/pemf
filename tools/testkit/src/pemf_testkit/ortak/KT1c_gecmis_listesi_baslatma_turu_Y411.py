# -*- coding: utf-8 -*-
"""`test_KT1c_gecmis_listesi_baslatma_turu_Y411` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import time


def _yeni_seans(o, onceki, bekle_s: float = 3.0) -> int:
    t_son = time.monotonic() + bekle_s
    while time.monotonic() < t_son:
        sid = o.api._active_session.get("db_session_id")
        if sid and sid != onceki:
            return sid
        time.sleep(0.02)
    raise AssertionError("seans DB satırı açılmadı")


def _liste(o, **sorgu) -> dict:
    r = o.c.get("/api/history/", params={"limit": 50, **sorgu})
    assert r.status_code == 200, r.text[:300]
    return {s["id"]: s for s in r.json()}


def _kayit(db, mod: str, **parametreler) -> int:
    sid = db.start_session(treatment_mode=mod, patient_name="Pamuk")
    for ad, deger in parametreler.items():
        assert db.set_session_parameter(sid, ad, deger, "")
    return sid

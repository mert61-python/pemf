# -*- coding: utf-8 -*-
"""`test_ai_gecmisi_TUM_KLINIK_silme_kapsami_Y112` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

AYSE = "dr.ayse@klinik.com"
MEHMET = "dr.mehmet@klinik.com"
ORTAK = "klinik@ortak-giris.com"
TOKEN = {"X-API-Key": "DOGRU-TOKEN"}
TUNEL = {"cf-ray": "8a1b2c3d4e5f-IST", "cf-connecting-ip": "203.0.113.9", **TOKEN}
TUM = {"confirm": "DELETE_ALL", "all_operators": True}


@pytest.fixture
def o(tmp_path, monkeypatch):
    from pemf_backend.api import api_server as api
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.security import auth, operator_tokens

    tdb = TreatmentHistoryDB(tmp_path / "gecmis")
    monkeypatch.setattr(api, "_get_treatment_db", lambda: tdb)
    monkeypatch.setattr(auth, "check_token", lambda t: t == "DOGRU-TOKEN")
    cihaz = TestClient(api.app, client=("127.0.0.1", 52734))
    lan = TestClient(api.app, client=("192.168.1.92", 52735))
    tunel = TestClient(api.app, client=("127.0.0.1", 52736))

    def _sil():
        for op in cihaz.get("/api/operators").json().get("data", []):
            cihaz.post("/api/operators/remove", json={"email": op["email"]})

    operator_tokens.temizle_hepsi()
    _sil()
    try:
        yield type("O", (), {"tdb": tdb, "cihaz": cihaz, "lan": lan, "tunel": tunel})
    finally:
        operator_tokens.temizle_hepsi()
        _sil()
        tdb.close_connections()


def _iki_hekim(o):
    j = {}
    for e in (AYSE, MEHMET):
        r = o.cihaz.post("/api/operators/enroll", json={"email": e, "display_name": e, "pin": "123456"})
        assert r.status_code == 200, r.text[:200]
        j[e] = o.cihaz.post("/api/operators/verify", json={"email": e, "pin": "123456"}).json()["operator_token"]
    return j


def _tohum(o):
    for sahip, n in ((AYSE, 2), (MEHMET, 2), ("", 1), (None, 1), (ORTAK, 1)):
        for i in range(n):
            # benzersiz hasta/özet (tohum: A 2 · M 2 · boş 1 · NULL 1 · ortak 1 = 7)
            aid = o.tdb.add_ai_analysis(
                module_id="m",
                patient_name=f"P-{sahip}-{i}",
                result_summary=f"x-{sahip}-{i}",
                operator_email=sahip or "",
            )
            if sahip is None:
                with o.tdb._get_connection() as c:
                    c.execute("UPDATE ai_analyses SET operator_email = NULL WHERE id = ?", (aid,))
                    c.commit()


def _dagilim(o):
    with o.tdb._get_connection() as c:
        satir = c.execute("SELECT operator_email FROM ai_analyses").fetchall()
    d = {"A": 0, "M": 0, "S": 0, "O": 0}
    for (e,) in satir:
        e = (e or "").strip().lower()
        d["A" if e == AYSE else "M" if e == MEHMET else "O" if e == ORTAK else "S"] += 1
    return d


def _iz(o):
    return [
        (s["operator_email"], s["outcome"], s["item_count"], s["scope"], json.loads(s["detail"] or "{}").get("kapsam"))
        for s in o.tdb.denetim_oku(50, "ai_log.delete_all")
    ]

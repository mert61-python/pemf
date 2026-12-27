# -*- coding: utf-8 -*-
"""`test_silme_SAHIPSIZ_KIMLIKLI_her_hekim_her_yerden_Y104` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

AYSE = "dr.ayse@klinik.com"
MEHMET = "dr.mehmet@klinik.com"
ORTAK = "klinik@ortak-giris.com"  # operatörler kurulmadan önce paylaşılan giriş — cihazda KAYITLI DEĞİL
TUNEL_BASLIK = {"cf-ray": "8a1b2c3d4e5f-IST", "cf-connecting-ip": "203.0.113.9", "X-API-Key": "DOGRU-TOKEN"}


@pytest.fixture
def o(tmp_path, monkeypatch):
    from pemf_backend.api import api_server as api
    from pemf_backend.api import patient_router
    from pemf_backend.api.history_router import get_db
    from pemf_backend.database.patient_database import PatientDatabase
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.security import auth, operator_tokens

    hdb = PatientDatabase(str(tmp_path / "patients.db"))
    tdb = TreatmentHistoryDB(tmp_path / "gecmis")
    monkeypatch.setattr(patient_router, "get_patient_database", lambda: hdb)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: tdb)
    monkeypatch.setattr(auth, "check_token", lambda t: t == "DOGRU-TOKEN")
    api.app.dependency_overrides[get_db] = lambda: tdb
    yerel = TestClient(api.app, client=("127.0.0.1", 52634))
    lan = TestClient(api.app, client=("192.168.1.91", 52635))
    tunel = TestClient(api.app, client=("127.0.0.1", 52636))

    def _sil():
        for op in yerel.get("/api/operators").json().get("data", []):
            yerel.post("/api/operators/remove", json={"email": op["email"]})

    operator_tokens.temizle_hepsi()
    _sil()
    try:
        yield type("O", (), {"hdb": hdb, "tdb": tdb, "yerel": yerel, "lan": lan, "tunel": tunel, "tmp": tmp_path})
    finally:
        api.app.dependency_overrides.pop(get_db, None)
        operator_tokens.temizle_hepsi()
        _sil()
        tdb.close_connections()


def _iki_hekim(o):
    j = {}
    for e in (AYSE, MEHMET):
        r = o.yerel.post("/api/operators/enroll", json={"email": e, "display_name": e, "pin": "123456"})
        assert r.status_code == 200, r.text[:200]
        j[e] = o.yerel.post("/api/operators/verify", json={"email": e, "pin": "123456"}).json()["operator_token"]
    return j


def _b(jeton, yer="lan"):
    h = {"X-PEMF-Operator": jeton} if jeton else {}
    return {**h, **TUNEL_BASLIK} if yer == "tunel" else h


class _Hasta:
    ad = "hasta"
    iz_toplu, iz_tekil = "patient.delete_bulk", "patient.delete"

    @staticmethod
    def tohum(o, sahip, n=1):
        return [
            str(o.hdb.add_patient({"name": f"P-{sahip or 'sahipsiz'}-{i}", "species": "Kedi", "operator_email": sahip}))
            for i in range(n)
        ]

    @staticmethod
    def var_olan(o, kimlikler):
        with o.hdb._get_connection() as c:
            yer = ",".join("?" for _ in kimlikler)
            return c.execute(f"SELECT COUNT(*) FROM patients WHERE id IN ({yer})", list(kimlikler)).fetchone()[0]

    @staticmethod
    def toplu(o, istemci, kimlikler, basliklar):
        return istemci.post(
            "/api/patients/delete_bulk",
            json={"patient_ids": kimlikler, "confirm": "DELETE_SELECTED"},
            headers=basliklar,
        )

    @staticmethod
    def tekiller(o, istemci, k1, k2, basliklar):
        return [
            istemci.delete(f"/api/patients/{k1}", headers=basliklar),
            istemci.post(f"/api/patients/{k2}/delete", json={}, headers=basliklar),
        ]


class _Seans:
    ad = "seans"
    iz_toplu, iz_tekil = "history.delete_bulk", "history.delete"

    @staticmethod
    def tohum(o, sahip, n=1):
        return [
            int(o.tdb.start_session(treatment_mode="Manuel", patient_name=f"S-{i}", operator_email=sahip or None))
            for i in range(n)
        ]

    @staticmethod
    def var_olan(o, kimlikler):
        with o.tdb._get_connection() as c:
            yer = ",".join("?" for _ in kimlikler)
            return c.execute(
                f"SELECT COUNT(*) FROM treatment_sessions WHERE id IN ({yer})", list(kimlikler)
            ).fetchone()[0]

    @staticmethod
    def toplu(o, istemci, kimlikler, basliklar):
        return istemci.post(
            "/api/history/delete_bulk", json={"session_ids": kimlikler, "confirm": "DELETE_SELECTED"}, headers=basliklar
        )

    @staticmethod
    def tekiller(o, istemci, k1, k2, basliklar):
        return [
            istemci.delete(f"/api/history/{k1}", headers=basliklar),
            istemci.post("/api/history/delete", json={"session_id": k2}, headers=basliklar),
        ]


TURLER = pytest.mark.parametrize("t", [_Hasta, _Seans], ids=["hasta", "seans"])


def _iz(o, olay):
    return [(s["operator_email"], s["outcome"], s["item_count"]) for s in o.tdb.denetim_oku(200, olay)]

# -*- coding: utf-8 -*-
"""BG2 (2.4.4) — Geçmiş satırı hayvanın SAHİBİNİ taşır: aynı adlı iki hayvanın seansları listede ayırt edilir.

ÖLÇÜLEN: geçmiş sorgusu `patient_owner` parametresini okuyordu ama hiçbir başlatma yolu onu yazmıyordu → alan her satırda boştu
(yalnız `patient_owner_email` yazılıyordu). KAPI: gerçek uçlar + gerçek hasta DB'si + gerçek tedavi DB'si.
"""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_aparati as ap
from pemf_testkit.kayitci_donanim import gercek_hc


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_backend.database.patient_database import PatientDatabase

    o = ap.kur(monkeypatch, tmp_path)
    o.pdb = PatientDatabase(str(tmp_path / "patients.db"))
    monkeypatch.setattr(o.api, "get_patient_database", lambda *a, **k: o.pdb)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(o.api.state, "hardware", hc)
            yield o
            o.c.post("/api/session/stop", json={})
    finally:
        o.air._ai_loop_active = False
        o.geri()
        o.c.close()


def _manual(o, patient_id: str) -> int:
    body = {
        "mode": "Manuel", "frequency": 100, "intensity": 0, "duration_minutes": 5, "coil_ids": [1],
        "patient_id": patient_id, "patient_name": "Zeytin",
    }  # fmt: skip
    r = o.c.post("/api/session/start", json=body)
    assert r.status_code == 200, r.text[:300]
    sid = o.api._active_session["db_session_id"]
    assert o.c.post("/api/session/stop", json={}).status_code == 200
    return sid


def _ai(o, patient) -> int:
    from pemf_backend.device import estop_mandali

    o.api.start_ai_session(
        mode="AI Pro · Kedi Organ", duration_minutes=5, freq=100, duty=0.3, coil_ids=list(range(1, 8)),
        tur="ai_pro", onay_kimligi="t", hasta=patient, surus_nesli=estop_mandali.nesil(),
    )  # fmt: skip
    sid = o.api._active_session["db_session_id"]
    assert o.c.post("/api/session/stop", json={}).status_code == 200
    return sid


def _rows(o) -> dict:
    return {s["id"]: s["patient_owner"] for s in o.db.get_session_history()}


def test_two_animals_with_the_same_name_are_told_apart(o):
    first = o.pdb.add_patient({"name": "Zeytin", "owner": "Ayşe Deneme"})
    second = o.pdb.add_patient({"name": "Zeytin", "owner": "Murat Kaya", "owner_email": "m@ornek.com"})
    nobody = o.pdb.add_patient({"name": "Zeytin"})
    a, b, c = _manual(o, first), _manual(o, second), _manual(o, nobody)
    d, e = _ai(o, {"id": first, "name": "Zeytin"}), _ai(o, None)
    rows = _rows(o)
    assert (rows[a], rows[b], rows[c]) == ("Ayşe Deneme", "Murat Kaya", None), rows
    assert (rows[d], rows[e]) == ("Ayşe Deneme", None), rows
    assert "patient_owner" in o.db._PII_PARAM_NAMES, "sahip adı saklama süresinde maskelenmez"


def test_a_failing_write_never_blocks_the_session(o, monkeypatch):
    real = o.db.set_session_parameter

    def _patla(sid, name, value, unit=""):
        if name.startswith("patient_owner"):
            raise RuntimeError("yazılamadı")
        return real(sid, name, value, unit)

    monkeypatch.setattr(o.db, "set_session_parameter", _patla)
    pid = o.pdb.add_patient({"name": "Zeytin", "owner": "Ayşe Deneme", "owner_email": "a@ornek.com"})
    sid = _manual(o, pid)
    assert _rows(o)[sid] is None


def test_a_failing_email_write_does_not_lose_the_name(o, monkeypatch):
    real = o.db.set_session_parameter

    def _patla(sid, name, value, unit=""):
        if name == "patient_owner_email":
            raise RuntimeError("yazılamadı")
        return real(sid, name, value, unit)

    monkeypatch.setattr(o.db, "set_session_parameter", _patla)
    pid = o.pdb.add_patient({"name": "Zeytin", "owner": "Ayşe Deneme", "owner_email": "a@ornek.com"})
    sid = _manual(o, pid)
    assert _rows(o)[sid] == "Ayşe Deneme"

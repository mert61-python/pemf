# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Y856 (2.4.5 İNC GD-1): «Hesabı sil» penceresi kalan kayıtların «Hastalar» ve «Geçmiş» ekranlarından silineceğini söyler. Sözün «Geçmiş» yarısı
gerçek sunucuda ölçülür: o ekranın gönderdiği isteklerle seans ve analiz gerçekten gider. Hayvan sahibinin Geçmiş'inde seans sekmesi yoktur,
cümlesi de yalnız analizi sayar. «Hastalar» yarısı ve hasta silinince ikisinin kaldığı: `test_patient_delete_keeps_sessions_and_analyses.py`.

GERÇEK: uçlar (TestClient, cihazın kendi ekranı), silme izni, seans / analiz veritabanı (geçici klasörde)."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

BEN = "ben@ornek.com"
SEANS_SIL = {
    "tek": lambda c, n, p: c.post("/api/history/delete", json={"session_id": n}, headers=p),
    "secilen": lambda c, n, p: c.post(
        "/api/history/delete_bulk", json={"session_ids": [n], "confirm": "DELETE_SELECTED"}, headers=p
    ),
}
ANALIZ_SIL = {
    "tek": lambda c, n, p: c.post("/api/ai/log/delete", json={"id": n, "operator_email": BEN}, headers=p),
    "secilen": lambda c, n, p: c.post(
        "/api/ai/log/delete_bulk", json={"ids": [n], "operator_email": BEN, "confirm": "DELETE_SELECTED"}, headers=p
    ),
}


@pytest.fixture
def app(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server, history_router
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    db = PDFReportGenerator(app_data_dir=tmp_path).db
    monkeypatch.setattr(history_router, "_app_data_dir", tmp_path)
    monkeypatch.setattr(api_server, "_get_treatment_db", lambda: db)
    monkeypatch.setitem(api_server.app.dependency_overrides, history_router.get_db, lambda: db)
    with TestClient(api_server.app, client=("127.0.0.1", 51023)) as istemci:
        yield SimpleNamespace(c=istemci, db=db)


@pytest.mark.parametrize("profil", ["veterinarian", "researcher"])
@pytest.mark.parametrize("yol", list(SEANS_SIL))
def test_KRITIK_seans_gecmis_ekranindan_silinir(app, yol, profil):
    p = {"X-PEMF-Profil": profil}
    n = app.db.start_session(treatment_mode="Manuel", patient_name="Boncuk", profil=profil, operator_email=BEN)
    app.db.end_session(n, duration_minutes=3, session_status="completed")
    assert [s["id"] for s in app.c.get("/api/history/", headers=p).json()] == [n], "düzenek: seans listede yok"
    r = SEANS_SIL[yol](app.c, n, p)
    assert r.status_code == 200 and r.json()["status"] == "success", r.text
    assert app.c.get("/api/history/", headers=p).json() == []


@pytest.mark.parametrize("profil", ["veterinarian", "researcher", "pet_owner"])
@pytest.mark.parametrize("yol", list(ANALIZ_SIL))
def test_KRITIK_analiz_gecmis_ekranindan_silinir(app, yol, profil):
    p = {"X-PEMF-Profil": profil}
    n = app.db.add_ai_analysis(
        mode=profil,
        module_id="landmark",
        module_label="FGS",
        patient_name="Boncuk",
        result_summary="FGS 2/10",
        operator_email=BEN,
    )
    assert [a["id"] for a in app.c.get("/api/ai/log", headers=p).json()["data"]] == [n], "düzenek: analiz listede yok"
    r = ANALIZ_SIL[yol](app.c, n, p)
    assert r.status_code == 200 and r.json()["status"] == "success", r.text
    assert app.c.get("/api/ai/log", headers=p).json()["data"] == []

# -*- coding: utf-8 -*-
"""Y854 (2.4.5 göz R2-11, R2-12): silme onayı «Seansları ve analizleri silinmez, Geçmiş'te kalır.» der. Söz üç yolda da (tek kayıt, seçilenler,
hepsi) ve üç profilde gerçek sunucuyla ölçülür: silinen hastanın seansı ile analizi listede, ikisinin PDF'i de adıyla durur.

GERÇEK: uçlar (TestClient, cihazın kendi ekranı), hasta veritabanı, seans / analiz veritabanı, PDF üreteci (geçici klasörde)."""

from __future__ import annotations

from types import SimpleNamespace

import fitz
import pytest

SILENLER = {
    "tek": lambda c, h, p: c.post(f"/api/patients/{h}/delete", json={}, headers=p),
    "secilen": lambda c, h, p: c.post(
        "/api/patients/delete_bulk", json={"patient_ids": [h], "confirm": "DELETE_SELECTED"}, headers=p
    ),
    "hepsi": lambda c, h, p: c.post("/api/patients/delete_all", json={"confirm": "DELETE_ALL"}, headers=p),
}


@pytest.fixture
def app(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server, history_router, patient_router
    from pemf_backend.database.patient_database import PatientDatabase
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    gecmis = tmp_path / "gecmis"
    gecmis.mkdir()
    uretec = PDFReportGenerator(app_data_dir=gecmis)
    hastalar = PatientDatabase(str(tmp_path / "patients.db"))
    monkeypatch.setattr(history_router, "_app_data_dir", tmp_path)
    monkeypatch.setattr(patient_router, "get_patient_database", lambda: hastalar)
    monkeypatch.setattr(api_server, "_get_treatment_db", lambda: uretec.db)
    monkeypatch.setitem(api_server.app.dependency_overrides, history_router.get_db, lambda: uretec.db)
    monkeypatch.setitem(api_server.app.dependency_overrides, history_router.get_pdf_gen, lambda: uretec)
    with TestClient(api_server.app, client=("127.0.0.1", 51022)) as istemci:
        yield SimpleNamespace(c=istemci, db=uretec.db, hastalar=hastalar)


def _pdf_metni(r) -> str:
    assert r.status_code == 200 and r.content[:5] == b"%PDF-", r.text[:200]
    with fitz.open(stream=r.content, filetype="pdf") as belge:
        return "\n".join(s.get_text() for s in belge)


@pytest.mark.parametrize("profil", ["veterinarian", "researcher", "pet_owner"])
@pytest.mark.parametrize("yol", list(SILENLER))
def test_KRITIK_silinen_hastanin_seansi_ve_analizi_gecmiste_ve_PDFte_kalir(app, yol, profil):
    p = {"X-PEMF-Profil": profil, "X-PEMF-Dil": "tr"}
    eklenen = app.c.post("/api/patients", json={"name": "Boncuk", "species": "Kedi", "owner": "Ayse"}, headers=p)
    assert eklenen.status_code == 200, eklenen.text
    hasta = [h["id"] for h in app.c.get("/api/patients", headers=p).json()["data"]]
    assert len(hasta) == 1, "düzenek: hasta eklenmedi"
    seans = app.db.start_session(treatment_mode="Manuel", patient_name="Boncuk", profil=profil)
    bag = app.db.upsert_patient({"name": "Boncuk", "patient_uuid": hasta[0]})
    app.db.set_session_meta(seans, frequency_hz=50, patient_id=bag)  # seans hastaya kimliğiyle bağlı
    assert bag, "düzenek: seans hastaya bağlanmadı"
    app.db.end_session(seans, duration_minutes=3, session_status="completed")
    analiz = app.db.add_ai_analysis(
        mode=profil,
        module_id="landmark",
        module_label="FGS",
        patient_name="Boncuk",
        result_summary="FGS 2/10",
        patient_uuid=hasta[0],
    )

    r = SILENLER[yol](app.c, hasta[0], p)
    assert r.status_code == 200 and r.json()["status"] == "success", r.text
    assert app.c.get("/api/patients", headers=p).json()["data"] == [], "düzenek: hasta silinmedi"

    seanslar = app.c.get("/api/history/", headers=p).json()
    assert [(s["id"], s["patient_name"]) for s in seanslar] == [(seans, "Boncuk")]
    analizler = app.c.get("/api/ai/log", headers=p).json()["data"]
    assert [(a["id"], a["patient_name"], a["result_summary"]) for a in analizler] == [(analiz, "Boncuk", "FGS 2/10")]
    assert "Boncuk" in _pdf_metni(app.c.get(f"/api/history/export_pdf?session_ids={seans}", headers=p))
    assert "Boncuk" in _pdf_metni(app.c.get(f"/api/ai/log/{analiz}/pdf", headers=p))

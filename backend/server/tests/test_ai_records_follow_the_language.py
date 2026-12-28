# -*- coding: utf-8 -*-
"""BG35: İngilizce arayüzde Geçmiş'teki yapay zekâ kaydının adı, özeti ve PDF'i İngilizce; Türkçede kayıt bayt bayt aynı."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import cross as capraz

EN = {"X-PEMF-Dil": "en"}

#: (modül, kayıttaki ad, kayıttaki özet, sonuç, İngilizce ad, İngilizce özet) — Türkçe metinler arayüzün yazdığı hâliyle.
RECORDS = [
    ("landmark", "Yüz Ağrısı Skoru (FGS)", "FGS 1/10 (Ağrı yok)", {"fgs_total": 1, "pain_level": "No Pain"}, "Facial Pain Score (FGS)", "FGS 1/10 (No pain)"),
    ("landmark", "Ağrı Analizi (FGS)", "FGS 6/10 (Orta ağrı)", {"fgs_total": 6, "pain_level": "Moderate Pain"}, "Pain Analysis (FGS)", "FGS 6/10 (Moderate pain)"),
    ("segmentation", "Kedi Segmentasyonu", "2 kedi tespit edildi", {"cat_count": 2}, "Cat Segmentation", "Cats detected: 2"),
    ("thermal", "Termal Görüntü Analizi", "Termal: Hasta (riskli)", {"prediction": {"label": "Sick"}}, "Thermal Image Analysis", "Thermal: Sick (at risk)"),
    ("thermal", "Termal Görüntü Analizi", "Termal: Sağlıklı · girdi termal olarak doğrulanamadı", {"prediction": {"label": "Healthy"}, "girdi_dogrulama": {"dogrulandi": False}}, "Thermal Image Analysis", "Thermal: Healthy · input could not be verified as thermal"),
    ("reticulocytes", "Retikülosit Sayımı", "Eritrosit 90 / Retikülosit 3", {"counts": {"erythrocyte": 90, "punctate reticulocyte": 1, "aggregate reticulocyte": 2}}, "Reticulocyte Count", "Erythrocytes 90 / Reticulocytes 3"),
    ("cat_sound", "Kedi Sesi", "Kızgın %81", {"top_1_class": "Angry", "top_1_prob": 0.812}, "Cat Sound", "Angry 81%"),
    ("disease", "Hastalık Analizi", "Gastroenterit (%64)", {"results": [{"disease": "Gastroenteritis", "probability": 0.64}]}, "Disease Analysis", "Gastroenteritis (inflammation of the stomach and intestines) 64%"),
    ("em_fantom", "Fantom Tümör Analizi", "3 tümör", {"n_tumor": 3}, "Tumor Phantom Analysis", "Tumors: 3"),
    ("em_petri", "Petri Kuyu Analizi", "24 kuyu (0 kanser)", {"n_wells": 24, "n_cancer": 0}, "Well Plate Analysis", "Wells: 24 (cancer: 0)"),
    ("kidney_rna", "Böbrek RNA (KIRC)", "5 hasta", {"n_patients": 5}, "Kidney RNA (KIRC)", "Patients: 5"),
    ("kidney_disease", "Böbrek Hastalığı (CKD)", "KBH yok (sağlıklı) %11.5", {"label": "notckd", "prob_pct": 11.5}, "Kidney Disease (CKD)", "No signs of chronic kidney disease 12%"),
    ("kidney_ct", "Böbrek CT", "3 tespit (taş:2 kist:1)", {"n_detections": 3, "class_counts": {"Kidney Stone": 2, "Kidney Cyst": 1}}, "Kidney CT", "Findings: 3 (stones: 2, cysts: 1)"),
    ("histopath", "Böbrek Patoloji", "Derece 2 %70", {"top_1_class": "Grade2", "top_1_prob": 0.7}, "Kidney Pathology", "Grade 2 70%"),
    ("cell_scratch", "Yara Kapanma (Scratch)", "Kapanma %29.36 · 2083 hücre", {"closure": {"closure_pct": 29.36}, "n_cells": 2083}, "Wound Closure (Scratch)", "Closure 29.36% · cells: 2083"),
    ("cat_organ", "Kedi Organ", "4 organ lokalize", {"n_organs": 4}, "Feline Organ", "Organs located: 4"),
]  # fmt: skip


@pytest.fixture
def o(tmp_path, monkeypatch):
    from pemf_backend.api import api_server as a
    from pemf_backend.database import sqlcipher_util as su
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    monkeypatch.setenv("PEMF_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setattr(su, "get_sqlcipher_key", lambda *x, **k: "")
    monkeypatch.setattr(TreatmentHistoryDB, "_get_sqlcipher_key_legacy", lambda self: "")
    db = TreatmentHistoryDB(tmp_path)
    monkeypatch.setattr(a, "_get_treatment_db", lambda: db)
    try:
        yield SimpleNamespace(db=db, c=TestClient(a.app, client=("127.0.0.1", 50142)))
    finally:
        db.close()


def _add(o, module, label, summary, detail) -> int:
    return o.db.add_ai_analysis(
        module_id=module, module_label=label, patient_name="Mia", result_summary=summary, result_detail=detail
    )


@pytest.mark.parametrize("module, label, summary, detail, en_label, en_summary", RECORDS, ids=[r[2] for r in RECORDS])
def test_list_and_detail_follow_the_request_language(o, module, label, summary, detail, en_label, en_summary):
    rid = _add(o, module, label, summary, detail)
    for url, pick in (("/api/ai/log", lambda d: d[0]), (f"/api/ai/log/{rid}", lambda d: d)):
        tr, en = (pick(o.c.get(url, headers=h).json()["data"]) for h in ({}, EN))
        assert (tr["module_label"], tr["result_summary"]) == (label, summary), "Türkçe kayıt değişti"
        assert (en["module_label"], en["result_summary"]) == (en_label, en_summary)
        assert en["module_id"] == module and en["result_detail"] == tr["result_detail"]


def test_unknown_or_incomplete_records_keep_their_own_text(o):
    _add(o, "eski_modul", "Deri", "egzama", {})
    _add(o, "em_petri", "Petri Kuyu Analizi", "24 kuyu (0 kanser)", {"legacy": True})
    _add(o, "disease", "Hastalık Analizi", "Gastroenterit (%64)", {"results": []})
    _add(o, "landmark", "Yüz Ağrısı Skoru (FGS)", "", {"fgs_total": 1, "pain_level": "No Pain"})
    rows = o.c.get("/api/ai/log", headers=EN).json()["data"]
    assert [(r["module_label"], r["result_summary"]) for r in reversed(rows)] == [
        ("Deri", "egzama"),
        ("Well Plate Analysis", "24 kuyu (0 kanser)"),
        ("Disease Analysis", "Gastroenterit (%64)"),
        ("Facial Pain Score (FGS)", ""),
    ]


def test_the_english_pdf_has_the_english_name_and_result(o):
    fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF yok")
    verified = {"fgs_total": 1, "pain_level": "No Pain", "nokta_gorunurlugu_dogrulanmadi": False}
    rid = _add(o, "landmark", "Yüz Ağrısı Skoru (FGS)", "FGS 1/10 (Ağrı yok)", verified)
    r = o.c.get(f"/api/ai/log/{rid}/pdf", headers=EN)
    assert r.status_code == 200
    with fitz.open(stream=r.content, filetype="pdf") as d:
        text = "\n".join(p.get_text() for p in d)
    assert "Facial Pain Score (FGS)" in text and "FGS 1/10 (No pain)" in text
    assert "Yüz Ağrısı" not in text and "Ağrı yok" not in text

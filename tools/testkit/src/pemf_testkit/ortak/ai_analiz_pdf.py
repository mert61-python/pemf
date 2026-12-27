# -*- coding: utf-8 -*-
"""`test_ai_analiz_pdf` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest


@pytest.fixture
def analiz(tmp_path, monkeypatch):
    """İzole DB + içinde Türkçe karakterli, HETEROJEN detaylı bir AI analizi."""
    from pemf_backend.api import api_server
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    kok = tmp_path / "ai_gecmis"
    kok.mkdir(parents=True, exist_ok=True)
    db = TreatmentHistoryDB(kok)
    monkeypatch.setattr(api_server, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(api_server, "_app_data_dir", lambda: kok)

    sid = db.add_ai_analysis(
        mode="pet_owner",
        module_id="cell_scratch",
        module_label="Yara Kapanma (Scratch)",
        patient_name="Mia",
        operator_email="sahip@ornek.com",
        input_type="image",
        result_summary="Kapanma %42 · 318 hücre",
        result_detail={
            "closure_pct": 42.3,
            "mean_gap_um": 156.7,
            "n_cells": 318,
            "device": "cuda",
            # ⚠️ GÖRSEL ALANLARI: rapora SIZMAMALI (aşağıdaki kapı).
            "closure_image_base64": "A" * 5000,
            "overlay_b64": "B" * 5000,
            # ⚠️ HETEROJEN ŞEKİL: liste + iç içe sözlük — modüller böyle yazıyor.
            "per_well": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
            "meta": {"eşik": 0.5, "sürüm": "v3"},
        },
        confidence=0.87,
    )
    return db, sid

# -*- coding: utf-8 -*-
"""DA-18'in rapor eşi (2.4.4) — Petri / Fantom değerlendirme PDF'i: "denetimler atlandı" ve kabin kalibrasyonu raporda söylenir, hesap
gövdeleri girmez.

ÖLÇÜLEN: koşulsuz analizde (güvenlik denetimleri atlanmış) PDF bunu hiç söylemiyordu; yalnız "bazı ayrıntılar uygulamada" notu vardı.
"""

from __future__ import annotations

import pytest
from pemf_backend.common import translate as ceviri
from pemf_backend.reports.ai_report_items import analiz_pdf_ogeleri, eksik_alan_notu

PETRI = {
    "n_wells": 24, "n_cancer": 3, "method": "sabit_duzlem", "coord_frame": "cabin_plane", "kosulsuz": True,
    "yolo_ayar": {"conf": 0.25, "iou": 0.5, "imgsz": 640}, "resize": {"max": 1600}, "plausibility": {"conf": 0.4},
    "plate": {"type": 24}, "classification": {"qc": True}, "paneller": [{"k": "a"}],
    "kalibrasyon": {"kip": "sabit_duzlem", "gecerli": True, "tarih": "2026-12-20T10:05:00", "engeller": []},
}  # fmt: skip
PHANTOM = {"n_tumor": 2, "kosulsuz": False, "layout": {"a": 1}, "ring": {"r": 3}, "phantom_frame": {"w": 1}}


@pytest.fixture(params=["tr", "en"])
def language(request):
    token = ceviri.istek_dili_var.set(request.param)
    try:
        yield request.param
    finally:
        ceviri.istek_dili_var.reset(token)


def _rows(detail) -> dict:
    items = analiz_pdf_ogeleri({"module_label": "Petri", "result_detail": detail})
    return {i["etiket"]: i.get("aciklama") or i.get("satirlar") for i in items}


def test_skipped_checks_and_cabin_calibration_are_stated(language):
    rows = _rows(PETRI)
    expected = {
        "tr": {
            "Koşulsuz analiz (denetimler atlandı)": "Evet",
            "Kabin kalibrasyonu": "Geçerli: Evet; Tarih: 20 Aralık 2026, 10:05",
        },
        "en": {
            "Unconditional analysis (checks skipped)": "Yes",
            "Cabin calibration": "Valid: Yes; Date: 20 Dec 2026, 10:05",
        },
    }[language]
    assert {k: rows.get(k) for k in expected} == expected, rows


@pytest.mark.parametrize("detail", [PETRI, PHANTOM])
def test_calculation_bodies_never_reach_the_report(language, detail):
    text = str(_rows(detail))
    for raw in ("plausibility", "yolo", "sabit_duzlem", "cabin_plane", "phantom_frame", "ring", "kosulsuz", "640"):
        assert raw not in text, (raw, text)
    assert eksik_alan_notu() not in text, "gösterilecek bir şey yokken 'ayrıntılar uygulamada' notu"


def test_normal_analysis_does_not_mention_skipped_checks(language):
    assert not [k for k in _rows(PHANTOM) if "Koşulsuz" in k or "Unconditional" in k]

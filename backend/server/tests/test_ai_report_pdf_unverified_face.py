# -*- coding: utf-8 -*-
"""H4-D.3: örtülü kulak / göz ağrı puanını düşürür. Yüzün göründüğü doğrulanmadıysa ya da kayıtta yazmıyorsa PDF kesin "Ağrı yok" demez.

Ekrandaki eşi: `painWording.everySurface.test.tsx` (aynı kayıt). MUTASYON: `_sonuc_ozeti` özeti olduğu gibi yazsın ya da ağrı seviyesi satırı
atlanmasın → KIRMIZI."""

from __future__ import annotations

import pytest
from pemf_backend.common import translate as ceviri
from pemf_backend.reports import ai_report_items as aro

FLAG = "nokta_gorunurlugu_dogrulanmadi"
DETAIL = {"fgs_total": 1, "detected": True, "pain": False, "pain_level": "No Pain"}
CERTAIN = {"tr": "Ağrı yok", "en": "No pain"}
UNSAID = {
    "tr": "FGS {s}/10 (ağrı işareti görülmedi, yüz doğrulanamadı)",
    "en": "FGS {s}/10 (no pain signs seen, face not verified)",
}


def _text(summary, detail) -> str:
    items = aro.analiz_pdf_ogeleri(
        {"module_id": "landmark", "module_label": "Yüz Ağrısı", "result_summary": summary, "result_detail": detail}
    )
    return " | ".join(f"{o.get('etiket')}: {o.get('aciklama', '')} {' '.join(o.get('satirlar', []))}" for o in items)


@pytest.fixture(params=["tr", "en"])
def lang(request):
    token = ceviri.istek_dili_var.set(request.param)
    yield request.param
    ceviri.istek_dili_var.reset(token)


@pytest.mark.parametrize(
    "summary, detail, score",
    [
        ("FGS 1/10 (Ağrı yok)", {**DETAIL, FLAG: True}, "1"),
        ("FGS 1/10 (Ağrı yok)", DETAIL, "1"),  # alan yazılmadan önceki kayıt
        ("FGS 1/10 (Ağrı yok)", None, "1"),  # ayrıntısı hiç yazılmamış
        ("FGS 0,5/10 (Ağrı yok)", {}, "0,5"),
    ],
    ids=["dogrulanmadi", "alan-yok", "ayrinti-yok", "puan-ozette"],
)
def test_CRITICAL_unverified_face_is_never_certain(lang, summary, detail, score):
    text = _text(summary, detail)
    assert CERTAIN[lang] not in text and "Ağrı yok" not in text, (
        text
    )  # İngilizcede "no pain signs seen" kesin söz değil
    assert UNSAID[lang].format(s=score if lang == "tr" else score.replace(",", ".")) in text, text


def test_verified_face_keeps_the_certain_wording(lang):
    text = _text("FGS 1/10 (Ağrı yok)", {**DETAIL, FLAG: False})
    assert "FGS 1/10 (Ağrı yok)" in text and CERTAIN[lang] in text, text


@pytest.mark.parametrize(
    "summary, detail",
    [
        ("FGS 5/10 (Orta ağrı)", {"fgs_total": 5, "pain": True, "pain_level": "Moderate Pain", FLAG: True}),
        ("FGS 0/10", {"fgs_total": 0, "detected": False}),  # yüz bulunamadı: puan söylenmez
        ("FGS 1/10", {"fgs_total": True}),
        ("FGS 1/10", {"fgs_total": "1"}),
        ("6 kuyu (1 kanser)", {"n_wells": 6}),
    ],
    ids=["agri-var", "yuz-yok", "puan-mantiksal", "puan-metin", "baska-modul"],
)
def test_other_results_keep_their_own_summary(lang, summary, detail):
    text = _text(summary, detail)
    assert summary in text and UNSAID[lang].split("(")[1] not in text, text


def test_pain_level_row_stays_when_pain_was_seen(lang):
    text = _text("FGS 5/10 (Orta ağrı)", {"fgs_total": 5, "pain_level": "Moderate Pain", FLAG: True})
    assert {"tr": "Orta ağrı", "en": "Moderate pain"}[lang] in text.split("Orta ağrı)", 1)[1], text

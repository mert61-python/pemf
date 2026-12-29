# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GK6b BG42 · BG47 — hayvan sahibinin yapay zekâ PDF'i ekrandaki günlük sözlerle konuşur; hekimin ve araştırmacının raporu değişmez.

ÖLÇÜLEN: Kedim "Ağrı puanı" derken PDF'in başlığı "Ağrı Analizi (FGS)", sonucu "FGS 4/10", tahmini "Gastroenterit (%100)" ve teknik çekince ("Bu
model yüz noktalarının görünürlüğünü bildirmiyor") yazıyordu. Yüzde kesinlik izlenimi verir; hayvan sahibine olasılık sözle yazar ("çok olası").
Ekrandaki eşi: `frontend/ui/src/screens/__tests__/ownerRecordWording.test.tsx`. PDF gerçek uçtan üretilir (geçici DB)."""

from __future__ import annotations

import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit.shared.ai_report_pdf import analiz  # noqa: F401

FACE = {
    "fgs_total": 4,
    "detected": True,
    "pain": True,
    "pain_level": "Moderate Pain",
    "nokta_gorunurlugu_dogrulanmadi": True,
}
RECORDS = {
    "landmark": ("Ağrı Analizi (FGS)", "FGS 4/10 (Orta ağrı)", FACE, 0.93),
    "cat_sound": ("Duygu Sınıflandırma", "Mutlu %91", {"top_1_class": "Happy", "top_1_prob": 0.91}, 0.91),
    "disease": (
        "Hastalık Tahmini", "Gastroenterit (%100)",
        {"results": [{"disease": "Gastroenteritis", "probability": 1.0}, {"disease": "Ringworm", "probability": 0.75}, {"disease": "Cat Flu", "probability": 0.2}]},
        1.0,
    ),
}  # fmt: skip
#: Hayvan sahibinin okumayacağı: uzman kısaltması, "hasta" (hastalık değil) ve yüzde.
BANNED = {
    "tr": re.compile(r"FGS|\bhasta(?!l[ıi])|%\s?\d|\d\s?%|görünürlüğünü bildirmiyor", re.I),
    "en": re.compile(r"FGS|\bpatients?\b|%\s?\d|\d\s?%|does not report", re.I),
}
#: modül → dil → raporda OLAN günlük sözler
SAYS = {
    "landmark": {
        "tr": ["Ağrı puanı", "4/10 (Orta ağrı)", "Kulak ya da göz gibi bir bölge örtülüyse", "yüksek"],
        "en": ["Pain score", "If an area such as an ear or an eye is covered", "high"],
    },
    "cat_sound": {"tr": ["Kedi Sesi", "Mutlu", "yüksek"], "en": ["Cat Sound", "high"]},
    "disease": {
        "tr": ["Belirti değerlendirmesi", "Gastroenterit", "çok olası", "— olası", "düşük olasılık"],
        "en": ["Signs assessment", "very likely", "— likely", "low likelihood"],
    },
}


def _pdf(db, module: str, mode: str, lang: str) -> str:
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server

    fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF yok -> PDF metni cikarilamaz")
    label, summary, detail, confidence = RECORDS[module]
    sid = db.add_ai_analysis(
        mode=mode, module_id=module, module_label=label, patient_name="Mia", input_type="image", result_summary=summary, result_detail=detail,
        confidence=confidence,
    )  # fmt: skip
    with TestClient(api_server.app, client=("127.0.0.1", 51234)) as c:
        r = c.get(f"/api/ai/log/{sid}/pdf", headers={"X-PEMF-Dil": lang})
    assert r.status_code == 200, r.text
    with fitz.open(stream=r.content, filetype="pdf") as d:
        return " ".join(" ".join(page.get_text().split()) for page in d)


@pytest.mark.parametrize("lang", ["tr", "en"])
@pytest.mark.parametrize("module", list(RECORDS))
def test_CRITICAL_owner_pdf_uses_everyday_words(analiz, module, lang):  # noqa: F811
    text = _pdf(analiz[0], module, "pet_owner", lang)
    assert not BANNED[lang].findall(text), text
    assert not [x for x in SAYS[module][lang] if x not in text], text


@pytest.mark.parametrize("mode", ["veterinarian", "researcher"])
@pytest.mark.parametrize("module", list(RECORDS))
def test_expert_pdf_is_unchanged(analiz, module, mode):  # noqa: F811
    text = _pdf(analiz[0], module, mode, "tr")
    label, summary, _detail, confidence = RECORDS[module]
    assert label in text and summary in text and f"%{round(confidence * 100)}" in text, text
    if module == "landmark":
        assert "Bu model yüz noktalarının görünürlüğünü bildirmiyor" in text
    if module == "disease":
        assert "%75" in text and "%20" in text


def test_the_lists_the_screen_reads_carry_the_everyday_name():
    """Aynı ad kayıt listesinde ve ayrıntıda da gelir (tek kaynak `in_request_language`); bilinmeyen modülde ve öteki profilde kayıttaki ad kalır."""
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.ai_record_language import in_request_language

    def names(lang, **k):
        token = ceviri.istek_dili_var.set(lang)
        try:
            return in_request_language(
                {"mode": "pet_owner", "module_id": "landmark", "module_label": "Ağrı Analizi (FGS)", **k}
            )["module_label"]
        finally:
            ceviri.istek_dili_var.reset(token)

    assert [names("tr"), names("en")] == ["Ağrı puanı", "Pain score"]
    assert names("tr", mode="veterinarian") == "Ağrı Analizi (FGS)"
    assert names("tr", module_id="yeni", module_label="Yeni Modül") == "Yeni Modül"


@pytest.mark.parametrize(
    "summary, owner_reads",
    [
        ("Mutlu %91", "Mutlu"),
        ("Mutlu · %91", "Mutlu"),
        ("Gastroenterit (%99,5)", "Gastroenterit"),
        ("Gastroenteritis (74%)", "Gastroenteritis"),
        ("FGS 3,5/10 (Hafif ağrı)", "3,5/10 (Hafif ağrı)"),
        ("Kedi 2 yaşında", "Kedi 2 yaşında"),
    ],
)
def test_owner_summary_drops_percent_and_abbreviation(summary, owner_reads):
    from pemf_backend.reports.ai_report_items import _sonuc_ozeti

    record = {"result_summary": summary}
    assert [_sonuc_ozeti(record, True), _sonuc_ozeti(record)] == [owner_reads, summary]


@pytest.mark.parametrize(
    "p, word, confidence",
    [
        (0.9, "çok olası", "yüksek"), (0.8995, "çok olası", "yüksek"), (0.899, "olası", "orta"), (0.7, "olası", "orta"), (0.6994, "düşük olasılık", "düşük"),
        (0, "düşük olasılık", "düşük"), (85, "olası", "orta"), (None, None, None), (True, None, None), (float("nan"), None, None), (140, None, None), (-0.1, None, None),
    ],
)  # fmt: skip
def test_word_bands_match_the_screen(p, word, confidence):
    """Eşikler ve yuvarlama ekranınkiyle aynı (`utils/confBand.ts:guvenBandi`: ≥ %90, ≥ %70, bir ondalığa yuvarlanmış)."""
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.ai_report_items import _guven_sozu, _olasilik_sozu

    token = ceviri.istek_dili_var.set("tr")
    try:
        assert [_olasilik_sozu(p), _guven_sozu(p)] == [word, confidence]
    finally:
        ceviri.istek_dili_var.reset(token)

# -*- coding: utf-8 -*-
"""TG2e'nin kalanı (2.4.4) — saklama süresi dolmuş seansın raporunda, CSV'sinde ve analiz PDF'inde ham "[REDACTED]" / "[ANONIM]" yazıyordu.

Maskeleme GERÇEK yoldan yapılır (`redact_old_session_pii`, geçici DB); beklenen metinler burada SABİT."""

from __future__ import annotations

import csv
import io

import pytest

from pemf_testkit.shared.ai_report_pdf import analiz  # noqa: F401
from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import _pdf_metni, _rapor, o  # noqa: F401

TEXT = {"tr": ("Ad silindi", "Not silindi"), "en": ("Name removed", "Note removed")}


@pytest.fixture
def speak():
    from pemf_backend.common import translate as ceviri

    tokens = []
    yield lambda lang: tokens.append(ceviri.istek_dili_var.set(lang))
    while tokens:
        ceviri.istek_dili_var.reset(tokens.pop())


def _masked_session(db, profile="veterinarian") -> int:
    sid = db.start_session(treatment_mode="Manuel", patient_name="Pamuk", profil=profile, operator_name="Dr. Elif")
    for key, value in {"patient_surname": "Kara", "patient_owner": "Ayşe", "patient_vet_contact": "vet@x.com"}.items():
        db.set_session_parameter(sid, key, value, "")
    db.end_session(sid, duration_minutes=3, patient_notes="uyudu", session_status="completed")
    with db._get_connection() as conn:
        conn.execute("UPDATE treatment_sessions SET session_date = '2015-01-05' WHERE id = ?", (sid,))
        conn.commit()
    assert db.redact_old_session_pii()["sessions_redacted"] == 1, "aparat: seans maskelenmedi"
    return sid


@pytest.mark.parametrize("lang", ["tr", "en"])
@pytest.mark.parametrize("profile", ["veterinarian", "pet_owner", "researcher"])
def test_session_report_says_the_name_is_gone(o, profile, lang):  # noqa: F811
    name, note = TEXT[lang]
    path, _story = _rapor(o, [_masked_session(o.db, profile)], lang)
    text = _pdf_metni(path)
    assert "REDACTED" not in text and name in text and note in text, text
    assert f"{name} {name}" not in text, "ad ve soyadı ayrı ayrı yazılmaz"


def test_patient_header_says_the_name_is_gone(o, speak):  # noqa: F811
    sid, story = _masked_session(o.db), []
    speak("tr")
    session = next(s for s in o.db.get_session_history(limit=5) if s["id"] == sid)
    o.g._add_patient_header(story, session, session["patient_name"])
    table = {k: v for k, v in next(x for x in story if type(x).__name__ == "Table")._cellvalues}
    assert story[0].getPlainText() == "HASTA RAPORU: Ad silindi"
    assert (table["Hasta Adı:"], table["Hasta Soyadı:"]) == ("Ad silindi", "Belirtilmemiş")
    assert "[REDACTED]" not in table.values(), table


def test_csv_says_the_name_and_the_note_are_gone(o, speak, monkeypatch):  # noqa: F811
    from pemf_backend.api import history_router

    sid = _masked_session(o.db)
    speak("tr")
    monkeypatch.setattr(history_router, "_masaustune_yazilir_mi", lambda *a: False)
    response = history_router.export_csv(session_ids=str(sid), kaydet=0, db=o.db)
    header, row = csv.reader(io.StringIO(response.body.decode("utf-8-sig")), delimiter=";")
    cells = dict(zip(header, row))
    assert (cells["Hasta"], cells["Notlar"]) == ("Ad silindi", "Not silindi")
    assert "REDACTED" not in response.headers["content-disposition"]


def test_analysis_report_says_the_name_is_gone(speak):
    from pemf_backend.reports.ai_report_items import analiz_pdf_ogeleri

    speak("tr")
    items = analiz_pdf_ogeleri({"patient_name": "[ANONIM]", "module_id": "landmark", "mode": "veterinarian"})
    assert items[0] == {"etiket": "Hasta", "aciklama": "Ad silindi"}


def test_file_name_leaves_the_mark_out(speak):
    from pemf_backend.common import export_format

    speak("tr")
    for names in (["[REDACTED]"], ["[ANONIM]"], ["[REDACTED]", ""]):
        assert export_format.file_name("rapor", "pdf", names=names, day="2026-12-28") == "PEMF_Rapor_2026-12-28.pdf"


def test_masking_uses_the_same_marks():
    from pemf_backend.common import removed_value
    from pemf_backend.database.thdb_pii import PiiKarisimi

    assert PiiKarisimi._PII_SIZ_DEGERLER is removed_value.MARKS
    assert [removed_value.is_removed(v) for v in (" [ANONIM] ", "[REDACTED]", "Pamuk", None, 5)] == [
        True,
        True,
        False,
        False,
        False,
    ]
    assert (removed_value.name_text(None), removed_value.note_text("uyudu")) == (None, "uyudu")


REACTIONS = {"en": "Calmed, Slept — sağ bacak", "tr": "Sakinleşti, Uyudu — sağ bacak"}


@pytest.mark.parametrize("lang", ["en", "tr"])
def test_the_animals_reaction_is_written_in_the_reports_language(o, speak, monkeypatch, lang):  # noqa: F811
    """Tepki kayda Türkçe yazılır; İngilizce rapor ve CSV «Sakinleşti» diyordu. Serbest yazı çevrilmez."""
    from pemf_backend.api import history_router

    sid = o.db.start_session(treatment_mode="Manuel", patient_name="Pamuk")
    o.db.end_session(sid, duration_minutes=3, patient_notes=REACTIONS["tr"], session_status="completed")
    path, _story = _rapor(o, [sid], lang)
    assert REACTIONS[lang] in " ".join(_pdf_metni(path).split())
    speak(lang)
    monkeypatch.setattr(history_router, "_masaustune_yazilir_mi", lambda *a: False)
    rows = history_router.export_csv(session_ids=str(sid), kaydet=0, db=o.db).body.decode("utf-8-sig")
    assert REACTIONS[lang] in rows


def test_only_a_known_reaction_is_translated(speak):
    from pemf_backend.common.removed_value import note_text

    speak("en")
    every = "Sakinleşti, Hareket etti, Uyudu, Endişeli, Tepki yok, Rahatsızlık"
    assert note_text(every) == "Calmed, Moved around, Slept, Anxious, No reaction, Discomfort"
    for note in ("Uyudu, iştahı yerinde — not", "Boncuk — Uyudu", "", None):
        assert note_text(note) == note

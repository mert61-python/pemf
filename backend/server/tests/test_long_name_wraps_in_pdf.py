# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 yayın öncesi deneme (YT-8): çok uzun hasta adı PDF'te sayfa kenarında kesiliyordu (180 harfin ilk ~72'si). Artık alt satıra iner.
Ölçü PDF'in içindeki yazının sayfadaki yeridir; kısa adlı rapor değişmez."""

from __future__ import annotations

import fitz
import pytest

from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import HASTA, T0, _rapor, o  # noqa: F401

LONG = "Prensesşah Gülümser Çığırtkanoğlu " * 5 + "SONU"


def _words(path):
    """Sayfadaki sözcükler ve sağ kenarları; sayfanın eni."""
    page = fitz.open(path)[0]
    return [(w[4], w[2]) for w in page.get_text("words")], page.rect.width


@pytest.mark.parametrize("kind", ["seans", "hasta"])
def test_CRITICAL_the_whole_name_is_on_the_page(o, kind, monkeypatch):  # noqa: F811
    patient = o.hdb.add_patient({**HASTA, "name": LONG, "owner": LONG})
    row = o.db.upsert_patient({"name": LONG, "patient_uuid": patient})
    sid = o.db.start_session(treatment_mode="Manuel", patient_name=LONG)
    o.db.set_session_meta(sid, started_epoch=T0, ended_epoch=T0 + 60, patient_id=row)
    o.db.end_session(sid, duration_minutes=1, session_status="completed")
    if kind == "hasta":
        real = o.g.generate_patient_report
        monkeypatch.setattr(o.g, "generate_patient_report", lambda patient_name, **k: real(patient_name=LONG, **k))
    path, _story = _rapor(o, [sid], "tr", kind)
    words, width = _words(path)
    assert max(right for _w, right in words) <= width, "yazı sayfanın dışına taşıyor"
    assert sum(w.startswith("SONU") for w, _r in words) >= 2, "ad ve sahip sonuna dek yazılmadı"


def test_COUNTER_short_values_keep_their_plain_cells(o):  # noqa: F811
    rows = [["Ad", "Pamuk"], ["Yaş", None], ["Not", 5]]
    assert o.g._uzunlari_sar(rows, 9, 170.0) == rows

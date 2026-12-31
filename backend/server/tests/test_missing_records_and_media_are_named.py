# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 yayın öncesi deneme (YT-2 … YT-5, YT-7): olmayan kayıt ve gelmeyen fotoğraf kendi adıyla söylenir.

Ölçülen: olmayan seansın ayrıntısı Türkçe programda «Session not found», bobin CSV'si başlıktan ibaret boş dosya; veri tabanının tutamayacağı kadar
büyük kayıt numarası sunucu hatası (analizde «veri tabanı yanıt vermiyor»); fotoğraf / ses hiç gelmeyince ya da bozuk gelince «… model hatası»;
bobin CSV'sinde süre «7,421999931335449»."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

HUGE = 99999999999999999999
MISSING = 987654
GONE = {
    "tr": "Seans bulunamadı — zaten silinmiş olabilir; listeyi yenileyin.",
    "en": "Session not found — it may already have been deleted; refresh the list.",
}
NO_IMAGE = {"tr": "Fotoğraf gelmedi", "en": "photo did not arrive"}
NO_SOUND = {"tr": "Ses kaydı gelmedi", "en": "sound did not arrive"}


@pytest.fixture
def o(tmp_path, monkeypatch):
    from pemf_backend.api import ai_router, api_server
    from pemf_backend.api.history_router import get_db
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    db = TreatmentHistoryDB(tmp_path / "gecmis")
    monkeypatch.setattr(api_server, "_get_treatment_db", lambda: db)
    overrides = api_server.app.dependency_overrides
    overrides[get_db] = lambda: db
    overrides[ai_router.require_research] = lambda: None
    client = TestClient(api_server.app, client=("127.0.0.1", 50998), raise_server_exceptions=False)
    try:
        yield type("O", (), {"db": db, "c": client})
    finally:
        overrides.pop(get_db, None)
        overrides.pop(ai_router.require_research, None)
        db.close_connections()


def _h(lang):
    return {"X-PEMF-Dil": lang}


@pytest.mark.parametrize("path", ["", "/details", "/coil_runs.csv"])
@pytest.mark.parametrize("lang", ["tr", "en"])
def test_a_session_that_does_not_exist_is_404_in_the_users_language(o, path, lang):
    r = o.c.get(f"/api/history/{MISSING}{path}", headers=_h(lang))
    assert (r.status_code, r.json()["detail"]) == (404, GONE[lang]), r.text


def test_COUNTER_a_session_without_coil_runs_still_gives_its_file(o):
    sid = o.db.start_session(treatment_mode="Manuel", patient_name="Boncuk")
    r = o.c.get(f"/api/history/{sid}/coil_runs.csv")
    assert r.status_code == 200 and len(r.content.decode("utf-8-sig").strip().splitlines()) == 1


HUGE_REQUESTS = [
    ("get", f"/api/history/{HUGE}", None),
    ("get", f"/api/history/{HUGE}/details", None),
    ("get", f"/api/history/{HUGE}/coil_runs.csv", None),
    ("delete", f"/api/history/{HUGE}", None),
    ("post", "/api/history/delete", {"session_id": HUGE}),
    ("post", "/api/history/delete_bulk", {"session_ids": [HUGE], "confirm": "DELETE_SELECTED"}),
    ("post", "/api/history/update_notes", {"session_id": HUGE, "notes": "x"}),
    ("post", f"/api/history/{HUGE}/sensor_konumu", {"sol_cm": 1, "on_cm": 1, "yukseklik_cm": 1}),
    ("delete", f"/api/history/{HUGE}/sensor_konumu/1", None),
    ("delete", f"/api/history/1/sensor_konumu/{HUGE}", None),
    ("get", f"/api/history/?cursor={HUGE}", None),
    ("get", f"/api/history/export_csv?session_ids={HUGE}", None),
    ("get", f"/api/history/export_pdf?session_ids={HUGE}", None),
    ("post", f"/api/session/interrupted/{HUGE}/seen", {}),
    ("get", f"/api/ai/log/{HUGE}", None),
    ("get", f"/api/ai/log/{HUGE}/pdf", None),
    ("get", f"/api/ai/log?before_id={HUGE}", None),
    ("post", "/api/ai/log/review", {"analysis_id": HUGE, "status": "approved"}),
    ("post", "/api/ai/log/delete", {"id": HUGE, "operator_email": "vet@ornek.com"}),
    ("get", f"/api/patients?limit={HUGE}", None),
    ("get", f"/api/patients?limit=10&offset={HUGE}", None),
    ("post", "/api/session/notes", {"session_id": HUGE, "notes": "x"}),
]
HUGE_REQUESTS += [(m, p.replace(str(HUGE), str(-HUGE)), b) for m, p, b in HUGE_REQUESTS if b is None]


@pytest.mark.parametrize(
    "method,path,body", HUGE_REQUESTS, ids=[f"{m} {p.replace(str(HUGE), 'N')}" for m, p, _ in HUGE_REQUESTS]
)
def test_CRITICAL_a_number_no_record_can_have_is_not_a_server_fault(o, caplog, method, path, body):
    r = o.c.request(method, path, **({} if body is None else {"json": body}))
    assert r.status_code < 500, f"{method} {path} → {r.status_code} {r.text[:200]}"
    assert '"status":"error"' not in r.text.replace(" ", ""), f"okunamadı diyor: {r.text[:200]}"
    assert [x.getMessage() for x in caplog.records if x.levelname in ("ERROR", "CRITICAL")] == []


def test_COUNTER_a_bulk_delete_with_one_impossible_number_deletes_the_real_ones(o):
    sid = o.db.start_session(treatment_mode="Manuel", patient_name="Boncuk")
    r = o.c.post("/api/history/delete_bulk", json={"session_ids": [sid, HUGE], "confirm": "DELETE_SELECTED"})
    assert r.status_code == 200 and r.json()["silinen"] == 1, r.text
    assert not o.db.get_session_details(sid)


NO_SESSIONS = {
    "tr": "Bu hastanın kayıtlı seansı yok. Rapor, ilk seanstan sonra hazırlanır.",
    "en": "This patient has no recorded sessions. The report can be created after the first session.",
}


@pytest.mark.parametrize("lang", ["tr", "en"])
def test_CRITICAL_report_of_a_patient_without_sessions_says_so(o, caplog, monkeypatch, tmp_path, lang):
    """Yeni kaydedilen hastanın raporu «İşlem başarısız» (500) diyordu; günlüğe de iki arıza satırı düşüyordu."""
    from pemf_backend.api import api_server
    from pemf_backend.api.history_router import get_pdf_gen
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    monkeypatch.setitem(
        api_server.app.dependency_overrides, get_pdf_gen, lambda: PDFReportGenerator(app_data_dir=tmp_path)
    )
    r = o.c.get("/api/history/export_patient_pdf", params={"patient_name": "Pamuk"}, headers=_h(lang))
    assert (r.status_code, r.json()["detail"]) == (404, NO_SESSIONS[lang]), r.text
    assert [x.getMessage() for x in caplog.records if x.levelname in ("ERROR", "CRITICAL")] == []


def test_COUNTER_a_real_report_fault_is_still_written_to_the_log(o, caplog, monkeypatch):
    from pemf_backend.api import api_server
    from pemf_backend.api.history_router import get_pdf_gen

    class Broken:
        def generate_patient_report(self, **_k):
            raise RuntimeError("yazı tipi yok")

    monkeypatch.setitem(api_server.app.dependency_overrides, get_pdf_gen, Broken)
    r = o.c.get("/api/history/export_patient_pdf", params={"patient_name": "Pamuk"}, headers=_h("tr"))
    assert r.status_code == 500 and "yazı tipi" not in r.text
    assert ["yazı tipi yok" in x.getMessage() for x in caplog.records if x.levelname == "ERROR"] == [True]


def test_bulk_delete_of_analyses_skips_an_impossible_number(o):
    mine = o.db.add_ai_analysis(mode="vet", module_id="landmark", operator_email="vet@ornek.com")
    assert o.db.delete_ai_analyses_bulk([mine, HUGE, -HUGE], "vet@ornek.com") == [mine]


VISION = "landmark segmentation thermal reticulocytes em_fantom em_petri kidney_ct histopath scratch cat_organ".split()
INTAKES = [(f"/api/ai/vision/{m}", "image_base64", NO_IMAGE) for m in VISION] + [
    ("/api/ai/sound/cat", "audio_base64", NO_SOUND)
]


@pytest.mark.parametrize("delegated", [False, True], ids=["embedded", "service"])
@pytest.mark.parametrize("sent", [None, "bozuk###"], ids=["nothing", "broken"])
@pytest.mark.parametrize("path,field,text", INTAKES, ids=[p.rsplit("/", 1)[1] for p, _f, _t in INTAKES])
def test_CRITICAL_missing_media_does_not_blame_the_model(o, monkeypatch, path, field, text, sent, delegated):
    from pemf_backend.api import ai_router

    monkeypatch.setattr(ai_router, "ai_service_enabled", lambda: delegated)
    for lang in ("tr", "en"):
        r = o.c.post(path, data={field: sent} if sent else {"explain": "false"}, headers=_h(lang))
        assert r.status_code == 400 and text[lang] in r.json()["detail"], f"{r.status_code} {r.text[:200]}"


@pytest.mark.parametrize("path", [p for p, _f, _t in INTAKES])
def test_missing_media_is_not_written_to_the_log_as_a_fault(o, caplog, path):
    """Destek paketi günlüğü taşır: gelmeyen fotoğraf «model hatası» dökümü bırakmaz."""
    o.c.post(path, data={"explain": "false"})
    assert [r.levelname for r in caplog.records if r.levelname in ("ERROR", "CRITICAL")] == []


@pytest.mark.parametrize("sent", ["", "bozuk###"])
def test_broken_rna_table_says_choose_a_file(o, sent):
    r = o.c.post("/api/ai/rna/kidney", data={"csv_base64": sent} if sent else {"explain": "false"})
    assert (r.status_code, r.json()["detail"]) == (400, "CSV verisi bulunamadı — bir .csv dosyası seçin."), r.text


@pytest.mark.parametrize("seconds,cell", [(7.421999931335449, "7,4"), (600.0, "600,0"), (None, "")])
def test_coil_file_rounds_the_duration(o, seconds, cell):
    sid = o.db.start_session(treatment_mode="Manuel", patient_name="Boncuk")
    run = o.db.start_coil_run(
        sid, 1, frequency_hz=50, duty_percent=20, phase=0, intensity_mt=5, hw_type="stm", started_epoch=1.0
    )
    if seconds is not None:
        o.db.end_coil_run(run, ended_epoch=1.0 + seconds)
    row = o.c.get(f"/api/history/{sid}/coil_runs.csv", headers=_h("tr")).content.decode("utf-8-sig").splitlines()[1]
    assert row.split(";")[4].strip('"') == cell, row


@pytest.mark.parametrize(
    "lang,text",
    [
        ("tr", "İstek okunamadı. Uygulamanızı güncelleyip yeniden deneyin."),
        ("en", "The request could not be read. Update your app and try again."),
    ],
)
def test_a_body_that_is_not_utf8_is_refused_in_the_users_language(o, lang, text):
    """YT-15: Windows-1254 ile yollanan Türkçe harf «There was an error parsing the body» alıyordu. Ucun kendi hatası aynen kalır."""
    body = '{"ad": "ğüş"}'.encode("cp1254")
    r = o.c.post("/api/history/delete", content=body, headers={**_h(lang), "Content-Type": "application/json"})
    assert (r.status_code, r.json()["detail"]) == (400, text), r.text
    own = o.c.post("/api/history/delete_bulk", json={"session_ids": [1], "confirm": "x"}, headers=_h(lang))
    assert own.status_code == 400 and own.json()["detail"] != text

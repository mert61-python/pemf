# -*- coding: utf-8 -*-
"""KA KP14 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — DURMA NEDENİ ZİNCİRİ ("plaka kaydı → operatör durdurdu").

BULGU: `ai_pro_drive_accounting.kapanis_duzeltmesi` yalnız son tolerans / kayıp nedenini döndürüyordu; operatör sonradan Durdur'a basınca
kayıt "Durduruldu (plaka kaydı)" kalıyor, seansı kimin kapattığı görünmüyordu.
SÖZLEŞME: kapanış operatörün durdurmasıysa (`durum == "stopped"`) ve önceden bir durdurma nedeni varsa düzeltme `kapanis = "operator"`
taşır, tek kapanış yolu bunu `session_parameters.kapanis_nedeni` olarak yazar; geçmiş / detay / CSV / PDF "Durduruldu (plaka kaydı →
operatör durdurdu)" der (TR + EN). Süre dolunca / nedensiz durdurmada zincir YOK (bugünkü metin AYNEN). Gerçek muhasebe, gerçek
TreatmentHistoryDB, gerçek uçlar. Beklenen metinler BURADA sabit.
"""

from __future__ import annotations

import csv
import io

import pytest

from pemf_testkit import cross as capraz

ZINCIR = {"tr": "Durduruldu (plaka kaydı → operatör durdurdu)", "en": "Stopped (plate moved → stopped by the operator)"}
YALIN = {"tr": "Durduruldu (plaka kaydı)", "en": "Stopped (plate moved)"}


@pytest.fixture(params=["tr", "en"])
def dil(request):
    from pemf_backend.common import translate as ceviri

    jeton = ceviri.istek_dili_var.set(request.param)
    try:
        yield request.param
    finally:
        ceviri.istek_dili_var.reset(jeton)


def _m():
    from pemf_backend.ai import ai_pro_drive_accounting

    return ai_pro_drive_accounting


def _durdurulmus(sid, durum):
    m = _m()
    m.basla(sid)
    m.surdu(sid, an=0.0)
    m.durdu(sid, m.NEDEN_PLAKA_KAYDI, an=90.0)
    return m.kapanis_duzeltmesi(sid, durum, an=300.0)


def test_KRITIK_plaka_kaydindan_SONRA_operator_durdurdu_kapanis_OPERATOR():
    d = _durdurulmus(7001, "stopped")
    assert d["durum"] == "stopped" and d["neden"] == "plaka_kaydi" and d["kapanis"] == "operator", d


def test_KARSIT_sure_DOLDU_kapanisinda_ZINCIR_yok_neden_AYNEN():
    d = _durdurulmus(7002, "completed")
    assert d["durum"] == "stopped" and d["neden"] == "plaka_kaydi" and d["kapanis"] is None, d


def test_KARSIT_enerjiliyken_operator_durdurdu_neden_YOK_zincir_YOK():
    m = _m()
    m.basla(7003)
    m.surdu(7003, an=0.0)
    m.durdu(7003, m.NEDEN_PLAKA_KAYDI, an=10.0)
    m.surdu(7003, an=20.0)  # yeniden sürülüyordu → kapanışta bobinler enerjili
    d = m.kapanis_duzeltmesi(7003, "stopped", an=200.0)
    assert d["neden"] is None and d["kapanis"] is None, d


def test_etiket_zinciri_iki_dilde_bilinmeyen_kapanis_EKLENMEZ(dil):
    from pemf_backend.session.session_status import durum_etiketi

    assert durum_etiketi("stopped", "plaka_kaydi", "operator") == ZINCIR[dil]
    assert durum_etiketi("stopped", "plaka_kaydi") == YALIN[dil]
    assert durum_etiketi("stopped", "plaka_kaydi", "uydurma") == YALIN[dil]
    assert durum_etiketi("stopped", None, "operator") == durum_etiketi("stopped"), "nedensiz zincir kurulmaz"


def _zincirli_seans(tmp_path):
    """Ürünün kapanış yazıcısıyla (`_ai_pro_duzeltmesini_yaz`) zincirli seans + zincirsiz (yalnız neden) seans."""
    from pemf_backend.api import api_server as api
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    db = TreatmentHistoryDB(tmp_path / "gecmis")
    sid = db.start_session(treatment_mode="AI Pro · Petri Kuyu · Kuyu D3", patient_name="Petri 1")
    d = _durdurulmus(7101, "stopped")
    db.end_session(sid, duration_minutes=d["sure_dk"], session_status=d["durum"])
    api._ai_pro_duzeltmesini_yaz(db, sid, d)
    yalin = db.start_session(treatment_mode="AI Pro · Petri Kuyu · Kuyu C2", patient_name="Petri 2")
    db.end_session(yalin, duration_minutes=1, session_status="stopped")
    api._ai_pro_duzeltmesini_yaz(db, yalin, {"doz_sifir": False, "neden": "plaka_kaydi"})
    return db, sid, yalin


def test_KRITIK_kapanis_PARAMETRESI_yazilir_liste_ve_DETAY_ayni_satirdan(tmp_path):
    from pemf_backend.api import history_router as h

    db, sid, yalin = _zincirli_seans(tmp_path)
    try:
        satir = {s["id"]: s for s in db.get_session_history()}
        assert satir[sid]["kapanis_nedeni"] == "operator" and satir[sid]["durdurma_nedeni"] == "plaka_kaydi"
        assert satir[yalin]["kapanis_nedeni"] is None
        assert h.get_session_full_details(sid, db=db)["session"]["kapanis_nedeni"] == "operator"
        assert h.get_session_full_details(yalin, db=db)["session"]["kapanis_nedeni"] is None
    finally:
        db.close()


def test_KRITIK_CSV_durum_sutunu_ZINCIRLI_iki_dilde(tmp_path):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as api
    from pemf_backend.api import history_router as hr

    db, sid, yalin = _zincirli_seans(tmp_path)
    api.app.dependency_overrides[hr.get_db] = lambda: db
    try:
        c = TestClient(api.app, client=("127.0.0.1", 53217))
        for d in ("tr", "en"):
            r = c.get("/api/history/export_csv", headers={"X-PEMF-Dil": d})
            assert r.status_code == 200, r.text[:200]
            tablo = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
            sutun = tablo[0].index("Durum" if d == "tr" else "Status")
            satir = {s[0]: s for s in tablo[1:]}
            assert satir[str(sid)][sutun] == ZINCIR[d] and satir[str(yalin)][sutun] == YALIN[d], (d, satir)
    finally:
        api.app.dependency_overrides.pop(hr.get_db, None)
        db.close()


def test_KRITIK_PDF_durum_satiri_ZINCIRLI(tmp_path, dil):
    fitz = capraz.paket_yoksa_atla("fitz")
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    db, sid, _ = _zincirli_seans(tmp_path)
    try:
        yol = str(tmp_path / "s.pdf")
        PDFReportGenerator(tmp_path / "gecmis").generate_session_report(session_ids=[sid], output_path=yol)
        with fitz.open(yol) as d:
            metin = " ".join(" ".join(s.get_text().split()) for s in d)
        assert ZINCIR[dil] in metin, metin[:900]
    finally:
        db.close()

# -*- coding: utf-8 -*-
"""KA KP13 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — AI PRO SÜRÜŞ AMACI (Odaklı / Hedefte en yüksek alan)
KAYIT + DETAY + PDF + GEÇMİŞ.

BULGU: amaç seans kaydına ZATEN yazılıyordu (`session_parameters.odak_amac`, Y386) ama hiçbir okuyucu göstermiyordu.
SÖZLEŞME: geçmiş listesi (`odak_amac`), seans detayı (`session.odak_amac`), CSV (SON sütun "Sürüş amacı" — eski sütun sırası aynen) ve PDF
("Sürüş amacı" satırı) AYNI kaynaktan; ad onay penceresindekiyle bayt bayt aynı (TR) / EN. Eski kayıt (parametresiz) → satır YOK / hücre boş.
Gerçek TreatmentHistoryDB (şifresiz tmp), gerçek uçlar. Beklenen metinler BURADA sabit.
"""

from __future__ import annotations

import csv
import io

import pytest

from pemf_testkit import cross as capraz

AMAC = {"tr": "Hedefte en yüksek alan", "en": "Highest field at target"}
ETIKET = {"tr": "Sürüş amacı", "en": "Drive goal"}


@pytest.fixture(params=["tr", "en"])
def dil(request):
    from pemf_backend.common import translate as ceviri

    jeton = ceviri.istek_dili_var.set(request.param)
    try:
        yield request.param
    finally:
        ceviri.istek_dili_var.reset(jeton)


def _seanslar(tmp_path):
    """AI Pro seansı (`odak_amac=en_yuksek`, ürünün yazdığı biçimde) + eski kayıt (parametresiz)."""
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    db = TreatmentHistoryDB(tmp_path / "gecmis")
    sid = db.start_session(treatment_mode="AI Pro · Petri Kuyu · Kuyu D3", patient_name="Petri 1")
    db.end_session(sid, duration_minutes=2, session_status="completed")
    db.set_session_parameter(sid, "odak_amac", "en_yuksek", "")
    eski = db.start_session(treatment_mode="AI Pro · Petri Kuyu · Kuyu C2", patient_name="Petri 2")
    db.end_session(eski, duration_minutes=1, session_status="completed")
    return db, sid, eski


def test_KRITIK_amac_GECMIS_listesi_ve_DETAY_ayni_satirdan_eski_kayitta_None(tmp_path):
    from pemf_backend.api import history_router as h

    db, sid, eski = _seanslar(tmp_path)
    try:
        satirlar = {s["id"]: s for s in db.get_session_history()}
        assert satirlar[sid]["odak_amac"] == "en_yuksek" and satirlar[eski]["odak_amac"] is None
        assert h.get_session_full_details(sid, db=db)["session"]["odak_amac"] == "en_yuksek"
        assert h.get_session_full_details(eski, db=db)["session"]["odak_amac"] is None
    finally:
        db.close()


def test_KRITIK_CSV_SON_sutun_SURUS_AMACI_iki_dilde_eski_sutunlar_AYNEN(tmp_path):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as api
    from pemf_backend.api import history_router as hr

    db, sid, eski = _seanslar(tmp_path)
    api.app.dependency_overrides[hr.get_db] = lambda: db
    try:
        c = TestClient(api.app, client=("127.0.0.1", 53217))
        for d in ("tr", "en"):
            r = c.get("/api/history/export_csv", headers={"X-PEMF-Dil": d})
            assert r.status_code == 200, r.text[:200]
            tablo = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
            assert len(tablo[0]) == 13 and tablo[0][-1] == ETIKET[d], tablo[0]
            assert tablo[0][9] == ("Durum" if d == "tr" else "Status"), "eski sütun sırası değişmez"
            satir = {s[0]: s for s in tablo[1:]}
            assert satir[str(sid)][-1] == AMAC[d] and satir[str(eski)][-1] == "", (d, satir)
    finally:
        api.app.dependency_overrides.pop(hr.get_db, None)
        db.close()


def test_KRITIK_PDF_SURUS_AMACI_satiri_eski_kayitta_YOK(tmp_path, dil):
    fitz = capraz.paket_yoksa_atla("fitz")
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    db, sid, eski = _seanslar(tmp_path)
    try:
        metin = {}
        for k in (sid, eski):
            yol = str(tmp_path / f"s{k}.pdf")
            PDFReportGenerator(tmp_path / "gecmis").generate_session_report(session_ids=[k], output_path=yol)
            with fitz.open(yol) as d:
                metin[k] = " ".join(" ".join(s.get_text().split()) for s in d)
        assert ETIKET[dil] in metin[sid] and AMAC[dil] in metin[sid], metin[sid][:900]
        assert ETIKET[dil] not in metin[eski] and AMAC[dil] not in metin[eski], metin[eski][:900]
    finally:
        db.close()


def test_surus_amaci_etiketi_BILINMEYEN_ya_da_BOS_kod_BOS(dil):
    from pemf_backend.session.session_status import surus_amaci_etiketi

    assert surus_amaci_etiketi("en_yuksek") == AMAC[dil]
    assert surus_amaci_etiketi("odakli") == {"tr": "Odaklı", "en": "Focused"}[dil]
    assert surus_amaci_etiketi(None) == "" and surus_amaci_etiketi("") == "" and surus_amaci_etiketi("uydurma") == ""


def test_sunucu_amac_adlari_ONAY_PENCERESIYLE_bayt_bayt_ayni():
    from pemf_testkit import i18n_helper as iy

    for d in ("tr", "en"):
        ui, sv = iy.katalog("arayuz", d), iy.katalog("sunucu", d)
        for kod in ("odakli", "en_yuksek"):
            assert sv[f"seans.surusAmaci.{kod}"] == ui[f"ai.pro.onay.odak.amac.{kod}"], (d, kod)

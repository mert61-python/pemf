# -*- coding: utf-8 -*-
"""BG10 · BG21 · BG62 (gerçek kullanıcı denemesi, 2.4.4) — "Excel olarak indir" dosyası ve indirilen dosyaların adı.

ÖLÇÜLEN: CSV virgül ayraçlıydı; Türkçe Windows'ta (liste ayracı ";", ondalık ",") Excel her satırı tek hücreye yığıyordu. Başlıkların bir
kısmı Türkçe harfsizdi ("Sure(dk)", "Baslangic"). Araştırma ve hayvan sahibi profilinde de sütunun adı "Hasta"ydı. Dosya adları
(`PEMF_Rapor_1_seans.pdf`, `PEMF_Gecmis.csv`) kimin, hangi günün dosyası olduğunu söylemiyordu.
Beklenen değerler burada SABİT (ürün kataloğundan okunmaz). Sunucu gerçek uygulamadır (TestClient), DB geçici."""

from __future__ import annotations

import csv
import io
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import quote

import pytest

DAY = "2026-03-05"


class _Clock(datetime):
    """Saat SABİT: gün dosya yüklenirken okunursa gece yarısını aşan koşuda beklenen tarih dünde kalır (GitHub, UTC 00:00)."""

    @classmethod
    def now(cls, tz=None):
        return cls.fromisoformat(f"{DAY}T10:20:30").replace(tzinfo=tz)


def _rows(text: str, delimiter: str) -> list:
    return list(csv.reader(io.StringIO(text), delimiter=delimiter))


@pytest.fixture
def app(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server, history_router
    from pemf_backend.common import export_format
    from pemf_backend.database import thdb_session
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    monkeypatch.setattr(export_format, "datetime", _Clock)
    monkeypatch.setattr(thdb_session, "datetime", _Clock)
    monkeypatch.setattr(history_router, "_app_data_dir", tmp_path)
    home = tmp_path / "gecmis"
    home.mkdir()
    generator = PDFReportGenerator(app_data_dir=home)
    db = generator.db
    assert isinstance(db, TreatmentHistoryDB)
    api_server.app.dependency_overrides[history_router.get_db] = lambda: db
    api_server.app.dependency_overrides[history_router.get_pdf_gen] = lambda: generator
    try:
        with TestClient(api_server.app, client=("127.0.0.1", 51021)) as client:
            yield SimpleNamespace(client=client, db=db, generator=generator, router=history_router)
    finally:
        api_server.app.dependency_overrides.pop(history_router.get_db, None)
        api_server.app.dependency_overrides.pop(history_router.get_pdf_gen, None)


def _session(db, name="Boncuk", profile="veterinarian", notes="", coils=((1, 7.8, 25.0), (2, 100.0, 50.5))):
    sid = db.start_session(treatment_mode="Manuel", patient_name=name, profil=profile)
    assert sid
    db.set_session_meta(sid, frequency_hz=7.8)
    now = _Clock.now().timestamp()
    for coil, hz, duty in coils:
        run = db.start_coil_run(
            sid, coil, frequency_hz=hz, duty_percent=duty, phase=0, intensity_mt=1.5, hw_type="stm", started_epoch=now
        )
        db.end_coil_run(run, ended_epoch=now + 12.5)
    db.end_session(sid, duration_minutes=3, patient_notes=notes or None, session_status="completed")
    return sid


def _csv(app, lang, **headers):
    r = app.client.get("/api/history/export_csv", headers={"X-PEMF-Dil": lang, **headers})
    assert r.status_code == 200, r.text
    assert r.content.startswith(b"\xef\xbb\xbf")
    return r, r.content.decode("utf-8-sig")


def test_turkish_csv_splits_into_columns_in_turkish_excel(app):
    sid = _session(app.db, notes="3.5 cm; kızarıklık, şişlik")
    _r, text = _csv(app, "tr")
    header, row = _rows(text, ";")
    assert header[:11] == [
        "ID",
        "Hasta",
        "Hedef",
        "Mod",
        "Süre(dk)",
        "Frekans(Hz)",
        "Ayarlanan(mT)",
        "Tarih",
        "Başlangıç",
        "Durum",
        "Notlar",
    ]
    by_name = dict(zip(header, row))
    assert by_name["ID"] == str(sid) and by_name["Frekans(Hz)"] == "7,8"
    assert by_name["Duty(%)"] == "25,0/50,5", "sayılardan oluşan metin de Türkçe ondalıkla yazılır"
    assert by_name["Notlar"] == "3.5 cm; kızarıklık, şişlik", "serbest metin AYNEN"
    assert by_name["Tarih"] == DAY


def test_english_csv_keeps_comma_and_point(app):
    _session(app.db)
    _r, text = _csv(app, "en")
    header, row = _rows(text, ",")
    by_name = dict(zip(header, row))
    assert by_name["Frequency(Hz)"] == "7.8" and by_name["Duty(%)"] == "25.0/50.5" and by_name["Patient"] == "Boncuk"


def test_formula_guard_stays_with_the_new_separator(app):
    _session(app.db, name="=1+1")
    _r, text = _csv(app, "tr")
    assert _rows(text, ";")[1][1] == "'=1+1"


@pytest.mark.parametrize(
    "profile, tr, en",
    [
        ("veterinarian", "Hasta", "Patient"),
        ("researcher", "Örnek", "Sample"),
        ("pet_owner", "Hayvan", "Pet"),
    ],
)
def test_name_column_speaks_the_profile_language(app, profile, tr, en):
    _session(app.db, profile=profile)
    for lang, separator, expected in (("tr", ";", tr), ("en", ",", en)):
        _r, text = _csv(app, lang, **{"X-PEMF-Profil": profile})
        header, *rows = _rows(text, separator)
        assert header[1] == expected and len(rows) == 1


def test_coil_csv_uses_the_same_format(app):
    sid = _session(app.db)
    r = app.client.get(f"/api/history/{sid}/coil_runs.csv", headers={"X-PEMF-Dil": "tr"})
    header, first, _second = _rows(r.content.decode("utf-8-sig"), ";")
    assert header[:5] == ["Bobin", "Donanım", "Başlangıç", "Bitiş", "Süre(sn)"]
    assert header[9:14] == ["Ort.Sıcaklık(C)", "Maks.Sıcaklık(C)", "Ort.Akım(A)", "Ort.Alan(mT)", "Ölçüm sayısı"]
    assert dict(zip(header, first))["Frekans(Hz)"] == "7,8"
    assert f'filename="PEMF_Bobinler_Boncuk_{DAY}_{sid}.csv"' in r.headers["content-disposition"]


def test_downloaded_history_file_says_who_and_when(app):
    _session(app.db)
    r, _t = _csv(app, "tr")
    assert f'filename="PEMF_Gecmis_Boncuk_{DAY}.csv"' in r.headers["content-disposition"]
    _session(app.db, name="Pamuk")
    r, _t = _csv(app, "en")
    assert f'filename="PEMF_History_{DAY}.csv"' in r.headers["content-disposition"], "karışık hastada ad yazılmaz"


def test_turkish_patient_name_survives_in_the_header(app):
    _session(app.db, name="Şeker Işıl")
    r, _t = _csv(app, "tr")
    assert f"filename*=utf-8''{quote(f'PEMF_Gecmis_Şeker_Işıl_{DAY}.csv')}" in r.headers["content-disposition"]


def test_saved_files_use_the_same_names(app):
    one = _session(app.db)
    saved = app.client.get("/api/history/export_csv?kaydet=1", headers={"X-PEMF-Dil": "tr"}).json()
    assert saved["ad"] == f"PEMF_Gecmis_Boncuk_{DAY}.csv"
    saved = app.client.get(f"/api/history/{one}/coil_runs.csv?kaydet=1", headers={"X-PEMF-Dil": "en"}).json()
    assert saved["ad"] == f"PEMF_Coils_Boncuk_{DAY}_{one}.csv"
    saved = app.client.get(f"/api/history/export_pdf?session_ids={one}&kaydet=1", headers={"X-PEMF-Dil": "tr"}).json()
    assert saved["ad"] == f"PEMF_Rapor_Boncuk_{DAY}.pdf"


def test_same_name_again_is_told_apart_by_the_clock(app, monkeypatch):
    """2.4.5 göz R1-34, R2-32: aynı gün ikinci dosyanın adı 13 haneli sayıyla bitiyordu. Saatiyle ayrılır; hiçbiri öncekinin üstüne yazılmaz."""
    from pemf_backend.api import history_router

    one = _session(app.db)
    gercek = history_router.time.strftime
    monkeypatch.setattr(history_router.time, "strftime", lambda f, *a: "10-15" if f == "%H-%M" else gercek(f, *a))
    saved = [
        app.client.get(f"/api/history/export_pdf?session_ids={one}&kaydet=1", headers={"X-PEMF-Dil": "tr"}).json()
        for _ in range(4)
    ]
    root = f"PEMF_Rapor_Boncuk_{DAY}"
    assert [s["ad"] for s in saved] == [
        f"{root}.pdf",
        f"{root}_10-15.pdf",
        f"{root}_10-15_2.pdf",
        f"{root}_10-15_3.pdf",
    ]
    assert all(Path(s["yol"]).stat().st_size == s["bayt"] > 0 for s in saved)


def test_ai_report_name_says_animal_and_analysis_day(app, monkeypatch):
    """Yapay zekâ raporu: hayvanın adı + ANALİZİN günü + kayıt no; bilgisayara kaydedilen dosya da aynı adla."""
    from pemf_backend.api import api_server

    monkeypatch.setattr(api_server, "_get_treatment_db", lambda: app.db)
    aid = app.db.add_ai_analysis(
        mode="pet_owner", module_id="landmark", module_label="FGS", patient_name="Şeker", result_summary="ok"
    )
    with app.db._get_connection() as conn:
        conn.execute("UPDATE ai_analyses SET created_at='2026-11-05T10:00:00' WHERE id=?", (aid,))
        conn.commit()
    r = app.client.get(f"/api/ai/log/{aid}/pdf", headers={"X-PEMF-Dil": "tr"})
    assert r.status_code == 200, r.text
    assert quote(f"PEMF_Yapay_Zeka_Şeker_2026-11-05_{aid}.pdf") in r.headers["content-disposition"]
    saved = app.client.get(f"/api/ai/log/{aid}/pdf?kaydet=1", headers={"X-PEMF-Dil": "en"}).json()
    assert saved["ad"] == f"PEMF_AI_Şeker_2026-11-05_{aid}.pdf"


def test_browser_on_another_origin_can_read_the_file_name(app):
    """Arayüz başka kökenden açıkken (bir cihazın ekranından ötekine bağlanınca) tarayıcı `Content-Disposition`'ı yalnız izinliyse
    okur; okuyamazsa dosya arayüzün yedek adıyla ("PEMF_Hasta_Raporu.pdf", hayvan ve gün yok) iner."""
    _session(app.db)
    r = app.client.get("/api/history/export_csv", headers={"Origin": "http://192.168.1.20:8000", "X-PEMF-Dil": "tr"})
    assert r.headers.get("access-control-allow-origin") == "http://192.168.1.20:8000", "ölçüm aracı: köken geçmedi"
    exposed = [h.strip().lower() for h in r.headers.get("access-control-expose-headers", "").split(",")]
    assert "content-disposition" in exposed, exposed


def test_report_name_counts_sessions_and_drops_mixed_names(app):
    first, second, other = _session(app.db), _session(app.db), _session(app.db, name="Pamuk")

    def _name(ids, lang):
        r = app.client.get(f"/api/history/export_pdf?session_ids={ids}", headers={"X-PEMF-Dil": lang})
        assert r.status_code == 200
        return r.headers["content-disposition"]

    assert f'"PEMF_Rapor_Boncuk_2_seans_{DAY}.pdf"' in _name(f"{first},{second}", "tr")
    assert f'"PEMF_Report_3_sessions_{DAY}.pdf"' in _name(f"{first},{second},{other}", "en")
    r = app.client.get("/api/history/export_patient_pdf?patient_name=Boncuk", headers={"X-PEMF-Dil": "tr"})
    assert f'"PEMF_Rapor_Boncuk_{DAY}.pdf"' in r.headers["content-disposition"]


def test_report_of_one_old_session_carries_the_session_day(app):
    sid = _session(app.db)
    with app.db._get_connection() as conn:
        conn.execute("UPDATE treatment_sessions SET session_date = '2026-11-05' WHERE id = ?", (sid,))
        conn.commit()
    r = app.client.get(f"/api/history/export_pdf?session_ids={sid}", headers={"X-PEMF-Dil": "tr"})
    assert '"PEMF_Rapor_Boncuk_2026-11-05.pdf"' in r.headers["content-disposition"]


def test_report_is_given_even_if_its_name_cannot_be_read(app, monkeypatch):
    sid = _session(app.db)
    real = app.db.get_session_history

    def _broken(*a, **k):
        if k.get("internal_full") and k.get("limit") == 1 and _broken.armed:
            raise OSError("okunamadi")
        return real(*a, **k)

    _broken.armed = False
    built = app.generator.generate_session_report

    def _build(**k):
        out = built(**k)
        _broken.armed = True
        return out

    monkeypatch.setattr(app.db, "get_session_history", _broken)
    monkeypatch.setattr(app.generator, "generate_session_report", _build)
    r = app.client.get(f"/api/history/export_pdf?session_ids={sid}", headers={"X-PEMF-Dil": "tr"})
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    assert f'"PEMF_Rapor_{DAY}.pdf"' in r.headers["content-disposition"]


def test_file_name_parts(monkeypatch):
    from pemf_backend.common import export_format as ef
    from pemf_backend.common import translate as ceviri

    monkeypatch.setattr(ef, "datetime", _Clock)
    token = ceviri.istek_dili_var.set("tr")
    try:
        assert ef.file_name("rapor", "pdf", names=["../..\\C:*Ali  Can 🐶"], day="2026-12-28 10:00") == (
            "PEMF_Rapor_C_Ali_Can_2026-12-28.pdf"
        )
        assert ef.file_name("rapor", "pdf", names=["", None], day=datetime(2026, 1, 2)) == "PEMF_Rapor_2026-01-02.pdf"
        assert ef.file_name("rapor", "pdf", names=["a" * 90], day="2026-12-28", count=1) == (
            f"PEMF_Rapor_{'a' * ef.NAME_LIMIT}_2026-12-28.pdf"
        )
        assert ef.file_name("gecmis", "csv", day="bozuk") == f"PEMF_Gecmis_{DAY}.csv"
    finally:
        ceviri.istek_dili_var.reset(token)


def test_csv_writer_cells():
    from pemf_backend.common.export_format import CsvWriter, csv_safe

    out = io.StringIO()
    w = CsvWriter(out, "tr")
    w.writerow([1.5, 2, None, "3.5", True])
    assert out.getvalue() == "1,5;2;;3.5;True\r\n"
    assert w.number(None) == "" and w.number("7.8–100") == "7,8–100"
    assert CsvWriter(io.StringIO(), "en").number(1.5) == "1.5"
    assert [csv_safe(x) for x in (None, "-5", "+1", "@a", "\tx", "ad")] == ["", "'-5", "'+1", "'@a", "'\tx", "ad"]


def test_measured_field_file_uses_the_language_it_was_opened_with(monkeypatch, tmp_path):
    """Seansın saniyelik alan CSV'si ("Seans CSV" klasörü) aynı kurala uyar; dil seans sırasında değişse de dosya tek biçimde biter."""
    from pemf_backend.common import translate as ceviri
    from pemf_backend.session import session_field_log as sak

    monkeypatch.setattr(sak, "seans_csv_dizini", lambda: (tmp_path, "test"))
    recorder = sak.SeansAlanKaydi()
    token = ceviri.istek_dili_var.set("tr")
    try:
        path = recorder.seans_basladi("s1", {"seans_no": 7, "frequency": 7.8})
        ceviri.istek_dili_var.set("en")
        recorder.olcum(3, 12.345)
        recorder.seans_bitti("bitti")
    finally:
        ceviri.istek_dili_var.reset(token)
    rows = _rows(path.read_text(encoding="utf-8-sig"), ";")
    assert ["# frequency", "7,8"] in rows and ["# seans_tepe_mt", "12,345"] in rows
    measured = rows[rows.index(sak.CSV_BASLIKLARI) + 1]
    assert measured[2:4] == ["3", "12,345"]

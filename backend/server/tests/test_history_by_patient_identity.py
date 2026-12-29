# -*- coding: utf-8 -*-
"""Seans geçmişi ve hasta raporu hastayı KİMLİĞİYLE bulur (`patient_uuid`), adıyla değil.

Ölçülen kusur: hasta süzgeci `q=<ad>` ile gidiyordu; aynı adlı iki hayvanın ve notunda o ad geçen başka hayvanın seansları tek listede
geliyordu. `export_patient_pdf` da aynı adlı iki hayvanı tek raporda birleştiriyordu. Kimliksiz eski seans yalnız adı TEK hastaya
çözülüyorsa o hastanındır (AI geçmişindeki kural). Hasta defteri ve geçmiş gerçek sınıflardır, dosyaları geçici."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import cross as capraz

VET = {"X-PEMF-Profil": "veterinarian"}


@pytest.fixture
def o(tmp_path, monkeypatch):
    from pemf_backend.api import api_server, history_router
    from pemf_backend.database.patient_database import PatientDatabase
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    monkeypatch.delenv("PEMF_MASK_HISTORY_PII", raising=False)
    registry = PatientDatabase(str(tmp_path / "patients.db"))
    monkeypatch.setattr("pemf_backend.database.patient_database.get_patient_database", lambda *a, **k: registry)
    monkeypatch.setattr(history_router, "_app_data_dir", tmp_path)
    home = tmp_path / "gecmis"
    home.mkdir()
    generator = PDFReportGenerator(app_data_dir=home)
    overrides = api_server.app.dependency_overrides
    overrides[history_router.get_db] = lambda: generator.db
    overrides[history_router.get_pdf_gen] = lambda: generator
    try:
        client = TestClient(api_server.app, client=("127.0.0.1", 51262))
        yield SimpleNamespace(c=client, db=generator.db, registry=registry, tmp=tmp_path)
    finally:
        overrides.pop(history_router.get_db, None)
        overrides.pop(history_router.get_pdf_gen, None)


def _patient(o, name="Boncuk") -> str:
    return o.registry.add_patient({"name": name, "species": "Kedi"})


def _session(o, name="Boncuk", uuid=None, *, notes="", profile="veterinarian") -> int:
    """`uuid` yoksa kimliksiz eski seans."""
    sid = o.db.start_session("Manuel", patient_name=name, profil=profile)
    if uuid:
        o.db.set_session_meta(sid, patient_id=o.db.upsert_patient({"name": name, "patient_uuid": uuid}))
    o.db.end_session(sid, duration_minutes=3, patient_notes=notes or None, session_status="completed")
    return sid


def _ids(o, headers=VET, **params) -> list[int]:
    r = o.c.get("/api/history/", params=params, headers=headers)
    assert r.status_code == 200, r.text
    return [s["id"] for s in r.json()]


# ── geçmiş listesi ───────────────────────────────────────────────────────────────────────────────────────────────────────────


def test_two_animals_with_the_same_name_do_not_share_a_history(o):
    first, second = _patient(o), _patient(o)
    a, b = _session(o, uuid=first), _session(o, uuid=second)
    _session(o, "Pamuk", _patient(o, "Pamuk"), notes="Boncuk ile aynı evde")
    assert len(_ids(o, q="Boncuk")) == 3, "ölçüm aracı: adla süzmek üçünü de getiriyordu"
    assert _ids(o, patient_uuid=first) == [a]
    assert _ids(o, patient_uuid=second) == [b]


def test_an_old_session_without_identity_belongs_to_the_only_patient_with_that_name(o):
    ihsan = _patient(o, "İhsan")
    old = _session(o, "ihsan ")
    new = _session(o, "İhsan", ihsan)
    _session(o, "İhsancan")
    _session(o, "Pamuk")
    assert _ids(o, patient_uuid=ihsan) == [new, old]


def test_an_old_session_is_not_guessed_when_two_patients_have_that_name(o):
    first, second = _patient(o), _patient(o, "BONCUK")
    a = _session(o, uuid=first)
    _session(o)
    assert _ids(o, patient_uuid=first) == [a]
    assert _ids(o, patient_uuid=second) == []


def test_an_old_session_is_not_guessed_when_a_removed_patient_had_that_name(o):
    """Defterde tek "Boncuk" kaldı ama geçmişte aynı adla kimlikli başka bir hastanın seansı var: eski seans onun da olabilir."""
    removed, kept = _patient(o), _patient(o)
    gone, _old, mine = _session(o, uuid=removed), _session(o), _session(o, uuid=kept)
    assert o.registry.delete_patient(removed)
    assert _ids(o, patient_uuid=kept) == [mine]
    assert _ids(o, patient_uuid=removed) == [gone], "defterden silinen hastanın seansları kimliğiyle yine bulunur"


def test_paging_search_and_profile_stay_the_same_inside_one_patient(o):
    mine, other = _patient(o), _patient(o)
    ids = []
    for i in range(5):
        ids.insert(0, _session(o, uuid=mine, notes="sol bacak" if i % 2 else ""))
        _session(o, uuid=other, notes="sol bacak")
    research = _session(o, uuid=mine, profile="researcher")
    page = _ids(o, patient_uuid=mine, limit=2)
    assert page == ids[:2]
    assert _ids(o, patient_uuid=mine, limit=2, cursor=page[-1]) == ids[2:4]
    assert _ids(o, patient_uuid=mine, limit=2, cursor=ids[3]) == ids[4:]
    assert _ids(o, patient_uuid=mine, q="bacak") == [ids[1], ids[3]]
    assert _ids(o, {"X-PEMF-Profil": "researcher"}, patient_uuid=mine) == [research]
    assert _ids(o, {}, patient_uuid=mine) == [research, *ids]


def test_old_sessions_follow_the_same_paging_and_profile(o):
    mine = _patient(o)
    ids = [_session(o, uuid=mine if i % 2 else None) for i in range(5)][::-1]
    research = _session(o, profile="researcher")
    assert _ids(o, patient_uuid=mine, limit=2) == ids[:2]
    assert _ids(o, patient_uuid=mine, limit=2, cursor=ids[1]) == ids[2:4]
    assert _ids(o, patient_uuid=mine, limit=2, cursor=ids[3]) == ids[4:]
    assert _ids(o, {"X-PEMF-Profil": "researcher"}, patient_uuid=mine) == [research]


def test_the_name_only_adds_sessions_that_have_no_identity(o):
    """Veritabanı süzgecinin kendi sözü: ad verilse de başka kimliği olan seans gelmez."""
    mine, other = _patient(o), _patient(o)
    old, own, _others = _session(o), _session(o, uuid=mine), _session(o, uuid=other)
    rows = o.db.get_session_history(patient_uuid=mine, unidentified_name="Boncuk")
    assert [r["id"] for r in rows] == [own, old]


def test_a_client_that_sends_no_identity_sees_no_change(o):
    everything = [_session(o, uuid=_patient(o)), _session(o), _session(o, "Pamuk")]
    assert _ids(o) == everything[::-1]


def test_an_empty_identity_never_means_every_patient(o):
    _session(o, uuid=_patient(o))
    assert o.c.get("/api/history/", params={"patient_uuid": ""}, headers=VET).status_code == 422
    assert _ids(o, patient_uuid="yok-boyle-kimlik") == []


def test_an_unreadable_patient_registry_is_an_error_not_a_short_list(o, monkeypatch):
    import sqlite3

    mine = _patient(o)
    _session(o, uuid=mine)

    def locked():
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(o.registry, "_get_connection", locked)
    r = o.c.get("/api/history/", params={"patient_uuid": mine}, headers={**VET, "X-PEMF-Dil": "tr"})
    assert (r.status_code, r.json()["detail"]) == (500, "İşlem başarısız")


# ── hasta raporu ─────────────────────────────────────────────────────────────────────────────────────────────────────────────


def _report(o, lang="tr", **params):
    return o.c.get("/api/history/export_patient_pdf", params=params, headers={"X-PEMF-Dil": lang})


def _text(r) -> str:
    fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF yok -> PDF metni cikarilamaz")
    assert r.status_code == 200, r.text[:300]
    with fitz.open(stream=r.content, filetype="pdf") as d:
        return " ".join("\n".join(p.get_text() for p in d).split())


@pytest.mark.parametrize(
    ("lang", "expected"),
    [
        pytest.param(
            "tr",
            "Rapor hazırlanmadı: bu adla birden çok hasta kayıtlı, seansları birbirine karışırdı. "
            "Geçmiş ekranında yalnız istediğiniz hastanın seanslarını seçip raporu oradan alın.",
            id="tr",
        ),
        pytest.param(
            "en",
            "The report was not created: more than one patient has this name, so their sessions would be mixed. "
            "On the History screen, select only the sessions of the patient you want and create the report there.",
            id="en",
        ),
    ],
)
def test_a_report_by_name_is_refused_when_two_patients_have_that_name(o, lang, expected):
    _session(o, uuid=_patient(o))
    _session(o, uuid=_patient(o))
    r = _report(o, lang, patient_name="boncuk")
    assert (r.status_code, r.json()["detail"]) == (409, expected)
    assert not list((o.tmp / "temp_reports").glob("*.pdf"))


def test_a_report_by_name_is_refused_when_only_old_sessions_or_a_removed_patient_make_it_unclear(o):
    _patient(o), _patient(o)
    _session(o)
    assert _report(o, patient_name="Boncuk").status_code == 409, "kimliksiz seans iki hastadan hangisinin belli değil"
    removed, kept = _patient(o, "Pamuk"), _patient(o, "Pamuk")
    _session(o, "Pamuk", removed), _session(o, "Pamuk", kept)
    assert o.registry.delete_patient(removed)
    assert _report(o, patient_name="Pamuk").status_code == 409, "geçmişte iki ayrı Pamuk var"


def test_a_report_with_identity_holds_only_that_patient(o):
    first, second = _patient(o), _patient(o)
    for uuid, note in ((first, "birincinin notu"), (second, "ikincinin notu"), (second, "ikincinin ikinci notu")):
        _session(o, uuid=uuid, notes=note)
    one, two = (
        _report(o, patient_name="Boncuk", patient_uuid=first),
        _report(o, patient_name="Boncuk", patient_uuid=second),
    )
    assert "Toplam Seans Sayısı 1" in _text(one)
    assert "Toplam Seans Sayısı 2" in _text(two)


def test_the_name_on_a_report_comes_from_the_identity(o):
    """İstemci başka bir ad gönderse de belge başka hastanın adını taşımaz; defterden silinmişse gönderilen ad kalır."""
    mine = _patient(o)
    _session(o, uuid=mine)
    r = _report(o, patient_name="Pamuk", patient_uuid=mine)
    assert "HASTA RAPORU: BONCUK" in _text(r) and "PAMUK" not in _text(r).upper()
    assert 'filename="PEMF_Rapor_Boncuk_' in r.headers["content-disposition"]
    assert o.registry.delete_patient(mine)
    assert "HASTA RAPORU: BONCUK" in _text(_report(o, patient_name="Boncuk", patient_uuid=mine))


def test_a_report_by_name_still_works_for_a_single_patient(o):
    mine = _patient(o)
    _session(o, uuid=mine), _session(o)
    assert "Toplam Seans Sayısı 2" in _text(_report(o, patient_name="Boncuk"))
    assert "Toplam Seans Sayısı 2" in _text(_report(o, patient_name="Boncuk", patient_uuid=mine))
    assert _report(o, patient_name="Boncuk", patient_uuid="").status_code == 422

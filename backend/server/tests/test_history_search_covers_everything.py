# -*- coding: utf-8 -*-
"""BG8: seans geçmişinde arama kaydın TAMAMINDA yapılır (`GET /api/history/?q=`), yüklenmiş 50 satırda değil.

Ölçülen kusur: 13 seansı olan hasta için arama "12" buluyordu; listede "25.12.2026" görünen gün aranınca hiç bulunmuyordu."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def o(tmp_path, monkeypatch):
    from pemf_backend.api import api_server as a
    from pemf_backend.api import history_router
    from pemf_backend.database import sqlcipher_util as su
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    monkeypatch.setattr(su, "get_sqlcipher_key", lambda *x, **k: "")
    monkeypatch.setattr(TreatmentHistoryDB, "_get_sqlcipher_key_legacy", lambda self: "")
    db = TreatmentHistoryDB(tmp_path)
    a.app.dependency_overrides[history_router.get_db] = lambda: db
    try:
        yield SimpleNamespace(db=db, c=TestClient(a.app))
    finally:
        a.app.dependency_overrides.pop(history_router.get_db, None)
        db.close()


def _session(o, name, *, day="2026-12-25", notes="", profile="veterinarian") -> int:
    sid = o.db.start_session("Manuel", patient_name=name, profil=profile)
    with o.db._get_connection() as c:
        c.execute("UPDATE treatment_sessions SET session_date = ?, patient_notes = ? WHERE id = ?", (day, notes, sid))
        c.commit()
    return sid


def _names(o, q, **params):
    r = o.c.get("/api/history/", params={"q": q, **params}, headers={"X-PEMF-Profil": "veterinarian"})
    assert r.status_code == 200, r.text
    return [s["patient_name"] for s in r.json()]


def test_all_matching_sessions_are_found_even_behind_newer_ones(o):
    for _ in range(13):
        _session(o, "Boncuk")
    for i in range(60):
        _session(o, f"Kedi {i}")
    assert len(_names(o, "boncuk")) == 13
    assert len(_names(o, "", limit=50)) == 50 and len(_names(o, "  ")) == 73, "boş arama süzüyor"


@pytest.mark.parametrize("q", ["25.12.2026", "25/12/2026", "2026-12-25", "12.2026", " 25.12 "])
def test_a_date_is_found_the_way_the_screen_writes_it(o, q):
    _session(o, "Aynı gün", day="2026-12-25")
    _session(o, "Başka gün", day="2026-11-04")
    assert _names(o, q) == ["Aynı gün"]


def test_a_date_without_leading_zeros_and_a_text_date_are_found(o):
    _session(o, "Ocak", day="2027-01-05")
    _session(o, "Bozuk", day="tarih yok")
    assert _names(o, "5.1.2027") == ["Ocak"]
    assert _names(o, "tarih yok") == ["Bozuk"]


def test_name_and_notes_follow_the_turkish_letter_rule(o):
    _session(o, "IŞIK")
    _session(o, "İnci", notes="Sol arka bacak")
    assert _names(o, "ışık") == ["IŞIK"]
    assert _names(o, "inci") == ["İnci"]
    assert _names(o, "BACAK") == ["İnci"]
    assert _names(o, "yok böyle biri") == []


@pytest.mark.parametrize("q", ["ayse", "AYSE", "  Ayse   nur ", "ayşe"])
def test_a_name_typed_without_turkish_letters_is_found_behind_newer_sessions(o, q):
    """BG13: "ayse" yazan hekim ilk 50 seanstan eski "Ayşe Nur"u da bulur; harfleri benzemeyen ad gelmez."""
    _session(o, "Ayşe Nur")
    for name in ["Ayla Nur", "Boncuk", "Ay se"] * 20:
        _session(o, name)
    assert _names(o, q, limit=50) == ["Ayşe Nur"]


@pytest.mark.parametrize(
    "q, name, found",
    [
        ("isik", "IŞIK", True),
        ("ISIK", "ışık", True),
        ("dugum", "Düğüm", True),
        ("s\u0327irin", "Şirin", True),
        ("şirin", "Sirin", True),
        ("sirin", "Şerif", False),
        ("ayse", "Ay şe", False),
    ],
)
def test_similar_letters_follow_the_screen_rule(o, q, name, found):
    """Kural arayüzle aynı (`frontend/ui/src/utils/searchTier.ts`): ı → i, sonra aksanlar düşer; boşluk ve harf sırası korunur."""
    _session(o, name)
    assert _names(o, q) == ([name] if found else [])


def test_similar_names_do_not_hide_an_older_exact_match(o):
    """Tam eşleşen eski kayıt, 60 benzer yazılışın ardında da sonraki sayfada gelir; son sayfa `limit`ten kısadır."""
    exact = _session(o, "Ayse")
    similar = [_session(o, "Ayşe") for _ in range(60)]
    pages, cursor = [], None
    while not pages or len(pages[-1]) == 25:
        assert len(pages) < 5, "sayfalama bitmiyor"
        params = {"q": "ayse", "limit": 25, **({"cursor": cursor} if cursor else {})}
        pages.append([s["id"] for s in o.c.get("/api/history/", params=params).json()])
        cursor = pages[-1][-1]
    assert [len(p) for p in pages] == [25, 25, 11]
    assert sum(pages, []) == [*reversed(similar), exact]


def test_search_stays_inside_the_profile(o):
    _session(o, "Pamuk")
    _session(o, "Pamuk örneği", profile="researcher")
    assert _names(o, "pamuk") == ["Pamuk"]


def test_pages_continue_from_the_last_row(o):
    ids = [_session(o, "Boncuk") for _ in range(7)]
    first = o.c.get("/api/history/", params={"q": "boncuk", "limit": 4}).json()
    rest = o.c.get("/api/history/", params={"q": "boncuk", "limit": 4, "cursor": first[-1]["id"]}).json()
    assert [s["id"] for s in first + rest] == sorted(ids, reverse=True)
    assert len(rest) == 3, "son sayfa kısa gelmeli (devamı yok işareti)"


def test_the_scan_continues_past_one_database_page(monkeypatch):
    from pemf_backend.session import history_search as hs

    rows = [{"id": i, "patient_name": "Boncuk" if i in (1, 9) else "X", "session_date": None} for i in range(10, 0, -1)]
    calls = []

    def get_session_history(limit, before_id=None, profil=None):
        calls.append((before_id, profil))
        return [r for r in rows if before_id is None or r["id"] < before_id][:limit]

    monkeypatch.setattr(hs, "_PAGE", 4)
    found = hs.find_sessions(SimpleNamespace(get_session_history=get_session_history), "boncuk", limit=3, profile="p")
    assert [s["id"] for s in found] == [9, 1]
    assert calls == [(None, "p"), (7, "p"), (3, "p")]


def test_a_too_long_query_is_refused(o):
    assert o.c.get("/api/history/", params={"q": "a" * 201}).status_code == 422

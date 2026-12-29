# -*- coding: utf-8 -*-
"""DS-03 (INC-D-80 · R4a-18 VG-1): AI geçmişi sorgusu düşünce (veritabanı açık ama kilitli / bozuk) `get_ai_analyses` istisnayı yutup
boş liste dönüyordu → `/api/ai/log` "success" + [] veriyor, ekran "kayıt yok" diyordu; tek kayıt ve PDF ucu da "bulunamadı" (404)
diyordu. SÖZLEŞME: okuma hatası çağırana iletilir; liste "error" (ekran "okunamadı" der), tek kayıt ve PDF 503 + ne yapılacağı.
Gerçek uçlar + gerçek tedavi DB'si; arıza en altta (SQL yürütmesi)."""

from __future__ import annotations

import sqlite3
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient


class _LockedConnection:
    """AI geçmişini okuyan SELECT'te "database is locked" verir; geri kalan her şey gerçek bağlantıda."""

    def __init__(self, conn):
        self._c = conn

    def __getattr__(self, name):
        return getattr(self._c, name)

    def cursor(self):
        return _LockedCursor(self._c.cursor())


class _LockedCursor:
    def __init__(self, cur):
        self._c = cur

    def __getattr__(self, name):
        return getattr(self._c, name)

    def execute(self, sql, *args):
        if "FROM ai_analyses" in sql and sql.lstrip().startswith("SELECT id, created_at"):
            raise sqlite3.OperationalError("database is locked")
        return self._c.execute(sql, *args)


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_backend.api import api_server as a
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    db = TreatmentHistoryDB(tmp_path / "gecmis")
    monkeypatch.setattr(a, "_get_treatment_db", lambda: db)
    aid = db.add_ai_analysis(mode="vet", module_id="petri", module_label="Petri", result_summary="kuyu C6")
    assert aid

    def breakdown():
        real = db._create_connection
        db.close_connections()
        monkeypatch.setattr(db, "_create_connection", lambda: _LockedConnection(real()))

    try:
        with TestClient(a.app, client=("127.0.0.1", 50100)) as c:
            yield SimpleNamespace(a=a, db=db, c=c, aid=aid, breakdown=breakdown)
    finally:
        db.close_connections()


def _t(key, lang="tr"):
    from pemf_backend.common import translate as ceviri

    return ceviri.t(key, dil=lang)


def test_CRITICAL_list_says_ERROR_not_empty_success(o):
    assert len(o.c.get("/api/ai/log").json()["data"]) == 1  # ön koşul: kayıt var
    o.breakdown()
    r = o.c.get("/api/ai/log")
    assert r.status_code == 200 and r.json()["status"] == "error", f"okuma hatası 'kayıt yok' gibi döndü: {r.json()}"
    assert r.json()["data"] == [] and "locked" not in r.text


@pytest.mark.parametrize("path", ["/api/ai/log/{}", "/api/ai/log/{}/pdf"])
@pytest.mark.parametrize("lang", ["tr", "en"])
def test_CRITICAL_single_record_read_error_is_503_not_NOT_FOUND(o, path, lang):
    o.breakdown()
    r = o.c.get(path.format(o.aid), headers={"X-PEMF-Dil": lang})
    assert r.status_code == 503, f"okunamayan kayıt {r.status_code}: {r.text[:200]}"
    assert r.json()["detail"] == _t("ai.hata.kayitOkunamadi", lang) and "locked" not in r.text


@pytest.mark.parametrize("path", ["/api/ai/log/{}", "/api/ai/log/{}/pdf"])
def test_missing_record_is_still_404(o, path):
    r = o.c.get(path.format(o.aid + 50))
    assert r.status_code == 404 and r.json()["detail"] == _t("ai.hata.analizYok")
    assert o.c.get(path.format(o.aid)).status_code == 200


def test_message_says_the_record_is_not_deleted_and_what_to_do():
    tr, en = _t("ai.hata.kayitOkunamadi"), _t("ai.hata.kayitOkunamadi", "en")
    assert "silinmedi" in tr and "yeniden deneyin" in tr
    assert "not been deleted" in en and "try again" in en

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Testin açtığı veritabanı o test biterken kapanır; kalan bağlantı sonraki testin süre ölçümü sırasında çöp toplamayla ölmez.

NEDEN: `ai_pro_rig` her testte yeni bir `TreatmentHistoryDB` açıp kapatmıyordu. WAL kipindeki son bağlantının kapanışı diske yazar; disk
doluyken CI'da saniyeler sürdü ve ACİL DURDUR süre testleri (sınır 1,0 / 3,0 sn) ara sıra kırmızı oldu (52670810642, 52699862979).
"""

from __future__ import annotations

import gc
import threading
import weakref
from types import SimpleNamespace

from pemf_backend.common import off_loop_write
from pemf_backend.database.patient_database import PatientDatabase
from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

from pemf_testkit import ai_pro_rig, open_databases, plugin


def _teardown_hook():
    item = SimpleNamespace(nodeid="tools/ci/tests/test_x.py::test_y")
    plugin.pytest_runtest_teardown(item, item)


def test_CRITICAL_rig_teardown_closes_its_database(monkeypatch, tmp_path):
    o = ai_pro_rig.kur(monkeypatch, tmp_path)
    assert o.db._live_conns, "aparat: düzenek bağlantı açmadı, test kör"
    o.geri()
    assert not o.db._live_conns
    assert not (tmp_path / "gecmis" / "pemf_treatment_history.db-wal").exists(), "WAL duruyor: bağlantı kapanmadı"


def test_CRITICAL_database_left_open_by_a_test_closes_in_the_teardown_hook(tmp_path):
    history = TreatmentHistoryDB(tmp_path / "gecmis")
    patients = PatientDatabase(str(tmp_path / "patients.db"))
    with patients._get_connection():
        pass
    assert history._live_conns and patients._local.conn is not None, "aparat: bağlantı açılmadı, test kör"
    _teardown_hook()
    assert not history._live_conns and patients._local.conn is None


def _start_slow_query(database, started, release):
    """Bağlantıyı tutup `release` gelene dek deyimin içinde bekler (SQL işlevi her satırda çağrılır)."""

    def query():
        with database._get_connection() as conn:
            conn.create_function("hold", 0, lambda: (started.set(), release.wait(20), 1)[2])
            return conn.execute("select hold()").fetchone()[0]

    return query


def test_CRITICAL_rig_teardown_waits_for_the_background_writer(monkeypatch, tmp_path):
    """AI Pro koşu kaydı arka planda yazılırken düzenek kapanırsa bağlantı yazanın altından kapanmaz (süreç erişim ihlaliyle ölüyordu)."""
    o = ai_pro_rig.kur(monkeypatch, tmp_path)
    started, release, seen = threading.Event(), threading.Event(), []
    query = _start_slow_query(o.db, started, release)
    off_loop_write.arka_planda(lambda: seen.append(query()))
    assert started.wait(10), "aparat: yazım başlamadı"
    threading.Timer(0.3, release.set).start()
    real_close = o.db.close_connections
    monkeypatch.setattr(o.db, "close_connections", lambda: (seen.append("closed"), real_close()))
    o.geri()
    assert seen == [1, "closed"], "bağlantı, yazım sürerken kapatıldı"
    assert not o.db._live_conns


def test_CRITICAL_connection_in_use_by_another_thread_is_left_for_the_next_hook(monkeypatch, tmp_path):
    history = TreatmentHistoryDB(tmp_path / "gecmis")
    started, release, seen = threading.Event(), threading.Event(), []
    query = _start_slow_query(history, started, release)
    worker = threading.Thread(target=lambda: seen.append(query()), daemon=True)
    worker.start()
    assert started.wait(10), "aparat: sorgu başlamadı"
    closes = []
    monkeypatch.setattr(history, "close_connections", lambda: closes.append(1))
    try:
        assert open_databases.kapat() is False and not closes, "sorgu sürerken bağlantı kapatıldı"
    finally:
        release.set()
        worker.join(10)
    assert seen == [1]
    monkeypatch.undo()
    assert open_databases.kapat() is True and not history._live_conns


def test_stuck_background_writer_leaves_databases_open(monkeypatch, tmp_path):
    history = TreatmentHistoryDB(tmp_path / "gecmis")
    monkeypatch.setattr(off_loop_write, "bosalt", lambda limit: False)
    assert open_databases.kapat(history) is False and history._live_conns
    monkeypatch.undo()
    assert open_databases.kapat(history) is True and not history._live_conns


def test_database_shared_by_a_module_reopens_after_the_hook(tmp_path):
    history = TreatmentHistoryDB(tmp_path / "gecmis")
    _teardown_hook()
    assert history.is_ready() == (True, "")
    _teardown_hook()
    assert not history._live_conns, "yeniden açılan bağlantı ikinci kancada kapanmadı"


def test_half_built_database_does_not_break_the_hook(tmp_path):
    class HalfBuilt(PatientDatabase):
        def __new__(cls, *a, **k):
            cls.last = super().__new__(cls)
            return cls.last

    try:
        HalfBuilt(None)
    except Exception as e:  # kurucu bağlantı alanı oluşmadan düşer
        assert not isinstance(e, AssertionError)
    assert not hasattr(HalfBuilt.last, "_local"), "aparat: nesne yarım kalmadı, test kör"
    assert HalfBuilt.last in open_databases._acik
    _teardown_hook()


def test_tracking_does_not_keep_databases_alive_or_wrap_twice(tmp_path):
    first = TreatmentHistoryDB.__init__
    open_databases.izle()
    assert TreatmentHistoryDB.__init__ is first and first.__wrapped__.__name__ == "__init__"
    gc.collect()  # önceki testlerin ölü nesneleri sayım sırasında düşmesin
    before = set(open_databases._acik)
    history = TreatmentHistoryDB(tmp_path / "gecmis")
    assert set(open_databases._acik) - before == {history}
    history.close_connections()
    dead = weakref.ref(history)
    del history
    gc.collect()
    assert dead() is None

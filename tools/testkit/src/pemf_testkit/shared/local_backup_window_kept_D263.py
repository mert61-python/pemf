# -*- coding: utf-8 -*-
"""`test_local_backup_window_kept_D263` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import os
import shutil
import threading
from datetime import datetime, timedelta
from pathlib import Path

from pemf_testkit import fake_sqlcipher as sahte_sqlcipher

K = "D263-birincil-anahtar"
GUN = 24 * 3600


def _dbler(monkeypatch, app: Path, sifreli: bool):
    from pemf_backend.database import patient_database as pdb
    from pemf_backend.database import sqlcipher_util as su
    from pemf_backend.database import treatment_history_db as thdb

    if sifreli:
        sahte_sqlcipher.baglayici_kur("gercek", monkeypatch)
        monkeypatch.setenv("PEMF_ENCRYPT_AT_REST", "1")
        anahtar = K
    else:
        monkeypatch.delenv("PEMF_ENCRYPT_AT_REST", raising=False)
        anahtar = ""
    monkeypatch.setattr(su, "get_sqlcipher_key", lambda *a, **k: anahtar)
    monkeypatch.setattr(pdb, "get_sqlcipher_key", lambda *a, **k: anahtar)
    monkeypatch.setattr(thdb.TreatmentHistoryDB, "_get_sqlcipher_key_legacy", lambda self: "")
    tdb = thdb.TreatmentHistoryDB(app)
    sid = tdb.start_session(treatment_mode="Manuel", patient_name="D263Hasta")
    tdb.end_session(sid, duration_minutes=3)
    hdb = pdb.PatientDatabase(str(app / "patients.db"))
    hdb.add_patient({"name": "D263Hasta", "species": "Kedi"})
    return tdb, hdb


def _servis(app: Path, tdb, hdb):
    from pemf_backend.maintenance.headless_db_maintenance import HeadlessDBMaintenance

    w = object.__new__(HeadlessDBMaintenance)
    w.app_data_dir = app
    w.db = tdb
    w.patient_db = hdb
    w.maint_interval = 6 * 3600
    w.backup_interval = GUN
    w.disk_interval = 30 * 60
    w.backup_retention_keep = 14
    w._stop = threading.Event()
    w._thread = None
    return w


def _gecerli_yedekler(app: Path, tdb, hdb, gun_listesi, simdi=None):
    """`gun_listesi` gün önceye damgalı GERÇEK yedekler (ad damgası + mtime aynı gün)."""
    simdi = simdi or datetime.now()
    bdir = app / "backups"
    bdir.mkdir(exist_ok=True)
    kaynak_t = bdir / "_kaynak_t.db"
    kaynak_h = bdir / "_kaynak_h.db"
    assert tdb.create_backup(str(kaynak_t)) and hdb.create_backup(str(kaynak_h)), "aparat: kaynak yedek alınamadı"
    yollar = []
    for g in gun_listesi:
        t = simdi - timedelta(days=g)
        damga = t.strftime("%Y%m%d_%H%M%S")
        for kaynak, onek in ((kaynak_t, "pemf_treatment_history_"), (kaynak_h, "pemf_patients_")):
            p = bdir / f"{onek}{damga}.db"
            shutil.copy2(kaynak, p)
            ts = t.timestamp()
            os.utime(p, (ts, ts))
            yollar.append(p)
    kaynak_t.unlink()
    kaynak_h.unlink()
    return yollar

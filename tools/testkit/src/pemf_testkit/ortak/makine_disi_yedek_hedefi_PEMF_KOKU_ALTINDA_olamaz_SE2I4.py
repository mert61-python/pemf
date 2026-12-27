# -*- coding: utf-8 -*-
"""`test_makine_disi_yedek_hedefi_PEMF_KOKU_ALTINDA_olamaz_SE2I4` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import threading

import pytest

ZARF = "kurtarma-zarfi.enc"


@pytest.fixture
def o(temp_app_data, tmp_path, monkeypatch):
    from pemf_backend.database import sqlcipher_util as su
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.maintenance.headless_db_maintenance import HeadlessDBMaintenance

    monkeypatch.delenv("PEMF_ENCRYPT_AT_REST", raising=False)
    monkeypatch.setattr(su, "get_sqlcipher_key", lambda *a, **k: "")
    monkeypatch.setattr(TreatmentHistoryDB, "_get_sqlcipher_key_legacy", lambda self: "")
    tdb = TreatmentHistoryDB(temp_app_data)
    tdb.start_session(treatment_mode="Manuel", patient_name="SE2I4Hasta")
    w = object.__new__(HeadlessDBMaintenance)
    w.app_data_dir, w.db, w.patient_db = temp_app_data, tdb, None
    w.backup_interval, w.backup_retention_keep = 24 * 3600, 14
    w._stop, w._thread = threading.Event(), None
    bdir = temp_app_data / "backups"
    bdir.mkdir(exist_ok=True)
    yedek = bdir / "pemf_treatment_history_20261010_080000.db"
    assert tdb.create_backup(str(yedek))
    zarf = bdir / ZARF
    zarf.write_bytes(b'{"tur": "kurtarma-zarfi", "v": 1, "aparat": "SE2I4"}')
    try:
        yield type("O", (), {"w": w, "kok": temp_app_data, "dosyalar": [str(yedek), str(zarf)], "tmp": tmp_path})
    finally:
        tdb.close()

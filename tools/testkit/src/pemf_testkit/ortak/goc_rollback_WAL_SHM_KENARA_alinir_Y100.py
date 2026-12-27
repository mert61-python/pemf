# -*- coding: utf-8 -*-
"""`test_goc_rollback_WAL_SHM_KENARA_alinir_Y100` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import os
import shutil
import sqlite3
import types
from pathlib import Path

import pytest


def _duz_db(monkeypatch, app: Path):
    from pemf_backend.database import sqlcipher_util as su
    from pemf_backend.database import treatment_history_db as thdb

    monkeypatch.delenv("PEMF_ENCRYPT_AT_REST", raising=False)
    monkeypatch.setattr(su, "get_sqlcipher_key", lambda *a, **k: "")
    monkeypatch.setattr(thdb.TreatmentHistoryDB, "_get_sqlcipher_key_legacy", lambda self: "")
    db = thdb.TreatmentHistoryDB(app)
    sid = db.start_session(treatment_mode="Manuel", patient_name="Y100Taban")
    db.end_session(sid, duration_minutes=4)
    return db


def _checkpointsiz_wal_kur(db_yolu: Path, isaret: str) -> None:
    """Disk durumu: ana dosya = WAL'siz taban (son çerçeve YOK) · `-wal` = son çerçeveyi (isaret adlı seans) taşıyan gerçek WAL.
    Kapanış checkpoint'i düşmüş bir canlı DB'nin dosya düzeyindeki görüntüsüdür; açılınca SQLite `-wal`'ı uygular."""
    c = sqlite3.connect(str(db_yolu))
    c.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    c.close()
    taban = db_yolu.read_bytes()
    c = sqlite3.connect(str(db_yolu))
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("PRAGMA wal_autocheckpoint=0")
    c.execute(
        "INSERT INTO treatment_sessions (session_date, start_time, treatment_mode, patient_name, session_status) "
        "VALUES (date('now'), time('now'), 'Manuel', ?, 'completed')",
        (isaret,),
    )
    c.commit()
    wal = Path(str(db_yolu) + "-wal").read_bytes()
    c.close()  # son bağlantı: SQLite checkpoint eder ve -wal'ı siler — aşağıda "checkpoint düşmüş" hâl geri kurulur
    assert len(wal) > 32, "aparat: WAL çerçevesi yakalanamadı"
    db_yolu.write_bytes(taban)
    Path(str(db_yolu) + "-wal").write_bytes(wal)
    shm = Path(str(db_yolu) + "-shm")
    if shm.exists():
        shm.unlink()


def _goc_dusur(monkeypatch, db, isaret: str, yerine_koyma_duser: bool):
    """Göç düşer; geri alma yedeği geçiciye kopyaladığı ANDA canlı DB'yi 'checkpoint düşmüş' hâle getir; istenirse yerine koyma
    (`geçici → canlı` os.replace) WinError 32 benzeri hatayla düşer."""
    import pemf_backend.database.thdb_sema as sema

    db._set_system_setting("db_schema_version", "2", "Y100 aparat: göç zorla")

    def _goc(self):
        raise RuntimeError("Y100 aparat: göç adımı düştü")

    monkeypatch.setattr(type(db), "_ensure_schema_version", _goc)
    gercek_copy2 = sema.shutil.copy2

    def _copy2(kaynak, hedef, *a, **k):
        sonuc = gercek_copy2(kaynak, hedef, *a, **k)
        if str(hedef).endswith(".rollback.tmp"):
            _checkpointsiz_wal_kur(Path(db.db_path), isaret)
        return sonuc

    monkeypatch.setattr(sema, "shutil", types.SimpleNamespace(**{**vars(shutil), "copy2": _copy2}))
    gercek_replace = os.replace
    cagrilar = []

    def _replace(src, dst, *a, **k):
        cagrilar.append((os.path.basename(str(src)), os.path.basename(str(dst))))
        if yerine_koyma_duser and str(src).endswith(".rollback.tmp"):
            raise PermissionError(
                32, "Dosya başka bir işlem tarafından kullanıldığından işlem dosyaya erişemiyor (aparat)"
            )
        return gercek_replace(src, dst, *a, **k)

    monkeypatch.setattr(sema, "os", types.SimpleNamespace(**{**vars(os), "replace": _replace}))
    with pytest.raises(Exception):
        db._run_startup_migrations_with_rollback()
    return cagrilar

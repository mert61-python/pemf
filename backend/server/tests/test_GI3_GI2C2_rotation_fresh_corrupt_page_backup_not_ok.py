# -*- coding: utf-8 -*-
"""GI3 · GI2-C.2 (DÜŞÜK) — yedek rotasyonu ve "son yedek ne zaman" (tazelik) kararı yedeği `tam=False` (yalnız `sqlite_master`
okuması) ile doğruluyordu. Yazımda `quick_check`ten geçmiş bir yedek diskte SONRADAN bozulursa (ortadaki bir B-ağacı sayfası — bit
çürümesi / yarım yazılmış blok) GEÇERLİ sayılıyordu:
  (a) rotasyonda son N yuvasını alıp en eski SAĞLAM yedeği sildiriyordu;
  (b) en yeni yedekse tazelik onu "taze" sayıp 24 sa boyunca yeni yedeği bastırıyordu.
Kural: rotasyon / tazelik `quick_check` ile (tam) doğrular — bozuk sayfalı yedek SAYILMAZ ve SİLİNMEZ (açılamayan yedek kuralı, D2.63).

Sahte YOK: tedavi ve hasta DB'leri GERÇEK (düz SQLite, tmp kök); bozulma gerçek dosya baytlarında. Karşıt: sağlam yedekler AYNEN
geçerli, rotasyon son N'i tutar; KESİK (0 bayt) yedek kuralı değişmez."""

from __future__ import annotations

import logging
import os
import sqlite3
import threading
import time
from pathlib import Path

import pytest

_LOG = "pemf_backend.maintenance.headless_db_maintenance"


@pytest.fixture
def app(temp_app_data, monkeypatch):
    """Düz (şifresiz) kurulum: veri kökü tmp; sqlcipher anahtarı boş (bkz. test_KP_headless_db_maintenance_life_error_paths)."""
    from pemf_backend.common import path_utils
    from pemf_backend.database import patient_database as pdb
    from pemf_backend.database import sqlcipher_util as su
    from pemf_backend.database import treatment_history_db as thdb

    monkeypatch.delenv("PEMF_ENCRYPT_AT_REST", raising=False)
    monkeypatch.delenv("PEMF_BACKUP_DIR", raising=False)
    monkeypatch.setattr(su, "get_sqlcipher_key", lambda *a, **k: "")
    monkeypatch.setattr(pdb, "get_sqlcipher_key", lambda *a, **k: "")
    monkeypatch.setattr(thdb.TreatmentHistoryDB, "_get_sqlcipher_key_legacy", lambda self: "")
    monkeypatch.setattr(path_utils, "_GOC_YAPILDI", set(path_utils._GOC_YAPILDI))
    return temp_app_data


@pytest.fixture
def tdb(app):
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    db = TreatmentHistoryDB(app)
    assert not getattr(db, "at_rest_encrypted", False), "aparat: düz kurulum bekleniyordu"
    try:
        yield db
    finally:
        db.close()


@pytest.fixture
def hdb(app):
    from pemf_backend.database.patient_database import PatientDatabase

    db = PatientDatabase(str(app / "pemf_patients.db"))
    assert not db.at_rest_encrypted, "aparat: düz kurulum bekleniyordu"
    return db


def _servis(app_dir: Path, db, patient_db=None, keep=2):
    """Kurucusuz örnek (DB'ler aparattan); alanlar gerçek kurucunun ürettiği biçimde."""
    from pemf_backend.maintenance.headless_db_maintenance import HeadlessDBMaintenance

    w = object.__new__(HeadlessDBMaintenance)
    w.app_data_dir = app_dir
    w.db = db
    w.patient_db = patient_db
    w.maint_interval = 6 * 3600
    w.backup_interval = 24 * 3600
    w.disk_interval = 30 * 60
    w.backup_retention_keep = keep
    w._stop = threading.Event()
    w._thread = None
    return w


def _yedek(yol: Path, yas_sn: float | None = None, bozuk: bool = False) -> Path:
    """Gerçek SQLite yedeği (çok sayfalı); `bozuk` → ortadaki bir B-ağacı sayfası 0xFF ile ezilir (sayfa 1 = şema SAĞLAM)."""
    yol.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(str(yol))
    try:
        c.execute("PRAGMA page_size=1024")
        c.execute("CREATE TABLE treatment_sessions (id INTEGER PRIMARY KEY, patient_name TEXT, notes TEXT)")
        c.executemany(
            "INSERT INTO treatment_sessions(patient_name, notes) VALUES (?, ?)",
            [(f"hasta{i}", "x" * 200) for i in range(4000)],
        )
        c.commit()
    finally:
        c.close()
    if bozuk:
        veri = bytearray(yol.read_bytes())
        orta = (len(veri) // 1024 // 2) * 1024
        veri[orta : orta + 1024] = bytes([0xFF]) * 1024
        yol.write_bytes(bytes(veri))
    if yas_sn is not None:
        t = time.time() - yas_sn
        os.utime(yol, (t, t))
    return yol


def _oncul_bozuk(yol: Path) -> None:
    """Aparat: dosya şeması OKUNUR (eski `tam=False` onu geçerli sayar) ama `quick_check` bozukluğu GÖRÜR."""
    from pemf_backend.database import backup_file as yedek_dosyasi

    assert yedek_dosyasi.yedek_acilir_mi(yol) is True
    assert yedek_dosyasi.yedek_acilir_mi(yol, tam=True) is False


def test_GI2C2_rotasyonda_bozuk_sayfali_yedek_yuva_ALMAZ_en_eski_SAGLAM_yedek_SILINMEZ(app, tdb, caplog):
    bdir = app / "backups"
    s1 = _yedek(bdir / "pemf_treatment_history_20261201_010000.db")
    s2 = _yedek(bdir / "pemf_treatment_history_20261202_010000.db")
    bozuk = _yedek(bdir / "pemf_treatment_history_20261205_010000.db", bozuk=True)
    _oncul_bozuk(bozuk)
    w = _servis(app, tdb, keep=2)

    with caplog.at_level(logging.WARNING, logger=_LOG):
        w._rotasyon(bdir, "yerel")

    assert s1.exists(), "bozuk sayfalı yedek son-N yuvasını aldı → en eski SAĞLAM yedek silindi"
    assert s2.exists()
    assert bozuk.exists(), "açılamayan (bozuk) dolu yedek SİLİNMEZ (D2.63 kuralı)"
    uyarilar = [r.getMessage() for r in caplog.records if r.name == _LOG and r.levelno == logging.WARNING]
    assert any("ACILAMAYAN" in m and bozuk.name in m for m in uyarilar), uyarilar


def test_GI2C2_KARSIT_saglam_yedeklerde_rotasyon_son_N_i_TUTAR(app, tdb):
    bdir = app / "backups"
    s1 = _yedek(bdir / "pemf_treatment_history_20261201_010000.db")
    s2 = _yedek(bdir / "pemf_treatment_history_20261202_010000.db")
    s3 = _yedek(bdir / "pemf_treatment_history_20261205_010000.db")
    _servis(app, tdb, keep=2)._rotasyon(bdir, "yerel")
    assert not s1.exists() and s2.exists() and s3.exists()


def test_GI2C2_tazelikte_en_yeni_BOZUK_yedek_yeni_yedegi_BASTIRMAZ(app, tdb):
    bdir = app / "backups"
    _yedek(bdir / "pemf_treatment_history_20261201_010000.db", yas_sn=3 * 24 * 3600)
    bozuk = _yedek(bdir / "pemf_treatment_history_20261205_010000.db", yas_sn=3600, bozuk=True)
    _oncul_bozuk(bozuk)
    w = _servis(app, tdb)

    yas = w._en_yeni_gecerli_yedek_yasi()
    assert yas is not None and yas > 2 * 24 * 3600, f"bozuk en yeni yedek 'taze' sayıldı (yaş {yas})"
    assert w._recent_backup_exists() is False, "bozuk yedek 24 sa boyunca yeni yedeği BASTIRIYOR"


def test_GI2C2_KARSIT_saglam_taze_yedek_yeni_yedegi_BASTIRIR(app, tdb):
    bdir = app / "backups"
    _yedek(bdir / "pemf_treatment_history_20261205_010000.db", yas_sn=3600)
    w = _servis(app, tdb)
    yas = w._en_yeni_gecerli_yedek_yasi()
    assert yas is not None and yas < 2 * 3600
    assert w._recent_backup_exists() is True


def test_GI2C2_hasta_yedegi_de_hasta_DBsiyle_TAM_dogrulanir(app, tdb, hdb):
    """`pemf_patients_*` yedekleri hasta DB'sine sorulur — o kol da tam doğrular (rotasyon iki DB'de AYNI kural)."""
    bdir = app / "backups"
    s1 = _yedek(bdir / "pemf_patients_20261201_010000.db")
    s2 = _yedek(bdir / "pemf_patients_20261202_010000.db")
    bozuk = _yedek(bdir / "pemf_patients_20261205_010000.db", bozuk=True)
    _oncul_bozuk(bozuk)
    w = _servis(app, tdb, patient_db=hdb, keep=2)

    assert w._yedek_acilir_mi(bozuk) is False
    assert w._yedek_acilir_mi(s1) is True
    w._rotasyon(bdir, "yerel")
    assert s1.exists() and s2.exists() and bozuk.exists()

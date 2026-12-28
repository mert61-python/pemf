# -*- coding: utf-8 -*-
"""Y100 (S2 · O-A2-3.1, 2-A incelemesi) — göç geri alınırken `-wal` / `-shm` SİLİNMEZ, kenara adlandırılır; yerine koyma düşerse
GERİ KONUR.

ÖLÇÜLEN KUSUR: `thdb_schema._run_startup_migrations_with_rollback` geri yüklenecek yedeği geçici dosyaya kopyaladıktan sonra canlı DB'nin
`-wal` / `-shm` dosyalarını `os.replace`ten ÖNCE SİLİYORDU (bayat WAL çerçeveleri geri yüklenen DB'ye uygulanmasın diye — doğru niyet).
Ardından `os.replace(geçici, canlı)` düşerse (canlı DB'yi kısa süre tutan antivirüs / yedekleme aracı tutamağı) ve kapanış checkpoint'i
de düşmüşse canlı DB son çerçevelerini (son seanslar) YİTİRİYORDU; veri yalnız göç öncesi yedekte kalıyor, Y43'ün ardışık denemelerinin
rotasyonu (son 5) o yedeği de düşürebiliyordu.

AYGIT: "kontrol noktası alınmamış WAL" dosya düzeyinde gerçek SQLite ile kurulur (ana dosya = WAL'siz taban, `-wal` = son çerçeveyi
taşıyan gerçek WAL); arıza en alt katta: `thdb_schema` modülünün gördüğü `os.replace` YALNIZ "geçici → canlı" çağrısında WinError 32
benzeri `PermissionError` verir.
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

from pemf_testkit.shared.migration_rollback_WAL_SHM_aside_Y100 import _duz_db, _goc_dusur


def _seans_adlari(db_yolu: Path) -> list:
    c = sqlite3.connect(str(db_yolu))
    try:
        return [r[0] for r in c.execute("SELECT patient_name FROM treatment_sessions ORDER BY id")]
    finally:
        c.close()


def test_KRITIK_Y100_yerine_koyma_DUSERSE_checkpointsiz_WAL_GERI_konur_son_cerceveler_KAYBOLMAZ(
    temp_app_data, monkeypatch
):
    db = _duz_db(monkeypatch, temp_app_data)
    yol = Path(db.db_path)
    try:
        _goc_dusur(monkeypatch, db, "Y100SonCerceve", yerine_koyma_duser=True)
    finally:
        db.close()
    monkeypatch.undo()
    assert Path(str(yol) + "-wal").exists(), (
        "yerine koyma düştü ama canlı DB'nin -wal dosyası YOK — geri alma onu yerine koymadan önce silmiş/kenarda bırakmış"
    )
    adlar = _seans_adlari(yol)
    assert "Y100SonCerceve" in adlar, (
        f"canlı DB checkpoint edilmemiş SON ÇERÇEVELERİNİ yitirdi (geri alma -wal'ı sildi, yerine koyma düştü): {adlar}"
    )


def test_KRITIK_Y100_yerine_koyma_BASARILIYSA_bayat_WAL_SILINMEZ_kenarda_durur_ve_geri_yuklenen_DBye_UYGULANMAZ(
    temp_app_data, monkeypatch
):
    db = _duz_db(monkeypatch, temp_app_data)
    yol = Path(db.db_path)
    try:
        _goc_dusur(monkeypatch, db, "Y100BayatCerceve", yerine_koyma_duser=False)
    finally:
        db.close()
    monkeypatch.undo()
    kenar = sorted(p.name for p in yol.parent.glob(yol.name + "-wal.*"))
    assert kenar, (
        "Y100: geri alma bayat -wal'ı SİLDİ — kenara adlandırılmalıydı (göç öncesi son çerçeveler orada; silinirse geri dönüş yok)"
    )
    assert not Path(str(yol) + "-wal").exists() or Path(str(yol) + "-wal").stat().st_size == 0, (
        "bayat -wal canlı adla duruyor — geri yüklenen DB'ye UYGULANIR (şema / veri karışır)"
    )
    adlar = _seans_adlari(yol)
    assert adlar == ["Y100Taban"], f"geri yüklenen DB yedekle aynı olmalı (bayat çerçeve uygulanmadan): {adlar}"

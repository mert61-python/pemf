# Author: mertaygn, cglrgrkn
"""SHP-9 (a1) — Raporlar SAYILARI TUTMUYORDU: 27 seans, %74 = 20 tamamlanan, durdurulan / hata 6 → 1 seans hiçbir yerde yoktu. KPI
`stoppedSessions` yalnız elle sayılmış bir durum listesine bakıyordu ('stopped', 'error', 'interrupted', EMERGENCY_STOPPED, '%abort%');
`cancelled` ("İptal Edildi" — sahibin 15-12 ekran görüntüsü) ve HARDWARE_REJECTED (hiç başlayamayan seans) SAYILMIYORDU.
Artık "tamamlanmayan" = tamamlanan (completed) ve AÇIK (active) DIŞINDAKİ her durum → toplam = tamamlanan + tamamlanmayan + açık.
Yazan ile okuyan ayrışmaz: yazıcının HER durum sabiti (treatment_history_db `SEANS_DURUMU_*`) sayıma girer.
GERÇEK: TreatmentHistoryDB (geçici kök) + üretimdeki `system_router.get_kpi_summary` (SQL kopyalanmaz).
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from database import treatment_history_db as thdb  # noqa: E402


def _kpi(monkeypatch, db):
    from servers import api_server as _api
    from servers import system_router

    monkeypatch.setattr(_api, "_get_treatment_db", lambda: db)
    return system_router.get_kpi_summary()


def _seans(db, durum: str | None, dakika: int = 10) -> int:
    sid = db.start_session(treatment_mode="Manuel", target_condition="test", patient_name="Pamuk")
    if durum is not None:
        db.end_session(sid, duration_minutes=dakika, session_status=durum)
    return sid


def test_KRITIK_SHP9_a1_iptal_ve_donanim_reddi_SAYILIR_toplam_parcalarin_toplami(tmp_path, monkeypatch):
    db = thdb.TreatmentHistoryDB(tmp_path)
    for _ in range(3):
        _seans(db, "completed")
    _seans(db, "cancelled")  # sahibin ekran görüntüsündeki kayıp seans
    _seans(db, thdb.SEANS_DURUMU_ACIL_DURDURMA, 2)
    _seans(db, thdb.SEANS_DURUMU_DONANIM_REDDI, 0)
    _seans(db, "stopped", 4)
    _seans(db, None)  # açık (active) seans — sürüyor
    k = _kpi(monkeypatch, db)
    assert (k["totalSessions"], k["completedSessions"], k["stoppedSessions"]) == (8, 3, 4), k
    acik = 1
    assert k["totalSessions"] == k["completedSessions"] + k["stoppedSessions"] + acik, (
        "bir seans hiçbir yerde sayılmıyor"
    )


def test_KRITIK_SHP9_a1_yazicinin_HER_durum_sabiti_tamamlanmayan_sayilir(tmp_path, monkeypatch):
    """Yazan ile okuyan ayrışmasın (S09 dersi): `SEANS_DURUMU_*` sabitlerinin her biri tamamlanmayan sayılır — yeni durum eklenince
    KPI sessizce kaçırmaz (eski liste yöntemi tam bunu yapıyordu: HARDWARE_REJECTED eklendi, KPI'ye eklenmedi)."""
    sabitler = [v for k, v in vars(thdb).items() if k.startswith("SEANS_DURUMU_") and isinstance(v, str)]
    assert len(sabitler) >= 2, sabitler
    db = thdb.TreatmentHistoryDB(tmp_path)
    for s in sabitler:
        _seans(db, s)
    k = _kpi(monkeypatch, db)
    assert k["stoppedSessions"] == len(sabitler), (k, sabitler)


def test_KARSIT_SHP9_a1_tamamlanan_ve_acik_seans_tamamlanmayan_SAYILMAZ(tmp_path, monkeypatch):
    db = thdb.TreatmentHistoryDB(tmp_path)
    _seans(db, "completed")
    _seans(db, "COMPLETED")  # büyük / küçük harf ayrımı yok
    _seans(db, None)
    k = _kpi(monkeypatch, db)
    assert (k["totalSessions"], k["completedSessions"], k["stoppedSessions"]) == (3, 2, 0), k

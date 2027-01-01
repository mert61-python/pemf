# Author: mertaygn, cglrgrkn
"""SHP-9 (a1) — Raporlar SAYILARI TUTMUYORDU: 27 seans, %74 = 20 tamamlanan, durdurulan / hata 6 → 1 seans hiçbir yerde yoktu. KPI
`stoppedSessions` yalnız elle sayılmış bir durum listesine bakıyordu ('stopped', 'error', 'interrupted', EMERGENCY_STOPPED, '%abort%');
`cancelled` ("İptal Edildi" — sahibin 15-12 ekran görüntüsü) ve HARDWARE_REJECTED (hiç başlayamayan seans) SAYILMIYORDU.
Artık "tamamlanmayan" = tamamlanan (completed) ve AÇIK (active) DIŞINDAKİ her durum → toplam = tamamlanan + tamamlanmayan + açık.
Yazan ile okuyan ayrışmaz: yazıcının HER durum sabiti (treatment_history_db `SEANS_DURUMU_*`) sayıma girer.
GERÇEK: TreatmentHistoryDB (geçici kök) + üretimdeki `system_router.get_kpi_summary` (SQL kopyalanmaz).
"""

from __future__ import annotations

import pytest
from pemf_backend.database import treatment_history_db as thdb  # noqa: E402


def _kpi(monkeypatch, db):
    from pemf_backend.api import api_server as _api
    from pemf_backend.api import system_router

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


@pytest.mark.parametrize(
    "seanslar, beklenen",
    [
        # (kayıtlı dakika, damganın süresi sn, AI Pro'nun sürüş saniyesi)
        ([(1, 110, None), (1, 110, None)], 1.8),  # kayıtlı dakika aşağı kesilmiş: eskiden 1,0
        ([(0, 4, None)], 0.0667),  # eskiden 0 → ekranda "< 1 dk"
        ([(0, 12.6, None)], 0.21),  # ayrıntıda "12 sn"; ortalama da 12 yazar (2.4.5 göz R2-21)
        ([(0, 11, None)], 0.1833),  # iki ondalık 0,18 = 10,8 sn olurdu
        ([(2, 600, 150.0)], 2.5),  # AI Pro: bobinlerin sürdüğü süre, duvar saati değil
        ([(0, 600, 0.0)], 0.0),  # hiç sürülmeyen AI Pro
        ([(5, 3000, None)], 5.0),  # uykuda geçen süre: düzeltilmiş dakika geçerli
        ([(0, -5, None)], 0.0),  # geri alınmış saat
        ([(7, None, None)], 7.0),  # damgasız eski kayıt
        ([], 0.0),
    ],
)
def test_the_average_uses_the_real_duration_not_the_truncated_minute(tmp_path, monkeypatch, seanslar, beklenen):
    """2.4.5 #Z12: Raporlar'ın ortalaması tam sayıya kesilmiş dakikaların ortalamasıydı."""
    db = thdb.TreatmentHistoryDB(tmp_path)
    for dakika, damga, surus in seanslar:
        sid = _seans(db, "completed", dakika)
        with db._get_connection() as conn:
            conn.execute(
                "UPDATE treatment_sessions SET started_epoch = 1000.0, ended_epoch = ? WHERE id = ?",
                (None if damga is None else 1000.0 + damga, sid),
            )
            if surus is not None:
                conn.execute(
                    "INSERT INTO session_parameters (session_id, parameter_name, parameter_value) VALUES (?, 'surus_suresi_sn', ?)",
                    (sid, str(surus)),
                )
            conn.commit()
    _seans(db, None)  # süren seans ortalamaya girmez
    assert _kpi(monkeypatch, db)["avgDurationMin"] == beklenen
    assert db.get_statistics()["average_duration"] == beklenen

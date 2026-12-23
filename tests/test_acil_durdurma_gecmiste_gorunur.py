# Author: mertaygn, cglrgrkn
"""ACİL DURDURMA GEÇMİŞTE GÖRÜNMELİ — "bu hastada e-stop yaşandı mı?" cevaplanabilmeli.

KAMPANYA BULGUSU (2026-08-14, S09). Aynı ortamda üç seans koşuldu: biri normal `/session/stop`,
biri **ACİL DURDURMA**, biri yine normal. Üçünün de `session_status` değeri `'completed'` çıktı.
Ayrıca KPI `stoppedSessions=0`, `completedSessions=3` gösterdi.

Sonuç: bir denetimde ya da istismar incelemesinde **"bu hastada acil durdurma yaşandı mı?"**
sorusu cevapsız kalıyor; kesintiyle biten tedavi, sorunsuz tamamlanmış gibi görünüyor. Tıbbi
kayıtta bu, olayın kendisini gizlemek demektir.

NEDEN OLUYORDU. Sebep zaten boru hattında TAŞINIYORDU:
`_emergency_stop_all` → `_finalize_session_db(reason="acil-durdurma:...")` → ama `reason`
YALNIZCA LOGLANIYOR, `session_status`'a hiç yazılmıyordu (`end_session` sabit `'completed'`
yazıyor). Yani bilgi vardı, kaydedilmiyordu.
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from database.treatment_history_db import SEANS_DURUMU_ACIL_DURDURMA, TreatmentHistoryDB  # noqa: E402


def _seans_baslat(db, hasta="Pamuk"):
    return db.start_session(
        treatment_mode="Manuel",
        target_condition="test",
        patient_name=hasta,
    )


def test_KRITIK_acil_durdurma_ile_biten_seans_AYIRT_EDILEBILIR(tmp_path):
    """En kritik değişmez: e-stop ile biten seans, normal bitenden ayırt edilebilmeli."""
    db = TreatmentHistoryDB(tmp_path)

    normal = _seans_baslat(db, "Normal")
    db.end_session(normal, duration_minutes=10)

    acil = _seans_baslat(db, "Acil")
    db.end_session(acil, duration_minutes=3, session_status=SEANS_DURUMU_ACIL_DURDURMA)

    with db._get_connection() as conn:
        d_normal = conn.execute("SELECT session_status FROM treatment_sessions WHERE id=?", (normal,)).fetchone()[0]
        d_acil = conn.execute("SELECT session_status FROM treatment_sessions WHERE id=?", (acil,)).fetchone()[0]

    assert d_normal != d_acil, "acil durdurma ile biten seans normal bitmis gibi gorunuyor"
    assert d_acil == SEANS_DURUMU_ACIL_DURDURMA


def test_VARSAYILAN_hala_completed_karsit_kanit(tmp_path):
    """Karşı-kanıt: değişiklik normal akışı bozarak da geçemez — durum verilmezse `completed`."""
    db = TreatmentHistoryDB(tmp_path)
    sid = _seans_baslat(db)
    db.end_session(sid, duration_minutes=10)
    with db._get_connection() as conn:
        durum = conn.execute("SELECT session_status FROM treatment_sessions WHERE id=?", (sid,)).fetchone()[0]
    assert durum == "completed"


def test_KRITIK_KPI_acil_durdurmayi_SAYAR(tmp_path):
    """KPI `stoppedSessions` e-stop'u saymalı; aksi hâlde gösterge tablosu "her şey yolunda" der.

    ⚠️ Bu test, yazan (`end_session`) ile okuyanın (`system_router` KPI sorgusu) AYRI yerlerde
    olmasından doğan ayrışmayı kilitler: durum sabiti değişip sorgu güncellenmezse sayaç sessizce
    sıfırlanır — kimse fark etmez."""
    from servers import api_server as _api
    from servers import system_router

    db = TreatmentHistoryDB(tmp_path)
    for _ in range(2):
        db.end_session(_seans_baslat(db), duration_minutes=10)
    db.end_session(_seans_baslat(db), duration_minutes=2, session_status=SEANS_DURUMU_ACIL_DURDURMA)

    # ⚠️ SQL'i KOPYALAMA — GERÇEK okuyucuyu çağır. İlk yazımda sorguyu teste kopyalamıştım ve
    # mutasyon testi bunu yakaladı: üretimdeki sorgu bozulduğu hâlde test yeşil kalıyordu
    # (kopya kendi kendini doğruluyordu). Kilitlenmesi gereken şey ÜRETİMDEKİ sorgudur.
    _eski = _api._get_treatment_db
    _api._get_treatment_db = lambda: db
    try:
        kpi = system_router.get_kpi_summary()
    finally:
        _api._get_treatment_db = _eski

    assert kpi["stoppedSessions"] == 1, f"KPI acil durdurmayi saymadi: {kpi['stoppedSessions']}"
    assert kpi["completedSessions"] == 2, f"normal seanslar yanlis sayildi: {kpi['completedSessions']}"


def test_KRITIK_KPI_SORGUSU_durum_sabitini_ICERIR():
    """Yazan ile okuyanın ayrışmasını doğrudan kilitler: KPI sorgusu, `end_session`ın yazdığı
    durumu tanımıyorsa sayaç sessizce 0 kalır (bulgunun ta kendisi)."""
    kaynak = (Path(__file__).resolve().parent.parent / "apps" / "backend" / "servers" / "system_router.py").read_text(
        encoding="utf-8", errors="replace"
    )
    # ⚠️ Aranan şey, durumun ELLE YAZILMIŞ hâli DEĞİL, SABİTİN KENDİSİdir. Elle yazılmış bir
    # kopya "şu an doğru" olurdu ama sabit değişince sessizce ayrışırdı — kilitlenmesi gereken
    # değişmez tam olarak budur: okuyan, yazanla AYNI kaynağı kullanır.
    # SHP-9 (a1, R243 D:G5-S): KPI artık elle durum LİSTESİ tutmaz — tamamlanan / açık DIŞINDAKİ her durum sayılır (liste `cancelled`
    # ve HARDWARE_REJECTED'i kaçırıyordu). Ayrışma değişmezi GÜÇLENDİ: sorgu dışlama sabitine bağlı VE yazıcının HİÇBİR durum sabiti
    # dışlamada değil (yeni sabit eklenince de sayılır; davranış kolu tests/test_SHP9_kpi_SAYILAR_TUTAR_parcalar_toplama_esit.py).
    from database import treatment_history_db as _thdb
    from servers import system_router as _sr

    assert "NOT IN" in kaynak and "KPI_TAMAMLANMAYAN_DISI" in kaynak, "KPI sorgusu dışlama sabitine bağlı değil"
    yazici = [v.lower() for k, v in vars(_thdb).items() if k.startswith("SEANS_DURUMU_") and isinstance(v, str)]
    assert SEANS_DURUMU_ACIL_DURDURMA.lower() in yazici
    assert not set(yazici) & set(_sr.KPI_TAMAMLANMAYAN_DISI), (
        "yazıcının bir durum sabiti KPI dışlamasında → stoppedSessions onu SESSIZCE saymaz"
    )
    assert SEANS_DURUMU_ACIL_DURDURMA == "EMERGENCY_STOPPED", "sabit degistiyse gecmis kayitlar da gozden gecirilmeli"


# ── D1.08 (B-10.55): ÜRETİM YOLU — gerçek acil durdurma ucu kaydı EMERGENCY_STOPPED yazar ──────
# Yukarıdaki testler `end_session(session_status=...)`ı DOĞRUDAN çağırıyor; asıl yazımı yapan zincir
# (`_emergency_stop_all` → `_finalize_session_db(reason="acil-durdurma:…")` → sebep→durum eşlemesi)
# hiçbir testte koşmuyordu: eşlemeyi 'completed'e sabitleyen (M2a) ya da 'acil-durdurma:' önekini
# kaldıran (M2c) mutant YEŞİL kalıyordu (plan: 48 dosya).


class _DurduranDonanim:
    def stop_all_coils(self):
        return True


@pytest.fixture
def aktif_kayitli_seans(tmp_path, monkeypatch):
    import time as _t

    from servers import api_server as api

    db = TreatmentHistoryDB(tmp_path)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(api.state, "hardware", _DurduranDonanim())
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda *a, **k: None)
    monkeypatch.setattr(api, "_push_notification", lambda *a, **k: None)
    monkeypatch.setattr(api, "_mqtt_publish", lambda topic, payload: False)  # ack-bekçisi doğmasın
    sid = _seans_baslat(db, "AcilKayit")
    with api._session_lock:
        eski = dict(api._active_session)
        api._active_session.clear()
        api._active_session.update(
            {
                "is_active": True,
                "session_id": "d108",
                "coil_ids": [1],
                "db_session_id": sid,
                "started_epoch": _t.time() - 120,
                "start_mono": _t.monotonic() - 120,
            }
        )
    try:
        yield api, db, sid
    finally:
        with api._session_lock:
            api._active_session.clear()
            api._active_session.update(eski)


def _durum(db, sid):
    with db._get_connection() as conn:
        return conn.execute("SELECT session_status FROM treatment_sessions WHERE id=?", (sid,)).fetchone()[0]


def test_KRITIK_GERCEK_acil_durdurma_ucu_gecmise_EMERGENCY_STOPPED_yazar(aktif_kayitli_seans):
    from fastapi.testclient import TestClient

    api, db, sid = aktif_kayitli_seans
    assert _durum(db, sid) == "active"  # senaryo: kayıt gerçekten açık
    r = TestClient(api.app, client=("127.0.0.1", 51236)).post("/api/hardware/emergency_stop")
    assert r.status_code == 200, r.text[:300]
    assert _durum(db, sid) == SEANS_DURUMU_ACIL_DURDURMA, (
        f"acil durdurma ile biten seans geçmişte {_durum(db, sid)!r} görünüyor — güvenlik olayı tıbbi kayıtta gizli"
    )


def test_KARSIT_acil_olmayan_sonlandirma_COMPLETED_kalir(aktif_kayitli_seans):
    """Eşleme "her şeyi acil say" biçiminde bozulursa normal bitiş de EMERGENCY_STOPPED görünür."""
    api, db, sid = aktif_kayitli_seans
    api._finalize_session_db(sid, None, coil_ids=[1], reason="auto")
    assert _durum(db, sid) == "completed"


if __name__ == "__main__":
    import os

    raise SystemExit(pytest.main([os.path.abspath(__file__), "-v"]))

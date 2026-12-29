# -*- coding: utf-8 -*-
"""GK6 YENİ-C2 — bilgisayar seans sürerken uyuyunca Geçmiş, Seans Detayı ve PDF aynı süreyi söyler.

ÖLÇÜLEN KUSUR: bobinler ~9 sn çalışmış, 60 sn'lik uykudan sonra Geçmiş «0 / 5 dk», Detay «Süre —» yazıyordu. Damgalar doğruydu; `end_time`
uyanma saatiyle yazılıyor, ekran süreyi ondan hesaplıyordu. İSTENEN: liste ve ayrıntı damgaların farkını (`damga_sn`) verir, bitiş saati
bitiş damgasıyla aynı andır. Damgasız eski kayıt olduğu gibi kalır.
"""

from __future__ import annotations

import time
from datetime import datetime

import pytest
from pemf_backend.reports.pdf_report_generator import PDFReportGenerator, _seans_saniyesi

from pemf_testkit.shared.stm_reject_watchdog_stop_session import _estop_bekle, ortam  # noqa: F401


@pytest.fixture(autouse=True)
def _latch_clean():
    from pemf_backend.device import estop_latch

    estop_latch.sifirla("test-izolasyon")
    yield
    estop_latch.sifirla("test-izolasyon")


def _rows(db, sid):
    from pemf_backend.api.history_router import get_session_full_details

    listed = next(r for r in db.get_session_history(limit=10) if r["id"] == sid)
    return listed, get_session_full_details(sid, db=db)["session"]


@pytest.mark.parametrize(
    "driven_s, asleep_s, minutes, pdf_text", [(9.5, 60.0, 0, "9 saniye"), (150.0, 600.0, 2, "2 dakika")]
)
def test_KRITIK_uykuda_kesilen_seans_her_yerde_bobinlerin_calistigi_sure(  # noqa: F811
    ortam, driven_s, asleep_s, minutes, pdf_text
):
    import pemf_backend.event_bus as eb

    api, db, _hw, _b = ortam
    sid = db.start_session(treatment_mode="Manuel", target_condition="test", patient_name="Pamuk")
    ago = driven_s + asleep_s
    start, mono = time.time() - ago, time.monotonic() - ago
    with api._session_lock:
        api._active_session.clear()
        api._active_session.update(
            {
                "is_active": True,
                "session_id": "gk6-c2",
                "coil_ids": [1],
                "db_session_id": sid,
                "started_epoch": start,
                "start_mono": mono,
                "duration_minutes": 5,
            }
        )
    db.set_session_meta(sid, started_epoch=start)
    assert (
        eb.publish("hardware.stm.watchdog_timeout", {"message": "Watchdog", "surus_bitti_mono": mono + driven_s})
        is True
    )
    assert _estop_bekle()

    listed, detail = _rows(db, sid)
    assert listed["duration_minutes"] == detail["duration_minutes"] == minutes
    assert listed["damga_sn"] == pytest.approx(driven_s, abs=0.4)
    assert detail["damga_sn"] == pytest.approx(listed["damga_sn"])
    stopped = datetime.fromtimestamp(detail["ended_epoch"]).strftime("%H:%M:%S")
    assert listed["end_time"] == detail["end_time"] == stopped, "bitiş saati uyanma saati"
    record = db.get_session_details(sid)
    assert PDFReportGenerator._sure_metni(record["parameters"], record, _seans_saniyesi(record)) == pdf_text


def test_KARSIT_damgasiz_eski_kayit_ve_acik_seans_aynen(ortam):  # noqa: F811
    _api, db, _hw, _b = ortam
    old = db.start_session(treatment_mode="Manuel", target_condition="test", patient_name="Eski")
    with db._get_connection() as conn:
        conn.execute(
            "UPDATE treatment_sessions SET end_time='10:00:20', duration_minutes=0, session_status='completed' WHERE id=?",
            (old,),
        )
        conn.commit()
    listed, detail = _rows(db, old)
    assert (listed["damga_sn"], detail["damga_sn"]) == (None, None)
    assert (listed["end_time"], detail["end_time"]) == ("10:00:20", "10:00:20")

    running = db.start_session(treatment_mode="Manuel", target_condition="test", patient_name="Süren")
    db.set_session_meta(running, started_epoch=time.time())
    assert _rows(db, running)[0]["damga_sn"] is None
    db.set_session_meta(
        running, ended_epoch=time.time()
    )  # kapanmamış satır: bitiş saati yazılmaz (eşitleme onu kapanmış sayardı)
    assert _rows(db, running)[0]["end_time"] is None


def test_KRITIK_pdf_saniyeyi_ekran_gibi_asagi_keser():
    assert PDFReportGenerator._sure_metni({}, {"duration_minutes": 0}, 9.7) == "9 saniye"
    assert PDFReportGenerator._sure_metni({}, {"duration_minutes": 0}, 59.8) == "59 saniye"

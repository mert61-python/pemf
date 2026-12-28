# -*- coding: utf-8 -*-
"""H4-1.1 · H4-1.2 (Y428 incelemesi, YÜKSEK · Y781): AI Pro'nun süre sayacı onayla açılır; reddedilen "Sürdür" konum bekçisini susturmaz.

ÖLÇÜLEN KUSURLAR (2.4.4 adayı):
  1. `/api/ai/pro/start`ta sayacı açan satır `raise`in ALTINDA duruyordu → hiç koşmuyordu. Model yüklenirken (döngü sayacı daha açmadan)
     durdurulan seansın kaydına "sürülen süre" yazılmıyordu; pencere onaylı süreyi aşarsa hiç sürülmeyen seans "Tamamlandı" oluyordu.
  2. `/api/ai/pro/surdur`, duraklatma YOKKEN 409 dönüyor ama hedefin son görülme anını önce siliyordu → bekçi yeni bir ölçüm gelene dek
     kördü: ölçüm o sırada takılırsa bobinler 10 sn'de durmuyordu.
"""

from __future__ import annotations

import time

import pytest

from pemf_testkit import ai_pro_aparati as ap
from pemf_testkit.dongu_tek_tur import bir_tur_kos
from pemf_testkit.kayitci_donanim import gercek_hc


@pytest.fixture
def ns(monkeypatch, tmp_path):
    o = ap.kur(monkeypatch, tmp_path, dongu_noop=True)  # döngü boş = "model hâlâ yükleniyor"
    try:
        with gercek_hc() as hc:
            o.hc = hc
            monkeypatch.setattr(o.api.state, "hardware", hc)
            yield o
    finally:
        o.air._ai_loop_active = False
        o.geri()
        o.c.close()


def _start(ns) -> int:
    _, r = ap.onayli_baslat(ns, sure_dk=5)
    assert r.status_code == 200, r.text
    with ns.api._session_lock:
        return ns.api._active_session["db_session_id"]


def test_start_opens_the_drive_time_counter(ns):
    from pemf_backend.ai import ai_pro_surus_muhasebesi as counter

    sid = _start(ns)
    assert counter.surulen_s(sid) == 0.0, f"sayaç açılmamış: {counter.surulen_s(sid)!r}"


def test_a_session_stopped_while_the_model_loads_records_zero_drive_time(ns):
    sid = _start(ns)
    r = ns.c.post("/api/ai/pro/stop")
    assert r.status_code == 200, r.text
    ap.bekle(lambda: not ns.api._active_session.get("is_active"), 5)
    params = ns.db.get_session_details(sid).get("parameters") or {}
    assert float((params.get("surus_suresi_sn") or {}).get("value", "nan")) == 0.0, params


def test_a_session_that_never_drove_is_not_completed_when_the_time_is_up(ns):
    sid = _start(ns)
    with ns.api._session_lock:
        ns.api._active_session["start_mono"] = time.monotonic() - 301.0
    bir_tur_kos(ns.api._session_duration_watchdog)
    durum = ns.db.get_session_details(sid)["session_status"]
    assert durum != "completed", "hiç sürülmeyen seans Tamamlandı yazıldı"


def test_a_rejected_resume_does_not_blind_the_position_guard(ns):
    _start(ns)
    ns.air._dogrulandi(time.monotonic())
    r = ns.c.post("/api/ai/pro/surdur", json={"onay": True})
    assert r.status_code == 409, r.text
    assert ns.air._gorulmeyeli_s() is not None, "reddedilen Sürdür konum bekçisini sıfırladı"


def test_an_accepted_resume_restarts_the_position_guard(ns):
    """Duraklatma VARKEN sıfırlama kalır (BG76): yoksa bekçi eski görülme anıyla sürüşü hemen yeniden duraklatır."""
    from pemf_backend.device import estop_mandali

    _start(ns)
    ns.air._dogrulandi(time.monotonic() - 60.0)
    estop_mandali.kayip_nesli_artir("hedef")
    r = ns.c.post("/api/ai/pro/surdur", json={"onay": True})
    assert r.status_code == 200, r.text
    assert ns.air._gorulmeyeli_s() is None, "eski görülme anı kaldı"


def test_the_slower_of_two_resume_presses_is_told_there_is_nothing_to_resume(ns, monkeypatch):
    """İki Sürdür yarışır: duraklatmayı öteki kaldırdıysa bu istek 409 alır (sürüşe dokunmaz)."""
    from pemf_backend.device import estop_mandali

    _start(ns)
    estop_mandali.kayip_nesli_artir("hedef")
    monkeypatch.setattr(estop_mandali, "kayip_surdur", lambda: False)
    r = ns.c.post("/api/ai/pro/surdur", json={"onay": True})
    assert r.status_code == 409, r.text

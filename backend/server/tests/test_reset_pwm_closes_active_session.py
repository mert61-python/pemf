# -*- coding: utf-8 -*-
"""BG34 (2.4.3 gerçek kullanıcı denemesi, V41): Ayarlar › Servis › «Tüm PWM Sinyallerini Sıfırla» bobinleri durduruyordu ama süren
seansı BİTİRMİYORDU. Ekranda kalan süre akmaya devam ediyor, süre dolunca kayda "Tamamlandı · 2 dk" yazılıyordu; oysa bobinler
11-12 sn çalışmıştı. Düğmenin onayı "Devam eden bir seans varsa KESİLİR" diyor.

SÖZLEŞME: seans sürerken `/api/hardware/reset_pwm` STOP'u yine hemen gönderir ve seansı Seans ekranının Durdur'uyla AYNI yoldan kapatır
(`stopped` = "Durduruldu", gerçek süre). STOP'a kart yanıt vermezse yanıt "sıfırlandı" DEMEZ (409). Seans yokken davranış eskisi gibi.
Gerçek uçlar (`/api/session/start` → `/reset_pwm`), satır SQL ile okunur."""

from __future__ import annotations

import threading
import time

import pytest

from pemf_testkit.time_limit import DUZENEK_SN


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_testkit import ai_pro_rig as ap
    from pemf_testkit.recorder_hardware import gercek_hc

    o = ap.kur(monkeypatch, tmp_path)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(o.api.state, "hardware", hc)
            o.hc = hc
            yield o
            o.c.post("/api/ai/pro/stop")
            o.c.post("/api/session/stop")
    finally:
        o.air._ai_loop_active = False
        o.geri()


def _start_manual(o, minutes: int = 2) -> int:
    r = o.c.post(
        "/api/session/start",
        json={
            "coil_ids": [1, 2],
            "frequency": 100,
            "duty": 40,
            "phase": 0,
            "duration_minutes": minutes,
            "mode": "Manuel",
            "patient_name": "Boncuk",
        },
    )
    assert r.status_code == 200, r.text[:300]
    return _session_id(o)


def _session_id(o) -> int:
    with o.api._session_lock:
        sid = o.api._active_session.get("db_session_id")
    assert sid, "ön koşul: seans satırı açılmalı"
    return sid


def _row(o, sid):
    with o.db._get_connection() as c:
        return c.execute(
            "SELECT session_status, duration_minutes, ended_epoch FROM treatment_sessions WHERE id = ?", (sid,)
        ).fetchone()


def _join_reset_threads():
    for t in [t for t in threading.enumerate() if t.name == "hw-reset-pwm"]:
        t.join(DUZENEK_SN)


def _is_active(o) -> bool:
    with o.api._session_lock:
        return bool(o.api._active_session.get("is_active"))


def test_CRITICAL_reset_during_manual_session_closes_it_as_STOPPED_with_real_duration(o):
    from pemf_testkit import ai_pro_rig as ap

    sid = _start_manual(o)
    assert ap.calisan(o), "ön koşul: bobinler çalışmalı"
    with o.api._session_lock:  # 30 sn önce başlamış 2 dk'lık seans
        o.api._active_session["start_mono"] = time.monotonic() - 30
    r = o.c.post("/api/hardware/reset_pwm")
    _join_reset_threads()
    assert r.status_code == 200 and r.json()["status"] == "success", r.text[:300]
    assert r.json()["session_closed"] is True
    assert not _is_active(o), "PWM sıfırlandı ama seans hâlâ 'sürüyor'"
    assert ap.calisan(o) == []
    durum, sure_dk, bitis = _row(o, sid)
    assert durum == "stopped", f"yarım kalan seans {durum!r} diye kaydedildi"
    assert sure_dk < 2 and bitis, (sure_dk, bitis)


def test_CRITICAL_reset_during_AI_Pro_session_closes_it(o):
    from pemf_testkit import ai_pro_rig as ap

    _pid, r = ap.onayli_baslat(o, organ=2)
    assert r.status_code == 200, r.text[:300]
    sid = _session_id(o)
    r = o.c.post("/api/hardware/reset_pwm")
    _join_reset_threads()
    assert r.status_code == 200 and not _is_active(o)
    assert _row(o, sid)[0] == "stopped"
    n = ap.paket_sayisi(o)
    assert ap.kare(o).json().get("driven") is not True, "sıfırlamadan sonra AI Pro karesi bobini yeniden sürdü"
    assert not ap.surus_paketleri(o, n)


def test_CRITICAL_unconfirmed_stop_is_not_reported_as_reset(o, monkeypatch):
    """STOP porta yazılamadı → Durdur'la aynı 409 sözleşmesi (eski istemci de başarı saymaz); seans yine kapanır."""
    sid = _start_manual(o)
    monkeypatch.setattr(o.api, "_stop_session_coils", lambda *a, **k: [1])
    r = o.c.post("/api/hardware/reset_pwm")
    _join_reset_threads()
    assert r.status_code == 409, r.text[:300]
    assert r.json()["hardware_stop_unconfirmed"] == [1] and r.json()["session_closed"] is True
    assert _row(o, sid)[0] == "stopped"


@pytest.mark.parametrize(("unconfirmed", "status"), [([], "success"), ([3], "error")])
def test_session_ending_by_itself_in_between_keeps_the_reset_contract(o, monkeypatch, unconfirmed, status):
    """Seans, denetim ile kapatma arasında kendiliğinden biterse durdurma ucu "ok" döner; arayüz "success" bekler."""
    monkeypatch.setattr(o.api, "_seanssiz_durdur", lambda: unconfirmed)
    with o.api._session_lock:
        o.api._active_session["is_active"] = True
    real_stop = o.api.stop_session

    async def _ended_meanwhile():
        with o.api._session_lock:
            o.api._active_session["is_active"] = False
        return await real_stop()

    monkeypatch.setattr(o.api, "stop_session", _ended_meanwhile)
    r = o.c.post("/api/hardware/reset_pwm")
    _join_reset_threads()
    assert r.status_code == 200 and r.json()["status"] == status, r.text[:300]
    assert r.json()["session_closed"] is False
    assert (r.json().get("hardware_stop_unconfirmed") or []) == unconfirmed


def test_without_session_reset_stays_fire_and_forget(o, monkeypatch):
    """Seans yokken seans durdurma yolu ÇAĞRILMAZ, yanıt beklemeden döner; STOP yine gider."""

    async def _forbidden():
        raise AssertionError("seans yokken stop_session çağrıldı")

    sent = threading.Event()
    real = o.hc.stop_all_coils
    monkeypatch.setattr(o.api, "stop_session", _forbidden)
    monkeypatch.setattr(o.hc, "stop_all_coils", lambda: (sent.set(), real())[1])
    r = o.c.post("/api/hardware/reset_pwm")
    assert r.status_code == 200 and r.json() == {"status": "success", "message": "All PWM signals reset."}
    assert sent.wait(DUZENEK_SN), "STOP gönderilmedi"
    _join_reset_threads()


def test_CRITICAL_stop_is_sent_before_and_regardless_of_closing_the_session(o, monkeypatch):
    """Kapatma yolu patlasa da STOP gitmiş olmalı (ACİL DURDUR ilkesi: durdurma hiçbir kayda bağlanmaz)."""
    from pemf_testkit import ai_pro_rig as ap

    _start_manual(o)
    order: list = []
    real = o.hc.stop_all_coils
    monkeypatch.setattr(o.hc, "stop_all_coils", lambda: (order.append("stop"), real())[1])

    async def _broken():
        _join_reset_threads()
        order.append("close")
        raise OSError("tedavi DB'si açılamadı")

    monkeypatch.setattr(o.api, "stop_session", _broken)
    r = o.c.post("/api/hardware/reset_pwm")
    assert order == ["stop", "close"] and ap.calisan(o) == []
    assert r.status_code == 200 and r.json()["status"] == "error" and r.json()["session_closed"] is False
    monkeypatch.undo()

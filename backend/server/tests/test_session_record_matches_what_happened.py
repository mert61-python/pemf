# -*- coding: utf-8 -*-
"""KAYIT-GERÇEK grubu (2.4.3 gerçek kullanıcı denemesi) — seans kaydı ve haberler yaşananla uyuşsun.

* BG78 (kayıt yanı) · Y777 (1): "Toplu Başlat"ta kayda YAZILAN frekans, karta GİDEN değerdir (0,4 yazılır → kart 1 Hz sürer → kayıt 1).
* BG67: kart sürüşü reddedince kayıt yalın "Acil Durduruldu" değil, nedeniyle: "Acil Durduruldu (kart reddetti)".
* BG91 · Y777 (3): çıkarken teyit alınamayıp ACİL DURDUR'a düşülürse neden "çıkışta" (düğmeye basılmadı). STOP ve mandal AYNI.
* `stop_all_coils` (BG34'ün eşi): süren seansı da bitirir; STOP önce ve koşulsuz.
* AI Pro döngüsü kendi süresini doldurunca da "Seans tamamlandı" haberi gider — bir kez.
* Y778 (1): araştırmada "örneği almaya hazırlanın"; Y778 (2): silinen telefon haberi.
Gerçek uçlar + gerçek `HardwareController`; satır SQL ile okunur."""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_aparati as ap


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_testkit.kayitci_donanim import gercek_hc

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


def _start(o, headers=None, **govde) -> int:
    ap.mandali_sifirla(o.c)
    r = o.c.post(
        "/api/session/start",
        headers=headers or {},
        json={
            "coil_ids": [1, 2],
            "frequency": 100,
            "duty": 40,
            "phase": 0,
            "duration_minutes": 5,
            "mode": "Manuel",
            "patient_name": "Boncuk",
            **govde,
        },
    )
    assert r.status_code == 200, r.text[:300]
    with o.api._session_lock:
        return o.api._active_session["db_session_id"]


def _row(o, sid) -> dict:
    return next(s for s in o.db.get_session_history() if s["id"] == sid)


def _label(o, sid) -> str:
    from pemf_backend.session.seans_durum import durum_etiketi

    r = _row(o, sid)
    return durum_etiketi(r["session_status"], r["durdurma_nedeni"])


def _texts(o, parca: str) -> list:
    return [m for m, _ in o.bildirim if parca in m]


# ── BG78: sürülen frekans ───────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(("typed", "driven"), [(0.4, 1.0), (30000, 25000.0), (100, 100.0)])
def test_record_carries_the_frequency_that_was_driven(o, typed, driven):
    from pemf_testkit.kayitci_donanim import paket_coz

    sid = _start(o, frequency=typed)
    _duty, _phase, freq, *_ = paket_coz(o.hc.core._hw_send_queue.paketler[-1])
    assert freq[0] == pytest.approx(driven), "aparat: kartın aldığı değer"
    assert _row(o, sid)["frequency_hz"] == pytest.approx(driven)


def test_session_only_on_the_esp_slot_uses_the_esp_limit(o, monkeypatch):
    """Bobin 8 (ESP) kendi protokol sınırından geçer: 25 000 Hz STM'de kalır, ESP'de o sınıra iner."""
    from pemf_backend.device.stm32_protocol_limits import normalize_esp_frequency_hz

    monkeypatch.setattr(o.ls, "esp_etkin", lambda: True)
    monkeypatch.setattr(o.api, "_broker_reachable", lambda timeout=0.3: True)
    sid = _start(o, coil_ids=[8], frequency=25000)
    assert _row(o, sid)["frequency_hz"] == pytest.approx(normalize_esp_frequency_hz(25000))


# ── BG67 / BG91: nedenler ───────────────────────────────────────────────────────────────────


def test_board_rejection_is_named_in_the_record(o):
    sid = _start(o)
    o.api._emergency_stop_all("stm_komut_reddi")
    assert _row(o, sid)["durdurma_nedeni"] == "kart_reddetti"
    assert _label(o, sid) == "Acil Durduruldu (kart reddetti)"


@pytest.mark.parametrize(
    ("query", "code", "reason"),
    [
        ("?source=exit", "cikista", "cikista_durdurma"),
        ("", "operator_acil", "manual"),
        ("?source=", "operator_acil", "manual"),
        ("?source=baska&x=1", "operator_acil", "manual"),
    ],
)
def test_emergency_stop_from_the_exit_dialog_is_not_recorded_as_the_button(o, query, code, reason):
    from pemf_backend.device import estop_mandali

    sid = _start(o)
    r = o.c.post(f"/api/hardware/emergency_stop{query}")
    assert r.status_code == 200 and r.json()["reason"] == reason
    assert ap.calisan(o) == [] and estop_mandali.mandalli_mi(), "STOP ve mandal nedene BAĞLI DEĞİL"
    assert _row(o, sid)["durdurma_nedeni"] == code


def test_closing_the_program_window_during_a_session_names_the_exit(o):
    sid = _start(o)
    o.api._emergency_stop_all(o.api.KAPANIS_DURDURMA_NEDENI)
    assert _label(o, sid) == "Acil Durduruldu (çıkışta)"


def test_ordinary_stop_at_exit_is_recorded_as_stopped_and_does_not_lock(o):
    """Y777 (3): çıkıştaki olağan DURDUR → "Durduruldu", kilit yok."""
    from pemf_backend.device import estop_mandali

    sid = _start(o)
    assert o.c.post("/api/session/stop").status_code == 200
    assert _label(o, sid) == "Durduruldu" and not estop_mandali.mandalli_mi()


# ── stop_all_coils ──────────────────────────────────────────────────────────────────────────


def _stop_all(o):
    return o.c.post("/api/hardware/command", json={"command": "stop_all_coils"})


def test_stop_all_coils_also_ends_the_running_session(o, monkeypatch):
    sid = _start(o)
    order = []
    real_stop, real_close = o.hc.stop_all_coils, o.api.stop_session
    monkeypatch.setattr(o.hc, "stop_all_coils", lambda: (order.append("stop"), real_stop())[1])

    async def _close():
        order.append("close")
        return await real_close()

    monkeypatch.setattr(o.api, "stop_session", _close)
    body = _stop_all(o).json()
    assert order[:2] == ["stop", "close"], "STOP önce ve koşulsuz"
    assert (body["status"], body["stmStopped"], body["session_closed"]) == ("success", True, True)
    assert _label(o, sid) == "Durduruldu" and ap.calisan(o) == []
    with o.api._session_lock:
        assert o.api._active_session["is_active"] is False


def test_stop_all_coils_without_a_session_answers_as_before(o):
    assert set(_stop_all(o).json()) == {"status", "command", "stmStopped"}


def test_failed_session_close_does_not_hide_that_the_coils_stopped(o, monkeypatch):
    _start(o)

    async def _boom():
        raise OSError("disk")

    monkeypatch.setattr(o.api, "stop_session", _boom)
    body = _stop_all(o).json()
    assert (body["status"], body["stmStopped"], body["session_closed"]) == ("success", True, False)
    assert ap.calisan(o) == []


def test_unconfirmed_session_stop_is_not_reported_as_success(o, monkeypatch):
    _start(o)
    monkeypatch.setattr(o.api, "_stop_session_coils", lambda *a, **k: [1])
    body = _stop_all(o).json()
    assert (body["status"], body["session_closed"]) == ("partial", True)


# ── "Seans tamamlandı" haberi ───────────────────────────────────────────────────────────────

DONE = "Seans tamamlandı"


def test_completed_notice_is_sent_once_per_session(o):
    for s in ("a", "a", "b"):
        o.api._seans_tamamlandi_bildir(s)
    assert len(_texts(o, DONE)) == 2


def test_notice_without_a_session_id_is_never_swallowed(o):
    o.api._seans_tamamlandi_bildir(None)
    o.api._seans_tamamlandi_bildir(None)
    assert len(_texts(o, DONE)) == 2


# ── Y778 (1): "2 dakika kaldı" ──────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("profile", "mode", "sample"),
    [
        ("researcher", "Manuel", True),
        (None, "AI Pro · Petri Kuyu", True),
        ("veterinarian", "Manuel", False),
        ("pet_owner", "Otomatik", False),
        (None, "Manuel", False),
    ],
)
def test_two_minutes_left_speaks_of_the_sample_in_research(o, profile, mode, sample):
    import time

    s = {"session_id": f"s-{profile}-{mode}", "duration_minutes": 5, "mode": mode, "profil": profile}
    o.api._iki_dakika_denetle({**s, "start_mono": time.monotonic() - 60})
    o.api._iki_dakika_durumu[s["session_id"]] = ((None, 5), False)
    o.api._iki_dakika_denetle({**s, "start_mono": time.monotonic() - 200})
    metin = _texts(o, "2 dk kaldı")
    assert metin == ["⏳ Seansın bitmesine 2 dk kaldı — " + ("örneği" if sample else "hayvanı") + " almaya hazırlanın"]


def test_running_session_remembers_the_profile_it_was_started_in(o):
    _start(o, headers={"X-PEMF-Profil": "researcher"})
    with o.api._session_lock:
        assert o.api._active_session["profil"] == "researcher"

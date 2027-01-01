# -*- coding: utf-8 -*-
"""Seans sürerken süre değişince canlı kartın TOPLAMI ve KALANI da değişir (`activeTreatment.durationSec` / `remainingMin`).

Ölçülen kusur (TG2b, 28-12): `/api/session/parametre_guncelle` seansın bitişini yeniliyor, canlı durumdaki toplam seans başındaki değerde
kalıyordu. Arayüz kalan süreyi ve "tamamlandı / durduruldu" haberini bu toplamdan hesaplar: kısaltılan seans zamanında bitince
"durduruldu", uzatılan seans yarıda kesilince "tamamlandı" denebilirdi.
Gerçek uçlar + gerçek canlı durum + gerçek süre bekçisi; monotonik saat yalnız ileri kaydırılır."""

from __future__ import annotations

import threading
import time

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.loop_one_turn import bir_tur_kos
from pemf_testkit.time_limit import DUZENEK_SN

START = {"mode": "Manuel", "frequency": 100, "duty": 40, "phase": 0, "duration_minutes": 20, "coil_ids": [1, 2]}


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    real, began = time.monotonic, time.monotonic()
    ns.shift = 0.0
    # Saat sabit bir tabandan başlar: makine açılışından sayılan küçük değer seansın içinde ikinin bir kuvvetini geçerse
    # `(şimdi + 300) - şimdi` 300'ü 1e-13 aşar ve kalan bir dakika fazla yuvarlanır (CI 29-12, yeni açılmış makine).
    monkeypatch.setattr(time, "monotonic", lambda: 2.0**20 + (real() - began) + ns.shift)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            yield ns
    finally:
        ns.geri()


def _start(o) -> None:
    r = o.c.post("/api/session/start", json=START)
    assert r.status_code == 200 and r.json()["status"] == "success", r.text[:300]


def _change(o, **body):
    return o.c.post("/api/session/parametre_guncelle", json=body)


def _card(o) -> dict:
    return o.api.live_state.aktif_tedavi_kopyasi()


def _published(o) -> list[dict]:
    return [m["data"] for m in o.ws if m.get("type") == "session_update"]


def _session_end(o) -> float:
    """Seansın gerçek bitişi, seans başından saniye olarak (bekçinin kullandığı an)."""
    s = o.api._active_session
    return s["bitis_mono"] - s["start_mono"]


@pytest.mark.parametrize(("left", "total", "after"), [(5, 900, 905.0), (30, 2400, 2405.0)], ids=["shorter", "longer"])
def test_the_total_and_the_remaining_time_follow_the_new_end(o, left, total, after):
    _start(o)
    assert (_card(o)["durationSec"], _card(o)["remainingMin"]) == (1200, 20)
    o.shift = 600.0  # 10. dakika
    o.ws.clear()
    assert _change(o, duration_minutes=left).json()["status"] == "success"
    card = _card(o)
    assert (card["durationSec"], card["remainingMin"]) == (pytest.approx(total, abs=1), left)
    assert _published(o)[-1]["durationSec"] == card["durationSec"], "yayınlanan son durum eski toplamı taşıyor"
    # seans gerçekten o anda biter ve o ana dek geçen süre toplama ulaşmıştır ("tamamlandı")
    o.shift = after - 10
    bir_tur_kos(o.api._session_duration_watchdog)
    assert _card(o)["isActive"] is True, "seans yeni bitişinden önce kapandı"
    o.shift = after
    assert _card(o)["elapsedSec"] >= card["durationSec"]
    bir_tur_kos(o.api._session_duration_watchdog)
    assert _card(o)["isActive"] is False


def test_nothing_else_on_the_card_moves(o):
    from pemf_backend.device import live_state

    started = time.monotonic()
    _start(o)
    o.shift = 600.4
    assert live_state.update_measured_intensity(1.5, 6, 1.9)
    before, began = _card(o), time.monotonic()
    assert _change(o, duration_minutes=5).status_code == 200
    after = _card(o)
    passed = time.monotonic() - began  # makine takılırsa geçen süre de ilerler; ondan çok ilerlememeli
    assert 600 <= before["elapsedSec"] <= began - started and after["measuredPeakMt"] == 1.9, "ölçüm aracı"
    assert 0 <= after["elapsedSec"] - before["elapsedSec"] <= passed + 1
    moved = {k for k in before if before[k] != after[k]}
    assert moved - {"elapsedSec"} == {"durationSec", "remainingMin"}


def test_a_change_without_a_new_time_keeps_the_total(o):
    _start(o)
    o.shift = 300.0
    assert _change(o, frequency=150).status_code == 200
    card = _card(o)
    assert (card["durationSec"], card["remainingMin"], card["frequencyHz"]) == (1200, 20, 150.0)


@pytest.mark.parametrize("order", [(5, 12), (12, 5)])
def test_two_coil_groups_show_the_end_of_the_session_not_of_one_group(o, order):
    """Her grup kendi süresini gönderir; seans en uzun bobinle biter (`seans_kalan_dk`)."""
    _start(o)
    o.shift = 600.0
    for left, coil in zip(order, (1, 2)):
        assert _change(o, duration_minutes=left, seans_kalan_dk=12, coil_ids=[coil]).status_code == 200
    assert (_card(o)["durationSec"], _card(o)["remainingMin"]) == (pytest.approx(1320, abs=1), 12)
    assert _card(o)["durationSec"] == pytest.approx(_session_end(o), abs=1)


def test_two_groups_at_the_same_moment_never_leave_the_card_with_another_end(o, monkeypatch):
    """Zorlanmış sıra: ilk istek canlı kartı yazacakken ikinci istek gelir. Kart, seansın yazılı bitişini gösterir."""
    from pemf_backend.device import live_state

    _start(o)
    real = live_state.sure_degisti
    first_here, second_done, seen = threading.Event(), threading.Event(), []

    def slow(*a, **k):
        seen.append(a)
        if len(seen) == 1:
            first_here.set()
            second_done.wait(1.0)
        return real(*a, **k)

    monkeypatch.setattr(live_state, "sure_degisti", slow)
    first = threading.Thread(target=_change, args=(o,), kwargs={"duration_minutes": 5, "coil_ids": [1]})
    first.start()
    assert first_here.wait(DUZENEK_SN)

    def later():
        _change(o, duration_minutes=12, coil_ids=[2])
        second_done.set()

    second = threading.Thread(target=later)
    second.start()
    first.join(10), second.join(10)
    assert len(seen) == 2 and not first.is_alive() and not second.is_alive()
    assert _card(o)["durationSec"] == pytest.approx(_session_end(o), abs=1)


def test_an_emergency_stop_during_the_change_wins(o, monkeypatch):
    """ACİL DURDUR, seans denetimi ile canlı yazım arasında gelir: süre yazılmaz, istemcinin aldığı son durum "sürüyor" değildir."""
    from pemf_backend.device import estop_latch, live_state

    _start(o)
    real, results = live_state.sure_degisti, []
    stop = threading.Thread(target=lambda: o.c.post("/api/hardware/emergency_stop"))

    def raced(*a, **k):
        stop.start()
        limit = time.monotonic() + 5
        while not estop_latch.mandalli_mi() and time.monotonic() < limit:
            time.sleep(0.005)
        assert estop_latch.mandalli_mi(), "ölçüm aracı: ACİL DURDUR mandalı kurulmadı"
        results.append(real(*a, **k))
        return results[-1]

    monkeypatch.setattr(live_state, "sure_degisti", raced)
    o.ws.clear()
    _change(o, duration_minutes=5)
    stop.join(15)
    assert not stop.is_alive() and results == [False]
    assert not [d for d in _published(o) if d["isActive"] and d["durationSec"] != 1200]
    assert _published(o)[-1]["isActive"] is False
    assert _card(o)["isActive"] is False


def test_a_change_asked_before_a_stop_is_not_written_after_it(o):
    """Bayat niyet: istek alındıktan sonra durdurma geldi (nesil ilerledi), mandal sonradan sıfırlandı."""
    from pemf_backend.device import estop_latch, live_state

    _start(o)
    asked = estop_latch.nesil()
    end = time.monotonic() + 290  # 4 dk 50 sn: ekranda 5 dakika
    estop_latch.nesil_artir()
    o.ws.clear()
    assert live_state.sure_degisti(end, asked) is False
    assert _card(o)["durationSec"] == 1200 and not _published(o)
    assert live_state.sure_degisti(end, estop_latch.nesil()) is True
    assert (_card(o)["durationSec"], _card(o)["remainingMin"]) == (pytest.approx(290, abs=1), 5)


@pytest.mark.parametrize("minutes", [5, 12])
def test_the_left_minutes_are_not_one_too_many_on_a_computer_that_has_just_started(o, monkeypatch, minutes):
    """Bitiş ile şimdi aynı saat tikinde okunur; saat, kalan sürenin içinde ikinin bir kuvvetini geçerse fark 1e-13 fazla çıkar (CI 29-12)."""
    from pemf_backend.device import live_state

    _start(o)
    left = minutes * 60
    now = next(t for t in (1000 + i * 0.0137 for i in range(1500)) if (t + left) - t > left)
    monkeypatch.setattr(time, "monotonic", lambda: now)
    assert live_state.sure_degisti(now + left) is True
    assert _card(o)["remainingMin"] == minutes


def test_without_a_running_session_nothing_is_written(o):
    from pemf_backend.device import live_state

    before = _card(o)
    o.ws.clear()
    assert live_state.sure_degisti(time.monotonic() + 300) is False
    assert _card(o) == before and not o.ws
    assert _change(o, duration_minutes=5).status_code == 409


def test_the_change_is_published_while_the_state_is_locked(o, monkeypatch):
    """Yayın yazımla aynı kilit altında planlanır; yoksa ACİL DURDUR'un yayınından sonra "sürüyor" gidebilir."""
    from pemf_backend.device import live_state

    _start(o)
    locked = []
    monkeypatch.setattr(live_state, "_ws_broadcast_sync", lambda m: locked.append(live_state._live_state_lock.locked()))
    assert _change(o, frequency=150, duration_minutes=5).status_code == 200
    assert len(locked) == 2 and all(locked)

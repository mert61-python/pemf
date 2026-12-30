# -*- coding: utf-8 -*-
"""Düzenek beklemeleri dolu makinede testi düşürmez, gerçek takılmayı yine kırmızı gösterir (2.4.5 #G5).

30-12'de üç Rust derlemesi işlemciyi doldururken gönderici iş parçacığının ölmesi 3 saniyeyi geçti ve ürünle ilgisi olmayan bir test
düştü. Düzeneğin ön koşulu ürünün süresini ölçmez: beklenen olay gerçekleşince hemen döner, sınır yalnız gerçek takılma içindir.
"""

from __future__ import annotations

import subprocess
import types

import pytest

from pemf_testkit import firmware_host_rig as fw
from pemf_testkit.shared import hwsender_dead_STOP_confirm_no_lie as dead
from pemf_testkit.shared import hwsender_revival_no_stale_RUN as revival


class _Clock:
    """Sahte saat: bekleme gerçek zamanda sürmez."""

    def __init__(self):
        self.now = 0.0

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


@pytest.fixture
def clock(monkeypatch):
    c = _Clock()
    monkeypatch.setattr(revival, "time", c)
    monkeypatch.setattr(dead, "time", c)
    return c


def _core_whose_sender_dies_at(clock, second):
    return types.SimpleNamespace(
        _hw_send_queue=types.SimpleNamespace(get=lambda *_a, **_k: None),
        _hw_sender_thread=types.SimpleNamespace(is_alive=lambda: clock.now < second),
    )


def test_KRITIK_sender_dying_late_on_a_busy_machine_is_not_a_failure(clock):
    revival._gondericiyi_oldur(_core_whose_sender_dies_at(clock, 12.0))
    assert 12.0 <= clock.now < 12.1, "ölüm görülür görülmez dönmeli"


def test_KARSIT_dead_sender_returns_at_once_and_a_stuck_one_still_fails(clock):
    revival._gondericiyi_oldur(_core_whose_sender_dies_at(clock, 0.0))
    assert clock.now == 0.0
    with pytest.raises(AssertionError, match="gonderici olmedi"):
        revival._gondericiyi_oldur(_core_whose_sender_dies_at(clock, 1e9))
    assert clock.now == pytest.approx(revival.DUZENEK_SN, abs=0.1)


def test_dead_stop_suite_kills_the_sender_with_the_same_helper():
    assert dead._gondericiyi_oldur is revival._gondericiyi_oldur


def _runs(monkeypatch, *outcomes):
    """`subprocess.run` sırayla `outcomes`u verir ("hang" = süre doldu); istenen süreleri döndürür."""
    asked, left = [], list(outcomes)

    def _run(command, timeout, **_k):
        asked.append(timeout)
        if left.pop(0) == "hang":
            raise subprocess.TimeoutExpired(command, timeout)
        return subprocess.CompletedProcess(command, 0, "A 1\nB 2\n", "")

    monkeypatch.setattr(fw.subprocess, "run", _run)
    return asked


def test_KRITIK_one_stuck_firmware_process_is_killed_and_run_again(monkeypatch, tmp_path):
    asked = _runs(monkeypatch, "hang", "ok")
    assert fw.kos(tmp_path / "isr.exe", "isr", 5) == ["A 1", "B 2"]
    assert asked == [60, 300]


def test_KARSIT_firmware_loop_that_never_ends_still_fails(monkeypatch, tmp_path):
    asked = _runs(monkeypatch, "hang", "hang")
    with pytest.raises(AssertionError, match=r"yanıt vermedi.*60.*300.*isr 5"):
        fw.kos(tmp_path / "isr.exe", "isr", 5)
    assert asked == [60, 300]


def test_KARSIT_finished_firmware_process_runs_once(monkeypatch, tmp_path):
    asked = _runs(monkeypatch, "ok")
    fw.kos(tmp_path / "isr.exe", "harita")
    assert asked == [60]

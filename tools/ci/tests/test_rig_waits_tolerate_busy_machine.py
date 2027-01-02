# -*- coding: utf-8 -*-
"""Düzenek beklemeleri dolu makinede testi düşürmez, gerçek takılmayı yine kırmızı gösterir (2.4.5 #G5).

30-12'de üç Rust derlemesi işlemciyi doldururken gönderici iş parçacığının ölmesi 3 saniyeyi geçti ve ürünle ilgisi olmayan bir test
düştü. Düzeneğin ön koşulu ürünün süresini ölçmez: beklenen olay gerçekleşince hemen döner, sınır yalnız gerçek takılma içindir.
"""

from __future__ import annotations

import subprocess
import sys
import time
import types

import psutil
import pytest
from pemf_backend.common import hidden_process

from pemf_testkit import cocuk_yollari, time_limit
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
    monkeypatch.setattr(time_limit, "time", c)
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


def test_KRITIK_shortest_attempt_ignores_a_stalled_machine_not_a_slow_product():
    attempts = iter([0.4, 0.03, 9.9])
    assert time_limit.en_kisa(lambda: next(attempts), 0.05) == 0.03
    assert next(attempts) == 9.9, "sınırın altına inince durmalı"
    calls = []
    assert time_limit.en_kisa(lambda: calls.append(1) or 0.2, 0.05) == 0.2 and len(calls) == 5, (
        "ürünün gecikmesi her denemede kalır"
    )


@pytest.mark.parametrize(
    "seconds, over, asked",
    [
        ([0.1, 0.2], [], 2),
        ([3.0, 0.1, 0.1], [3.0], 3),
        ([0.1, 3.0, 0.1], [3.0], 3),
        ([3.0, 3.0, 0.1], [3.0, 3.0], 2),
        ([3.0, 0.1, 3.0], [3.0, 3.0], 3),
    ],
)
def test_KRITIK_emergency_stop_may_exceed_its_limit_once_in_three_not_twice(seconds, over, asked):
    """Ara sıra olan gecikme: üç ölçümden ikisi sınırı aşıyorsa tek iyi ölçüm onu örtmez."""
    attempts, seen = iter(seconds), []
    assert time_limit.sinir_asanlar(lambda: seen.append(psutil.Process().nice()) or next(attempts), 0.8) == over
    assert len(seen) == asked, "sonuç kesinleşince durmalı, kesinleşmeden durmamalı"
    assert sys.platform != "win32" or set(seen) == {psutil.ABOVE_NORMAL_PRIORITY_CLASS}


@pytest.mark.skipif(sys.platform != "win32", reason="öncelik yalnız Windows'ta yetkisiz yükseltilebilir")
def test_KRITIK_measured_processes_run_ahead_of_other_work_and_go_back():
    """Tek çekirdekte 4 yabancı işle 50 ms'lik ACİL DURDUR ölçümü beş denemede de düşüyordu: sürücü çocuğu çekirdek bulamıyordu."""
    me = psutil.Process()
    before, ahead = me.nice(), psutil.ABOVE_NORMAL_PRIORITY_CLASS
    child = hidden_process.baslat([sys.executable, "-c", "input()"], stdin=subprocess.PIPE)
    try:
        other = psutil.Process(child.pid)
        child_before = other.nice()
        assert child_before != ahead, "Windows çocuğa önceliği geçirmez; geçirseydi pid vermek gereksizdi"
        with time_limit.onde_kos(child.pid):
            assert (me.nice(), other.nice()) == (ahead, ahead)
        assert (me.nice(), other.nice()) == (before, child_before)
        with pytest.raises(ZeroDivisionError), time_limit.onde_kos(child.pid):
            child.kill()
            child.wait(time_limit.DUZENEK_SN)
            raise ZeroDivisionError
        assert me.nice() == before, "ölçüm patlasa ve ölçülen süreç ölse de eski öncelik geri gelir"
    finally:
        child.kill()
        child.wait(time_limit.DUZENEK_SN)
    seen = []
    time_limit.en_kisa(lambda: seen.append(me.nice()) or 0.01, 0.05)
    assert seen == [ahead] and me.nice() == before


def test_KARSIT_outside_windows_the_block_runs_without_touching_priority(monkeypatch):
    monkeypatch.setattr(time_limit.sys, "platform", "linux")
    monkeypatch.setitem(sys.modules, "psutil", None)  # dokunsaydı içe aktarma patlardı
    ran = []
    with time_limit.onde_kos(0):
        ran.append(1)
    assert ran == [1]


def test_KRITIK_compiler_is_not_waited_for_after_it_finished(tmp_path):
    """cl.exe arka planda `vctip.exe` bırakır; çıktı borusunu devralan süreç yaşadıkça derleme bitmemiş sayılırdı."""
    child = "import time; time.sleep(60)"
    compiler = (
        f"import subprocess, sys; print('built', flush=True); subprocess.Popen([sys.executable, '-c', {child!r}])"
    )
    started = time.monotonic()
    r = fw.derleyici_kos([sys.executable, "-X", "utf8", "-c", compiler], tmp_path)
    assert time.monotonic() - started < 50, "geride kalan süreç beklendi"
    assert (r.returncode, r.stdout.strip()) == (0, "built")


@pytest.mark.skipif(sys.platform != "win32", reason="vcvars64.bat yalnız Windows'ta")
def test_KRITIK_compiler_environment_is_set_up_once_per_process(monkeypatch, tmp_path):
    """Ortam betiği dolu koşucuda derlemenin 270-300 sn'sini alıyor, her derlemede yeniden koşuyordu."""
    runs = tmp_path / "runs.txt"
    script = tmp_path / "vcvars probe.bat"
    script.write_text(f'@echo off\r\necho x>>"{runs}"\r\nset Pemf_Probe=a=1\r\n', encoding="oem", newline="")
    monkeypatch.setenv("PEMF_PROBE_TR", "Çağlar Işık")
    try:
        first, second = fw.msvc_ortami(str(script)), fw.msvc_ortami(str(script))
    finally:
        fw.msvc_ortami.cache_clear()
    assert first is second and runs.read_text(encoding="utf-8").count("x") == 1
    assert (first["PEMF_PROBE"], first["PEMF_PROBE_TR"]) == ("a=1", "Çağlar Işık"), "ad büyük harfle, değer aynen"


@pytest.mark.skipif(sys.platform != "win32", reason="vcvars64.bat yalnız Windows'ta")
def test_KRITIK_compiler_environment_ignores_the_shared_console_code_page(tmp_path):
    """Yan yana koşan bir PowerShell testi ortak konsolu UTF-8'e çevirince Türkçe harfli klasördeki betik bulunamıyordu (`rc=91`).
    Konsolu çocuk değiştirir: kendi gizli konsolu vardır, öteki testlerinkine dokunmaz."""
    script = tmp_path / "Gönül Üçöz.bat"
    script.write_text("@echo off\r\nset PEMF_PROBE=ok\r\n", encoding="oem", newline="")
    code = (
        f"import ctypes, sys; sys.path[:0] = {cocuk_yollari()!r}\n"
        "assert ctypes.windll.kernel32.SetConsoleOutputCP(65001)\n"
        "from pemf_testkit import firmware_host_rig as fw\n"
        "print(fw.msvc_ortami(sys.argv[1])['PEMF_PROBE'])"
    )
    r = hidden_process.calistir(
        [sys.executable, "-X", "utf8", "-c", code, str(script)], capture_output=True, encoding="utf-8", timeout=120
    )
    assert r.stdout.strip() == "ok", r.stderr[-800:]


def test_KRITIK_shared_wait_returns_when_the_event_happens_and_only_then(clock):
    assert time_limit.bekle(lambda: clock.now >= 12.0) is True
    assert 12.0 <= clock.now < 12.1, "olay görülür görülmez dönmeli"
    assert time_limit.bekle(lambda: False, 0.5) is False
    assert 12.5 <= clock.now < 12.6, "kısa sınır 'bu olmamalı' beklemesidir"
    basla = clock.now
    assert time_limit.bekle(lambda: clock.now >= basla) is True and clock.now == basla, (
        "koşul zaten doğruysa hiç uyumaz"
    )

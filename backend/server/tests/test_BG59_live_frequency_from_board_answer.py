# -*- coding: utf-8 -*-
"""BG59: 7,83 Hz sürülürken seans kartı ve bobin satırları "7 Hz" yazıyordu: kart yanıtında `F=` tam sayıya kırpılır, sunucu onu
canlı değere yazıyordu.

Zincir gerçek: bobin komutu → `HardwareController` paketi → `HeadlessCore` gönderici ve okuyucu döngüsü → sanal kartın (`Stm32SimClient`)
bastığı `STM_OK` satırı → olay işleyicisi → canlı durum. Sahte yalnız seri port: iki ucu yerel soket çifti."""

from __future__ import annotations

import logging
import queue
import socket
import struct
import threading
import time
import types

import pemf_backend.headless_core as hcm
import pytest
from pemf_backend.api import api_server as api
from pemf_backend.common.simple_signal import SimpleSignal
from pemf_backend.device import driven_frequency as df
from pemf_backend.device import live_state as ls
from pemf_backend.device.hardware_controller import HardwareController
from pemf_backend.device.stm32_transport import (
    STM_PAKET_BOBIN_SAYISI,
    STM_PAKET_FMT,
    Stm32OpenResult,
    Stm32PortCandidate,
)

import tools.dev.stm32_simulator as sim

READY = "-> STM_READY: DDS v2.6 (7-ch KARMA uni=0x60) proto=3 pkt=121 Waiting for commands..."
ZERO = "0,0,0,0,0,0"


def wait_for(check, seconds=5.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if check():
            return True
        time.sleep(0.01)
    return bool(check())


class Port:
    """Sanal kartın soketi seri port biçiminde."""

    port = "COM_BG59"

    def __init__(self, sock):
        self.sock, self.is_open, self._rest = sock, True, b""
        sock.settimeout(0.05)

    def readline(self):
        if b"\n" not in self._rest:
            try:
                self._rest += self.sock.recv(4096)
            except socket.timeout:
                return b""
        line, nl, rest = self._rest.partition(b"\n")
        if not nl:
            return b""
        self._rest = rest
        return line + nl

    def write(self, data):
        self.sock.sendall(data)

    def close(self):
        self.is_open = False


@pytest.fixture
def bench(monkeypatch):
    """Ürünün gönderici + okuyucu döngüsü ile sanal kart; `bench.hz(bobin)` ekranın okuduğu alan."""
    monkeypatch.setattr(sim, "READY_DELAY_S", 0.0)
    monkeypatch.setattr(sim.Stm32SimClient, "_watchdog_worker", lambda self: None)
    monkeypatch.setattr(sim.Stm32SimClient, "_duration_worker", lambda self: None)
    monkeypatch.setitem(ls._live_state, "coils", {i: dict(c) for i, c in ls._live_state["coils"].items()})
    monkeypatch.setitem(ls._live_state, "stm", "online")
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda *_a, **_k: None)
    b = types.SimpleNamespace(sockets=[], ports=[], real_ack=sim.Stm32SimClient._send_ack, links=0, open=True)

    class Transport:
        def __init__(self, *_a):
            pass

        def open_and_handshake(self, stop_event=None, on_line=None):
            if not b.open:
                return None
            ours, board = socket.socketpair()
            b.sockets += [ours, board]
            threading.Thread(target=sim.Stm32SimClient(board, ("bg59", 0)).run, daemon=True, name="bg59-kart").start()
            b.ports.append(Port(ours))
            b.links += 1
            return Stm32OpenResult(b.ports[-1], Stm32PortCandidate(device=Port.port, description="sanal kart"), READY)

        def close_serial(self, conn):
            conn.close()

        def port_hala_var(self, _port):
            return True

    class Bus:
        def publish(self, kind, data, priority=None, source=None, correlation_id=None):
            if kind == "hardware.stm.coil_update":
                api._handle_backend_event(types.SimpleNamespace(event_type=kind, data=data))
            return True

    monkeypatch.setattr(hcm, "Stm32SerialTransport", Transport)
    core = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    core.logger = logging.getLogger("bg59")
    core.event_bus = Bus()
    core.stm_connected_signal = SimpleSignal()
    core.stm_is_connected = False
    core.stm_kimlik = core.stm_uyumlu = core.stm_uyum_kodu = None
    core.stm_uyumsuzluk_sebebi = ""
    core._stm_state_lock = threading.RLock()
    core._hw_send_queue = queue.Queue(maxsize=100)
    core._hw_sender_stop = threading.Event()
    core._hw_izlemeyi_kur()
    core._hw_sender_thread = sender = threading.Thread(target=core._hw_sender_worker, daemon=True, name="HWSender")
    sender.start()
    assert wait_for(lambda: core.stm_is_connected), "sanal kart bağlanmadı"
    hw = HardwareController(core)
    hw._keep_alive_stop.set()
    hw._keep_alive_thread.join(timeout=2)
    b.core, b.hw = core, hw
    b.coil = lambda i: ls._live_state["coils"][i - 1]
    b.hz = lambda i: b.coil(i)["frequencyHz"]
    yield b
    hw.stop()
    core._hw_sender_stop.set()
    sender.join(timeout=3)
    for s in b.sockets:
        s.close()


def board_says(monkeypatch, bench, change):
    """Kart bundan sonra `change(frekanslar)` bildirir (sürdüğü, gönderilenden başka)."""
    monkeypatch.setattr(
        sim.Stm32SimClient,
        "_send_ack",
        lambda self, d, p, f, t, kip_istegi=0: bench.real_ack(self, d, p, change(list(f)), t, kip_istegi),
    )


@pytest.mark.parametrize("sent, shown", [(7.83, 7.83), (12.5, 12.5), (1.5, 1.5), (100.0, 100.0), (33.333333, 33.33)])
def test_the_screen_shows_the_frequency_the_board_confirmed(bench, sent, shown):
    assert bench.hw.update_coil(1, sent, 25.0, 0.0, 5)
    assert wait_for(lambda: bench.coil(1)["running"])
    assert bench.hz(1) == shown


def test_coils_keep_their_own_fraction(bench):
    assert bench.hw.update_coil(1, 7.83, 25.0, 0.0, 5) and bench.hw.update_coil(6, 12.5, 25.0, 0.0, 5)
    assert wait_for(lambda: bench.coil(6)["running"])
    assert (bench.hz(1), bench.hz(6)) == (7.83, 12.5)


def test_another_frequency_reported_by_the_board_is_not_hidden(bench, monkeypatch):
    board_says(monkeypatch, bench, lambda f: [9.0, *f[1:]])
    assert bench.hw.update_coil(1, 7.83, 25.0, 0.0, 5) and bench.hw.update_coil(2, 7.83, 25.0, 0.0, 5)
    assert wait_for(lambda: bench.coil(2)["running"])
    assert (bench.hz(1), bench.hz(2)) == (9.0, 7.83)


def test_a_stopped_coil_shows_what_the_board_reports(bench):
    assert bench.hw.update_coil(1, 7.83, 25.0, 0.0, 5) and wait_for(lambda: bench.hz(1) == 7.83)
    assert bench.hw.update_coil(1, 0, 0, 0, 0, start=False)  # ürünün durdurma yolu: pakette son frekans kalır
    assert wait_for(lambda: not bench.coil(1)["running"])
    assert bench.hz(1) == 7.0


def test_a_line_after_reconnecting_does_not_bring_the_old_value_back(bench):
    assert bench.hw.update_coil(1, 7.83, 25.0, 0.0, 5) and wait_for(lambda: bench.hz(1) == 7.83)
    bench.open = False
    bench.core._set_stm_connected(False)
    # Yeni bağlantıda henüz bir şey gönderilmedi (sunucu yeniden başlamış gibi): kart ne derse o.
    bench.core._handle_stm_line(f"-> STM_OK: D=25,{ZERO} P=0,{ZERO} F=7,{ZERO} T=5,{ZERO} K=96")
    assert bench.coil(1)["running"] and bench.hz(1) == 7.0


def test_a_rejection_line_does_not_confirm_the_packet(bench):
    core, ack = bench.core, f"-> STM_OK: D=25,{ZERO} P=0,{ZERO} F=7,{ZERO} T=5,{ZERO} K=96"
    core._driven_frequency.sent(packet(7.2))
    core._handle_stm_line(ack)
    assert bench.hz(1) == 7.2
    core._driven_frequency.sent(packet(7.83))
    core._handle_stm_line("-> STM_NACK: CRC")
    core._handle_stm_line(ack)
    assert bench.hz(1) == 7.2


def packet(*freqs):
    n = STM_PAKET_BOBIN_SAYISI
    f = [*freqs, *[0.0] * (n - len(freqs))]
    return struct.pack(STM_PAKET_FMT, 0xAA, 0x55, *[0.25] * n, *[0.0] * n, *f, *[5] * n, 0, 0)


@pytest.fixture
def track(monkeypatch):
    clock = types.SimpleNamespace(now=100.0)
    monkeypatch.setattr(df.time, "monotonic", lambda: clock.now)
    t = df.DrivenFrequency()
    t.clock = clock
    return t


def on_screen(track, reported, running=True):
    return round(track.shown([{"coil_id": 1, "freq": reported, "running": running}])[0]["freq"], 2)


def test_the_answer_to_the_previous_packet_does_not_confirm_the_next_one(track):
    track.sent(packet(7.2))
    track.sent(packet(7.83))  # ilk paketin yanıtı henüz okunmadı
    track.answered(True)
    assert on_screen(track, 7.0) == 7.2
    track.answered(True)
    assert on_screen(track, 7.0) == 7.83


def test_a_rejected_packet_is_not_shown(track):
    track.sent(packet(7.2))
    track.answered(True)
    track.sent(packet(7.83))
    track.answered(False)
    assert on_screen(track, 7.0) == 7.2


def test_a_lost_answer_does_not_shift_the_following_ones(track):
    track.sent(packet(7.2))  # yanıtı hiç gelmedi
    track.clock.now += 0.5
    track.sent(packet(7.83))
    track.answered(True)
    assert on_screen(track, 7.0) == 7.83
    track.answered(True)  # beklenen paket yokken gelen yanıt bilineni değiştirmez
    assert on_screen(track, 7.0) == 7.83


def test_unknown_coils_packets_and_links_show_the_board_value(track):
    assert on_screen(track, 7.0) == 7.0  # hiç gönderilmedi
    for junk in (b"", "metin", packet(7.83)[:40], b"\x00\x00" + packet(7.83)[2:]):
        track.sent(junk)
        track.answered(True)
        assert on_screen(track, 7.0) == 7.0, junk
    track.sent(packet(7.83))
    track.answered(True)
    assert on_screen(track, 7.0) == 7.83
    assert on_screen(track, 7.0, running=False) == 7.0
    assert track.shown([{"coil_id": 9, "freq": 7.0, "running": True}])[0]["freq"] == 7.0
    track.sent(packet(7.5))
    track.forget()
    track.answered(True)
    assert on_screen(track, 7.0) == 7.0


def test_both_names_of_the_field_carry_the_same_value(track):
    track.sent(packet(7.83))
    track.answered(True)
    row = track.shown([{"coil_id": 1, "freq": 7.0, "frequency": 7.0, "running": True, "duty": 25.0}])[0]
    assert row["freq"] == row["frequency"] and round(row["freq"], 2) == 7.83 and row["duty"] == 25.0

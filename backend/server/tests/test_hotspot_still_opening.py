# -*- coding: utf-8 -*-
"""Y782 — cihaz Wi-Fi'si 100 sn'de açılmadıysa bu HATA değildir: "hâlâ açılıyor".

`start_hotspot.ps1` toplam süresi dolunca bırakır ama Windows'un açma isteği sürer ve bekçi 3 dakikada bir yeniden dener. Eskiden betik bu
durumda da 0 ile çıkıyor, günlüğe "hazır" yazılıyordu; 120 sn'yi aşarsa hata izi düşüyordu; ekran yalnız "Kapalı" diyebiliyordu.
Şimdi: betik 3 ile çıkar, `/api/gateway/status` `hotspotAcilis` alanında "aciliyor" / "hala_aciliyor" der (açıkken ve vazgeçilince null).
Sahte katman: `pemf_testkit.hotspot_winrt_sahte` (gerçek hotspot'a ve gerçek ProgramData'ya dokunulmaz).
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import subprocess
import threading
from types import SimpleNamespace

import pytest

from pemf_testkit import kok
from pemf_testkit.hotspot_winrt_sahte import SahteMakine
from pemf_testkit.ortak.INCE7_hotspot_gocu_UYGULANINCA_yazilir_ve_KILIT import _tutucu

SCRIPT = kok() / "backend" / "server" / "scripts" / "start_hotspot.ps1"
NETWORK = {"ssid": "PEMF-Gateway", "parola": "kedi-limon-bulut-elma-defne-47", "durum": "Off"}
STILL_OPENING = 3
ps51 = pytest.mark.skipif(os.name != "nt", reason="Windows yok")


# ── betik ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def machine(tmp_path):
    m = SahteMakine(tmp_path)
    m.conf_yaz(NETWORK["ssid"], NETWORK["parola"])
    return m


@ps51
@pytest.mark.parametrize("times", [{"ToplamButceMs": 1200}, {}], ids=["total_time", "every_try"])
def test_running_out_of_time_is_reported_as_still_opening(machine, times):
    """Toplam süre doldu ya da dört denemenin hiçbiri süresinde bitmedi: Windows'un isteği sürüyor."""
    machine.sureleri_kisalt(WinRtBeklemeMs=500, **times)
    env = {"SAHTE_BASLAT_ASILI": "99", "SAHTE_NETSH_DUSER": "start"}
    _, log, ap = machine.kos("yok", ap=NETWORK, ortam_ek=env)
    assert ap["durum"] == "Off" and machine.cikis == STILL_OPENING, (machine.cikis, log[-500:])
    assert "HALA ACILIYOR" in log


@ps51
@pytest.mark.parametrize(
    "ap, env, code",
    [
        ({**NETWORK, "baslat_hata": True}, {"SAHTE_NETSH_DUSER": "start"}, 1),  # Windows "olmaz" dedi: süren istek yok
        # ilk istek sürede bitmedi, sonraki "olmaz" dedi: son söz geçerli
        ({**NETWORK, "baslat_hata": True}, {"SAHTE_NETSH_DUSER": "start", "SAHTE_BASLAT_ASILI": "1"}, 1),
        (NETWORK, {}, 0),  # açıldı
        (NETWORK, {"SAHTE_BASLAT_ASILI": "99", "SAHTE_BASLAT_GEC": "1"}, 0),  # süre doldu ama ağ arkada açıldı
        (NETWORK, {"SAHTE_BASLAT_ASILI": "99"}, 0),  # Windows'un eski yolu açtı
    ],
    ids=["refused", "refused_after_a_timeout", "opened", "opened_behind_the_timeout", "opened_the_old_way"],
)
def test_other_endings_are_not_still_opening(machine, ap, env, code):
    if env.get("SAHTE_BASLAT_ASILI") == "99":
        machine.sureleri_kisalt(WinRtBeklemeMs=300, ToplamButceMs=1500)
    else:
        machine.sureleri_kisalt(WinRtBeklemeMs=300)
    _, log, _ = machine.kos("yok", ap=ap, ortam_ek=env)
    assert machine.cikis == code and "HALA ACILIYOR" not in log, (machine.cikis, log[-500:])


@ps51
def test_waiting_for_another_run_is_still_opening_but_shutdown_is_not(machine):
    """Kilit başka bir açılış koşusunda: o koşu sürüyor → "hâlâ açılıyor". `-Kapat` bu kodu vermez."""
    machine.sureleri_kisalt(KilitBeklemeMs=300)
    holder, release, _ = _tutucu(machine)
    try:
        machine.kos("yok", ap=NETWORK)
        opening = machine.cikis
        machine.kos("sahip", kip="Kapat", backend=False, ap={**NETWORK, "durum": "On"})
        closing = machine.cikis
    finally:
        release.write_text("x", encoding="utf-8")
        holder.wait(timeout=60)
    assert (opening, closing) == (STILL_OPENING, 0)


def test_script_and_backend_agree_on_the_code():
    from pemf_backend.network import hotspot_opening

    text = SCRIPT.read_text(encoding="utf-8-sig")
    assert re.findall(r"(?m)^\$HalaAciliyorKodu = (\d+)$", text) == [str(hotspot_opening.STILL_OPENING_EXIT)]
    assert hotspot_opening.STILL_OPENING_EXIT == STILL_OPENING
    budget_ms = int(re.search(r"(?m)^\$ToplamButceMs = (\d+)", text).group(1))
    assert hotspot_opening.SLOW_AFTER_S * 1000 == budget_ms == 100_000


# ── durum ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def clock(monkeypatch):
    from pemf_backend.network import hotspot_opening

    now = [1000.0]
    monkeypatch.setattr(hotspot_opening, "time", SimpleNamespace(monotonic=lambda: now[0]))
    hotspot_opening.forget()
    yield now
    hotspot_opening.forget()


def test_the_state_follows_the_opening(clock):
    from pemf_backend.network import hotspot_opening as h

    assert h.state(active=False) is None, "açma denenmediyse iddia yok"
    h.begin()
    assert h.state(active=False) == "aciliyor"
    clock[0] += 99
    assert h.state(active=False) == "aciliyor"
    clock[0] += 2
    assert h.state(active=False) == "hala_aciliyor", "100 sn aşıldı"
    h.end(STILL_OPENING)
    clock[0] += 400
    assert h.state(active=False) == "hala_aciliyor", "Windows isteği ve bekçi sürüyor"
    clock[0] += 100
    assert h.state(active=False) is None, "10 dakikada açılmadıysa 'hâlâ açılıyor' denmez"


def test_an_open_network_ends_the_opening(clock):
    from pemf_backend.network import hotspot_opening as h

    h.begin()
    h.end(STILL_OPENING)
    assert h.state(active=True) is None
    assert h.state(active=False) is None, "açıldıktan sonra kapanan ağ 'açılıyor' değildir"


def test_a_finished_run_waits_for_the_next_network_reading(clock):
    """Betik bitti, ağ durumu yoklaması henüz görmedi: arada bir an "Kapalı" denmez; yoklama da görmediyse iddia biter."""
    from pemf_backend.network import hotspot_opening as h

    h.begin()
    clock[0] += 40
    h.end(0)
    assert h.state(active=False) == "aciliyor"
    clock[0] += 31
    assert h.state(active=False) is None


def test_a_failed_run_is_not_opening(clock):
    from pemf_backend.network import hotspot_opening as h

    h.begin()
    h.end(1)
    assert h.state(active=False) is None


# ── arka uç ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
class _InlineThread:
    def __init__(self, target, **_kw):
        self.start = target


@pytest.fixture
def startup(monkeypatch, clock, tmp_path):
    """`_start_hotspot_safe` gerçek; yalnız PowerShell çağrısı ve iş parçacığı sahte."""
    from pemf_backend import backend_service as bs
    from pemf_backend.network import hotspot_opening

    monkeypatch.delenv("PEMF_HOTSPOT", raising=False)
    monkeypatch.setattr(bs, "_oturum_var_mi", lambda: True)
    monkeypatch.setattr(bs, "_hotspot_betigi", lambda: tmp_path / "start_hotspot.ps1")
    monkeypatch.setattr(bs, "os", SimpleNamespace(environ=os.environ, name="nt"))
    monkeypatch.setattr(threading, "Thread", _InlineThread)

    def go(result, caplog):
        during = []

        def _run(*_a, **_kw):
            during.append(hotspot_opening.state(active=False))
            if isinstance(result, BaseException):
                raise result
            return subprocess.CompletedProcess([], result, "", "ayrıntı")

        monkeypatch.setattr(subprocess, "run", _run)
        caplog.clear()
        with caplog.at_level(logging.INFO):
            bs._start_hotspot_safe(logging.getLogger("hotspot-test"))
        assert during == ["aciliyor"]
        return [(r.levelno, r.getMessage()) for r in caplog.records]

    return go


@pytest.mark.parametrize("result", [STILL_OPENING, subprocess.TimeoutExpired("powershell.exe", 120)])
def test_a_slow_start_is_not_logged_as_an_error(startup, clock, caplog, result):
    from pemf_backend.network import hotspot_opening

    log = startup(result, caplog)
    assert [level for level, _ in log] == [logging.INFO] and "hâlâ açılıyor" in log[0][1], log
    clock[0] += 200
    assert hotspot_opening.state(active=False) == "hala_aciliyor"


@pytest.mark.parametrize("result", [0, 1, OSError("powershell yok")])
def test_other_results_do_not_claim_to_be_still_opening(startup, clock, caplog, result):
    from pemf_backend.network import hotspot_opening

    log = startup(result, caplog)
    assert len(log) == 1 and "hâlâ açılıyor" not in log[0][1], log
    clock[0] += 200
    assert hotspot_opening.state(active=False) is None


def test_the_gateway_status_carries_the_opening(monkeypatch, clock):
    from pemf_backend.api import api_server
    from pemf_backend.api.system_router import gateway_status
    from pemf_backend.network import hotspot_opening

    network = {"hotspot_active": False}
    core = SimpleNamespace(get_service_status=lambda: {"network": network})
    monkeypatch.setattr(api_server.state, "core", core, raising=False)

    def read():
        s = asyncio.run(gateway_status())
        return s["hotspotActive"], s["hotspotAcilis"]

    assert read() == (False, None)
    hotspot_opening.begin()
    assert read() == (False, "aciliyor")
    hotspot_opening.end(STILL_OPENING)
    clock[0] += 150
    assert read() == (False, "hala_aciliyor")
    network["hotspot_active"] = True  # geç gelen veri: ağ sonradan açıldı
    assert read() == (True, None)

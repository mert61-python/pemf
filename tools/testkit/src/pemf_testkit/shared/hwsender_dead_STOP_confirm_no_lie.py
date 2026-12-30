# -*- coding: utf-8 -*-
"""`test_hwsender_dead_STOP_confirm_no_lie` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import queue
import socket as _gercek_socket
import time
import types

import pytest

from pemf_testkit.shared.hwsender_revival_no_stale_RUN import _gondericiyi_oldur as _gondericiyi_oldur
from pemf_testkit.time_limit import DUZENEK_SN


def _bekle(kosul, sure=5.0):
    son = time.monotonic() + sure
    while time.monotonic() < son and not kosul():
        time.sleep(0.01)
    return kosul()


def _ack_satiri(paket: bytes) -> str:
    """Uyumlu kartın pakete yanıtı (firmware biçimi): `STM_OK: D=<duty'ler> P=… F=… T=… K=96 E=<etkin binde>`."""
    from pemf_testkit.recorder_hardware import paket_coz

    d = [int(round(x)) for x in paket_coz(paket)[0]]
    z = ",".join("0" for _ in d)
    return f"-> STM_OK: D={','.join(map(str, d))} P={z} F={','.join('100' for _ in d)} T={z} K=96 E={','.join(map(str, d))}"


def _stop_mu(paket: bytes) -> bool:
    """Firmware aynasıyla çözülen paketin TÜM bobin duty'leri 0 mı (NACK'lenecek paket → AssertionError)."""
    from pemf_testkit.recorder_hardware import paket_coz

    return all(d == 0.0 for d in paket_coz(paket)[0])


@pytest.fixture
def aparat(monkeypatch, tmp_path, request):
    import pemf_backend.headless_core as hcm
    from pemf_backend.device import live_state as _ls
    from pemf_backend.device.hardware_controller import HardwareController

    # T2D-1: `ack_ver` → kart her pakete duty'leriyle GERÇEK biçimli `STM_OK` döner (uyumlu kart). Varsayılan sessiz kart: E-stop teyidi
    # "porta yazıldı"dan değil kartın tüm-sıfır ACK'inden gelir — sessiz kartta teyit YOK (backend/server/tests/test_TD3_estop_kartin_STOP_NACKi_…).
    d = types.SimpleNamespace(
        acilan=[],
        yazilan=[],
        port_var=True,
        port_patlat=0,
        acilis_mumkun=True,
        yazim_patlat=False,
        ack_ver=False,
        yanitlar=queue.Queue(),
    )

    class _Conn:
        def __init__(self, ad: str):
            self.ad = ad
            self.port = "COM_TEST"
            self.is_open = True

        def readline(self):
            try:
                return d.yanitlar.get(timeout=0.02)
            except queue.Empty:
                return b""

        def write(self, b):
            if d.yazim_patlat:
                raise OSError(22, "test: WriteFile basarisiz (USB yari kopuk)")
            d.yazilan.append((time.perf_counter(), self.ad, bytes(b)))
            if d.ack_ver and bytes(b[:2]) == b"\xaa\x55":
                d.yanitlar.put((_ack_satiri(bytes(b)) + "\r\n").encode())

        def close(self):
            self.is_open = False

    class _Tasima:
        def __init__(self, *a, **k):
            pass

        def open_and_handshake(self, stop_event=None, on_line=None):
            if not d.acilis_mumkun or any(c.is_open for c in d.acilan):
                return None  # port yok / TEK ERİŞİM: önceki tutamak kapanmadan port açılamaz
            c = _Conn(f"C{len(d.acilan)}")
            d.acilan.append(c)
            return types.SimpleNamespace(serial=c)

        def close_serial(self, c):
            c.close()

        def port_hala_var(self, _port):
            if d.port_patlat:
                d.port_patlat -= 1
                raise RuntimeError("test: port numaralandirmasi BIR KEZ patladi")
            return d.port_var

    def _soket_yok(*_a, **_k):
        raise OSError("test: UDP soketi kurulmaz")

    monkeypatch.setattr(hcm, "Stm32SerialTransport", _Tasima)
    monkeypatch.setattr(hcm, "_PORT_CHECK_S", 0.05)
    monkeypatch.setattr(
        hcm,
        "socket",
        types.SimpleNamespace(
            socket=_soket_yok,
            AF_INET=_gercek_socket.AF_INET,
            SOCK_DGRAM=_gercek_socket.SOCK_DGRAM,
            SOL_SOCKET=_gercek_socket.SOL_SOCKET,
            SO_BROADCAST=_gercek_socket.SO_BROADCAST,
        ),
    )
    monkeypatch.setattr(hcm, "get_patient_database", lambda *_a, **_k: object())
    monkeypatch.setattr(hcm, "get_session_manager", lambda *_a, **_k: object())
    ayar = getattr(request, "param", None) or {}
    d.ilk_patlama = {"n": 0}
    if ayar.get("ilk_baglanti_patlat"):
        # İlk bağlantı denemesinin İLK durum geçişi fırlatır (ör. okuyucu iş parçacığı başlatılamadı) — bu
        # çağrı çalışanın döngüsünden ÖNCE, korumasız `connect_serial()` içindeydi.
        _orj_set = hcm.HeadlessCore._set_stm_connected

        def _ilk_kez_patlak(self, connected):
            if d.ilk_patlama["n"] == 0:
                d.ilk_patlama["n"] = 1
                raise RuntimeError("test: ilk baglanti denemesi patladi")
            return _orj_set(self, connected)

        monkeypatch.setattr(hcm.HeadlessCore, "_set_stm_connected", _ilk_kez_patlak)
    bus = types.SimpleNamespace(publish=lambda *_a, **_k: None)
    core = hcm.HeadlessCore(tmp_path / "veri", start_headless_services=False, event_bus=bus)
    with _ls._live_state_lock:
        eski_stm = _ls._live_state["stm"]
        _ls._live_state["stm"] = "online"
    hc = HardwareController(core)
    hc._keep_alive_stop.set()  # paketler yalnız test edilen çağrılardan gelsin
    hc._keep_alive_thread.join(timeout=2)
    try:
        d.baglandi = _bekle(lambda: bool(d.acilan) and core.stm_is_connected)
        if not ayar.get("ilk_baglanti_patlat"):
            assert d.baglandi, f"aparat: STM baglanmadi {d}"
        yield core, hc, d
    finally:
        core._hw_sender_stop.set()
        core._hw_sender_thread.join(timeout=3)
        for c in d.acilan:
            c.close()
        hc.stop()
        with _ls._live_state_lock:
            _ls._live_state["stm"] = eski_stm


def _surulen_bobin(hc, d, coil_id: int = 1) -> None:
    """Senaryo: STOP'tan ÖNCE bobin GERÇEKTEN sürülür ve porta duty>0 paket yazılır (yoksa 'son paket duty 0'
    her pakette zaten doğrudur)."""
    assert hc.update_coil(coil_id, 100.0, 30.0, 0.0, 1, start=True) is True
    assert _bekle(lambda: any(not _stop_mu(b) for _, _, b in d.yazilan), DUZENEK_SN), (
        "aparat: surus paketi porta yazilmadi"
    )

# -*- coding: utf-8 -*-
"""`test_O11_STOP_yollari_ORTAK_HAVUZA_bagli_DEGIL` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import socket as _gercek_socket
import time
import types

import pytest


def _bekle(kosul, sure=5.0):
    son = time.monotonic() + sure
    while time.monotonic() < son and not kosul():
        time.sleep(0.01)
    return kosul()


def _stop_mu(paket: bytes) -> bool:
    """Firmware aynasıyla çözülen paketin TÜM bobin duty'leri 0 mı (NACK'lenecek paket → AssertionError)."""
    from pemf_testkit.kayitci_donanim import paket_coz

    return all(x == 0.0 for x in paket_coz(paket)[0])


@pytest.fixture
def aparat(monkeypatch, tmp_path):
    import pemf_backend.headless_core as hcm
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server as api
    from pemf_backend.device import estop_mandali
    from pemf_backend.device import live_state as _ls
    from pemf_backend.device.hardware_controller import HardwareController

    d = types.SimpleNamespace(acilan=[], yazilan=[], yayin=[], bildirim=[])

    class _Conn:
        def __init__(self, ad: str):
            self.ad = ad
            self.port = "COM_TEST"
            self.is_open = True

        def readline(self):
            time.sleep(0.02)
            return b""

        def write(self, b):
            d.yazilan.append((time.perf_counter(), bytes(b)))

        def close(self):
            self.is_open = False

    class _Tasima:
        def __init__(self, *a, **k):
            pass

        def open_and_handshake(self, stop_event=None, on_line=None):
            if any(c.is_open for c in d.acilan):
                return None  # TEK ERİŞİM: önceki tutamak kapanmadan port açılamaz (Windows COM gibi)
            c = _Conn(f"C{len(d.acilan)}")
            d.acilan.append(c)
            return types.SimpleNamespace(serial=c)

        def close_serial(self, c):
            c.close()

        def port_hala_var(self, _port):
            return True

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
    bus = types.SimpleNamespace(publish=lambda *_a, **_k: None)
    core = hcm.HeadlessCore(tmp_path / "veri", start_headless_services=False, event_bus=bus)
    with _ls._live_state_lock:
        eski_stm = _ls._live_state["stm"]
        _ls._live_state["stm"] = "online"
    hc = HardwareController(core)
    hc._keep_alive_stop.set()  # paketler yalnız test edilen çağrılardan gelsin
    hc._keep_alive_thread.join(timeout=2)

    def _yayin(topic, payload):
        d.yayin.append((time.perf_counter(), topic, dict(payload)))
        return True

    monkeypatch.setattr(api.state, "hardware", hc)
    monkeypatch.setattr(api.state, "core", core)
    monkeypatch.setattr(api, "_mqtt_publish", _yayin)
    monkeypatch.setattr(api, "_estop_cloud_mirror", lambda *a, **k: None)
    monkeypatch.setattr(api, "_estop_ack_watch", lambda *a, **k: None)
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda *a, **k: None)
    monkeypatch.setattr(_ls, "_ws_broadcast_sync", lambda *a, **k: None)
    monkeypatch.setattr(api, "_push_notification", lambda m, t="info", *a, **k: d.bildirim.append((t, m)))
    monkeypatch.setattr(api, "_RL_REMOTE_MAX", 0)
    for ad in ("_ai_loop_active", "_ai_owner_client", "_ai_hedef_modeli", "_ai_hazirlik_active", "_ai_hazirlik_thread"):
        monkeypatch.setattr(air, ad, getattr(air, ad))
    with api._session_lock:
        eski_seans = dict(api._active_session)
        api._active_session.clear()
    o = types.SimpleNamespace(api=api, air=air, mandal=estop_mandali, core=core, hc=hc, d=d)
    try:
        assert _bekle(lambda: bool(d.acilan) and core.stm_is_connected), f"aparat: STM baglanmadi {d}"
        yield o
    finally:
        core._hw_sender_stop.set()
        core._hw_sender_thread.join(timeout=3)
        for c in d.acilan:
            c.close()
        hc.stop()
        with _ls._live_state_lock:
            _ls._live_state["stm"] = eski_stm
        with api._session_lock:
            api._active_session.clear()
            api._active_session.update(eski_seans)
        estop_mandali.sifirla("test")


def _bobin1_sur(o) -> None:
    """STOP'tan ÖNCE bobin 1 GERÇEKTEN sürülür ve porta duty>0 paket yazılır (telde gerçek sürüş)."""
    o.mandal.sifirla("test")
    t = time.perf_counter()
    assert o.hc.update_coil(1, 100.0, 30.0, 0.0, 1, start=True) is True, "aparat: bobin 1 surulemedi"
    assert _bekle(lambda: any(ts >= t and not _stop_mu(b) for ts, b in list(o.d.yazilan)), 3.0), (
        "aparat: surus paketi porta yazilmadi"
    )


def _aktif_seans(o, deneme: int) -> None:
    with o.api._session_lock:
        o.api._active_session.clear()
        o.api._active_session.update(
            {
                "is_active": True,
                "session_id": f"o11-{deneme}",
                "coil_ids": [1, 2],
                "db_session_id": None,
                "started_epoch": time.time(),
                "start_mono": time.monotonic(),
                "mode": "Manuel",
            }
        )


def _seanssiz(o, deneme: int) -> None:
    with o.api._session_lock:
        o.api._active_session.clear()


def _mandalli(o, deneme: int) -> None:
    _seanssiz(o, deneme)
    o.mandal.mandalla("test-o11")


async def _frame_kayip(o, c):
    await o.air._frame_kayip_stopu("test-o11", 3)
    return types.SimpleNamespace(status_code=200)


YOLLAR = {
    "acil_durdur": dict(
        hazirla=_seanssiz, istek=lambda o, c: c.post("/api/hardware/emergency_stop"), kod={200}, olcut="stm"
    ),
    "seans_durdur_AKTIF": dict(
        hazirla=_aktif_seans, istek=lambda o, c: c.post("/api/session/stop"), kod={200}, olcut="stm"
    ),
    "seans_durdur_SEANSSIZ": dict(
        hazirla=_seanssiz, istek=lambda o, c: c.post("/api/session/stop"), kod={200}, olcut="stm"
    ),
    "eski_komut_stop_all": dict(
        hazirla=_seanssiz,
        istek=lambda o, c: c.post("/api/hardware/command", json={"command": "stop_all_coils", "params": {}}),
        kod={200},
        olcut="stm",
    ),
    "ai_pro_stop": dict(hazirla=_seanssiz, istek=lambda o, c: c.post("/api/ai/pro/stop"), kod={200}, olcut="stm"),
    "sifir_hz_MANDALLI": dict(
        hazirla=_mandalli,
        istek=lambda o, c: c.post("/api/session/start", json={"frequency": 0, "coil_ids": [1, 2]}),
        kod={503},
        olcut="stm",
    ),
    "frame_hedef_kaybi_STOP": dict(hazirla=_seanssiz, istek=_frame_kayip, kod={200}, olcut="stm"),
    "esp_bobin_STOP": dict(
        hazirla=_seanssiz,
        istek=lambda o, c: c.post("/api/coil/8/control", json={"start": False}),
        kod={200},
        olcut="esp",
    ),
    "esp_toplu_STOP": dict(
        hazirla=_seanssiz,
        istek=lambda o, c: c.post("/api/coil/batch", json={"coil_ids": [8], "start": False}),
        kod={200},
        olcut="esp",
    ),
}


def _ilk_stop_stm(o, t0: float):
    for ts, b in list(o.d.yazilan):
        if ts >= t0 and _stop_mu(b):
            return ts
    return None

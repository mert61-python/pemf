# -*- coding: utf-8 -*-
"""`test_hwsender_revival_no_stale_RUN` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import contextlib
import copy
import socket as _gercek_socket
import threading
import time
import types
from pathlib import Path

import pytest

from pemf_testkit.time_limit import DUZENEK_SN

_OLUM = pytest.mark.filterwarnings("ignore::pytest.PytestUnhandledThreadExceptionWarning")


def _bekle(kosul, sure=5.0):
    son = time.monotonic() + sure
    while time.monotonic() < son and not kosul():
        time.sleep(0.005)
    return kosul()


def _duty(paket: bytes):
    from pemf_testkit.recorder_hardware import paket_coz

    return list(paket_coz(paket)[0])


def _stop_mu(paket: bytes) -> bool:
    return all(x == 0.0 for x in _duty(paket))


@contextlib.contextmanager
def _aparat(kok: Path, *, olay: bool = False, gecikme: float = 0.0, seans: bool = False, kapatma: float = 0.0):
    import pemf_backend.event_bus as eb
    import pemf_backend.headless_core as hcm
    from pemf_backend.api import api_server as api
    from pemf_backend.device import estop_latch
    from pemf_backend.device import live_state as ls
    from pemf_backend.device.hardware_controller import HardwareController

    estop_latch.sifirla("test-izolasyon")
    d = types.SimpleNamespace(
        acilan=[],
        yazilan=[],
        port_var=True,
        acilis_mumkun=True,
        gecikme=gecikme,
        kapi=None,
        kapida=threading.Event(),
        kanca=None,
        durdur_bitti=[],
        mqtt=[],
    )

    class _Conn:
        def __init__(self, ad: str):
            self.ad = ad
            self.port = "COM_TEST"
            self.is_open = True

        def readline(self):
            time.sleep(0.02)
            return b""

        def write(self, b):
            b = bytes(b)
            kapi = d.kapi
            if kapi is not None and not kapi.is_set():
                d.kapida.set()
                kapi.wait(10)
            if d.kanca is not None:
                d.kanca(self, b)
            d.yazilan.append((time.perf_counter(), self.ad, b))

        def close(self):
            self.is_open = False

    class _Tasima:
        def __init__(self, *a, **k):
            pass

        def open_and_handshake(self, stop_event=None, on_line=None):
            if not d.acilis_mumkun or any(c.is_open for c in d.acilan):
                return None  # port yok / TEK ERISIM
            c = _Conn(f"C{len(d.acilan)}")
            d.acilan.append(c)
            if len(d.acilan) > 1 and d.gecikme:
                time.sleep(d.gecikme)  # uretimde VCP_SETTLE_TIME_SEC=2,0 + el sikisma
            return types.SimpleNamespace(serial=c)

        def close_serial(self, c):
            if kapatma and c.is_open:
                time.sleep(kapatma)  # gercek COM: okuyucu readline'da blokluyken kapatma ms surebilir
            c.close()

        def port_hala_var(self, _port):
            return d.port_var

    def _soket_yok(*_a, **_k):
        raise OSError("aparat: UDP soketi kurulmaz")

    def _mqtt(topic, payload):
        d.mqtt.append((time.perf_counter(), topic))
        return False

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(hcm, "Stm32SerialTransport", _Tasima)
        mp.setattr(hcm, "_PORT_CHECK_S", 0.05)
        mp.setattr(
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
        mp.setattr(hcm, "get_patient_database", lambda *_a, **_k: object())
        mp.setattr(hcm, "get_session_manager", lambda *_a, **_k: object())
        mp.setattr(api, "_mqtt_publish", _mqtt)
        mp.setattr(api, "_estop_cloud_mirror", lambda *_a, **_k: None)
        mp.setattr(api, "_push_notification", lambda *_a, **_k: None)
        with api._session_lock:
            eski_seans = dict(api._active_session)
        with ls._live_state_lock:
            eski_canli = copy.deepcopy(ls._live_state)
        yeni_bus = None
        if olay:
            yeni_bus = eb.EventBus()
            mp.setattr(eb, "_event_bus_instance", yeni_bus)
            mp.setattr(api, "_event_bus_registered", False)
            api._register_event_bus_handlers()
            bus = yeni_bus
        else:
            bus = types.SimpleNamespace(publish=lambda *_a, **_k: None)
        core = hc = None
        try:
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update({"is_active": False, "coil_ids": []})
            core = hcm.HeadlessCore(kok, start_headless_services=False, event_bus=bus)
            hc = HardwareController(core)
            hc._keep_alive_stop.set()  # paketler yalniz olcum cagrilarindan (ve elle _tick) gelsin
            hc._keep_alive_thread.join(timeout=2)
            mp.setattr(api.state, "hardware", hc)
            if not olay:
                with ls._live_state_lock:
                    ls._live_state["stm"] = "online"
            assert _bekle(lambda: bool(d.acilan) and core.stm_is_connected), "aparat: STM baglanmadi"
            if olay:
                assert _bekle(lambda: ls._live_state["stm"] == "online"), "aparat: canli durum online olmadi"
            if seans:
                with api._session_lock:
                    api._active_session.update(
                        {
                            "is_active": True,
                            "session_id": "i5-seans",
                            "coil_ids": [1],
                            "db_session_id": None,
                            "started_epoch": time.time(),
                            "start_mono": time.monotonic(),
                            "duration_minutes": 0,
                        }
                    )
            yield core, hc, d, api
        finally:
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update({"is_active": False})
            if core is not None:
                core._hw_sender_stop.set()
                for t in list(threading.enumerate()):
                    if getattr(t, "_target", None) == core._hw_sender_worker:
                        t.join(timeout=3)
            for c in d.acilan:
                c.close()
            if hc is not None:
                hc.stop()
            for t in list(threading.enumerate()):
                if t.name.startswith("estop-"):
                    t.join(timeout=5)
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update(eski_seans)
            with ls._live_state_lock:
                ls._live_state.clear()
                ls._live_state.update(eski_canli)
            if yeni_bus is not None:
                yeni_bus.shutdown()
            estop_latch.sifirla("test-izolasyon")


def _surulen_bobin(hc, d, coil_id: int = 1) -> None:
    once = len(d.yazilan)
    assert hc.update_coil(coil_id, 100.0, 30.0, 0.0, 1, start=True) is True
    assert _bekle(lambda: any(not _stop_mu(b) for _, _, b in d.yazilan[once:]), DUZENEK_SN), "aparat: RUN yazilmadi"


def _gondericiyi_oldur(core) -> None:
    """D1.55 kapisindaki ayni yontem: `except Exception`in yakalamadigi SystemExit ile HWSender olur
    (okuyucusu ve acik tutamagi geride kalir)."""
    q = core._hw_send_queue
    orj = q.get
    kez = {"n": 0}

    def _olumcul_get(*a, **k):
        if kez["n"] == 0:
            kez["n"] = 1
            raise SystemExit("aparat: HWSender'i oldur")
        return orj(*a, **k)

    q.get = _olumcul_get
    t = core._hw_sender_thread
    assert _bekle(lambda: not t.is_alive(), DUZENEK_SN), "aparat: gonderici olmedi"


def _durdurma_zamanini_kaydet(hc, d) -> None:
    orj = hc.stop_all_coils

    def _sayan():
        r = orj()
        d.durdur_bitti.append(time.perf_counter())
        return r

    hc.stop_all_coils = _sayan


def _calisan_gondericiler(core) -> list:
    return [t for t in threading.enumerate() if getattr(t, "_target", None) == core._hw_sender_worker and t.is_alive()]

# Author: mertaygn, cglrgrkn
"""DS-23 (C7 kapanış notu 5) — yalnız bu bilgisayara açık sunucu kendini ağa DUYURMAZ.

ÖLÇÜLDÜ (`ZINCIR/proje-yapisi/c7/kayit/dinleyici.txt`): `--host 127.0.0.1 --no-headless-services` ile açılan sunucu yine
`_pemfvet._tcp` ilanı yapıyordu (UDP 5353, üç dış arayüz) — telefon bağlanamayacağı bir cihaz görür, Windows derleme sırasında
güvenlik duvarı sorusu açar. Ağa açık olağan kurulumda ilan AYNEN sürer (telefon cihazı böyle bulur).

Burada `lifespan` GERÇEKTEN koşar ve gerçek `_start_mdns_service` çağrılır; yalnız Zeroconf sayaçlı sahtedir (ağa çıkılmaz)."""

import argparse
import sys
import threading

import pytest


class _Zeroconf:
    def __init__(self):
        self.opened = 0
        self.names = []

    def __call__(self, *a, **k):
        self.opened += 1
        return self

    def register_service(self, info, *a, **k):
        self.names.append(info.name)


@pytest.fixture
def scene(monkeypatch):
    """Sahte zeroconf + TEST-NET adresi + gerçek mDNS başlatıcısı; bağlama kararı önbelleği her testte sıfırdan."""
    from pemf_backend.api import api_server
    from pemf_backend.network import auto_discovery, zeroconf_singleton
    from pemf_backend.security import auth

    fake = _Zeroconf()
    monkeypatch.setattr(zeroconf_singleton, "get_shared_zeroconf", fake)
    monkeypatch.setattr(zeroconf_singleton, "add_reregister_callback", lambda *a, **k: None)
    monkeypatch.setattr(auto_discovery, "_get_local_ip", lambda *a, **k: "192.0.2.10")
    monkeypatch.setattr(auto_discovery, "_mdns_started", False)
    monkeypatch.setattr(auto_discovery, "_announcements_enabled", True, raising=False)
    monkeypatch.setattr(auth, "_LOOPBACK_BIND", None)
    real = sys.modules["pemf_testkit.plugin"]._GERCEK_MDNS_BASLATICI
    assert real is not None and real.__name__ == "_start_mdns_service"
    monkeypatch.setattr(api_server, "_start_mdns_service", real)
    return fake


def _run_lifespan():
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server

    with TestClient(api_server.app):
        pass
    for t in threading.enumerate():
        if t.name == "PEMFmDNSService":
            t.join(timeout=10)


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "::1", "127.0.0.2"])
def test_loopback_server_stays_silent(scene, monkeypatch, host):
    from pemf_backend.network import auto_discovery

    monkeypatch.setenv("PEMF_API_HOST", host)
    _run_lifespan()
    assert (scene.opened, scene.names) == (0, []), "yalnız bu bilgisayara açık sunucu ağa ilan yaptı"
    assert auto_discovery._mdns_started is False, "arayüz değişince yeniden ilan etmek üzere işaretlenmiş"


@pytest.mark.parametrize("host", ["0.0.0.0", "192.0.2.10", None])
def test_server_open_to_the_network_is_still_found(scene, monkeypatch, host):
    """Karşıt: ağa açık kurulumda (varsayılan dahil) telefon cihazı bulmaya devam eder."""
    if host is None:
        monkeypatch.delenv("PEMF_API_HOST", raising=False)
    else:
        monkeypatch.setenv("PEMF_API_HOST", host)
    _run_lifespan()
    assert len(scene.names) == 1 and scene.names[0].endswith("._pemfvet._tcp.local.")


@pytest.mark.parametrize("asked", [True, False])
def test_no_headless_services_also_silences_the_announcement(scene, monkeypatch, asked):
    """`--no-headless-services` «ağ keşfi başlatma» der: ağa açık olsa bile ilan yok. Bayrak yoksa ilan sürer."""
    from pemf_backend import backend_service

    monkeypatch.setenv("PEMF_API_HOST", "0.0.0.0")
    backend_service.apply_discovery_choice(argparse.Namespace(no_headless_services=asked))
    _run_lifespan()
    assert len(scene.names) == (0 if asked else 1)


def test_the_service_entry_point_applies_the_choice(monkeypatch):
    """Kablo: `main()` bayrağı, sunucu nesnesi kurulmadan ÖNCE uygular (lifespan ondan sonra koşar)."""
    from pemf_backend import backend_service

    class _Stop(Exception):
        pass

    order = []

    def stop():
        order.append("data-dir")
        raise _Stop

    monkeypatch.setattr(backend_service, "apply_discovery_choice", lambda a: order.append(a.no_headless_services))
    monkeypatch.setattr(backend_service, "get_app_data_directory", stop)
    for name in ("PEMF_API_HOST", "PEMF_API_PORT", "PEMF_HEADLESS"):
        monkeypatch.setenv(name, "0")
    with pytest.raises(_Stop):
        backend_service.main(["--host", "127.0.0.1", "--port", "52076", "--no-headless-services"])
    assert order == [True, "data-dir"]


@pytest.mark.parametrize(
    ("host", "esp", "announced"),
    [("0.0.0.0", False, True), ("127.0.0.1", False, False), ("127.0.0.1", True, True)],
)
def test_broker_announcement_follows_the_same_rule(monkeypatch, host, esp, announced):
    """İkinci ilan yolu (`pemf-gateway`, broker): loopback sunucuda o da susar. ESP AÇIKSA sürer — ESP broker'ı (ve ACİL DURDUR
    iletisini) bu adla bulur, broker API'nin bağlandığı adresten bağımsızdır."""
    from types import SimpleNamespace

    from pemf_backend import headless_core
    from pemf_backend.device import live_state
    from pemf_backend.network import auto_discovery
    from pemf_backend.security import auth

    seen = {}

    class _Service:
        def __init__(self, **k):
            seen.update({key: v for key, v in k.items() if key == "start_mdns"})

        def start(self):
            pass

    monkeypatch.setenv("PEMF_API_HOST", host)
    monkeypatch.setattr(auth, "_LOOPBACK_BIND", None)
    monkeypatch.setattr(auto_discovery, "_announcements_enabled", True, raising=False)
    monkeypatch.setattr(live_state, "esp_etkin", lambda: esp)
    for name in ("MosquittoSupervisor", "NetworkStatusService", "UdpDiscoveryService"):
        monkeypatch.setattr(headless_core, name, _Service)
    import logging

    core = SimpleNamespace(event_bus=None, api_port=1, logger=logging.getLogger("t"))
    headless_core.HeadlessCore.start_headless_services(core)
    assert seen == {"start_mdns": announced}

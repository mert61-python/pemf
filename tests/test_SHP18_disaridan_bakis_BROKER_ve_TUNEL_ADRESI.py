# -*- coding: utf-8 -*-
"""SHP-18 (istem 136 G1; dışarıdan bakış `ZINCIR\\R242\\…\\dis_goz.py`: anahtarsız 43 GET ucu LAN + tünel — güvenlik TEMİZ, iki küçük iz).

(a) ESP BİLEREK kapalıyken (varsayılan, Ö.4-Y7) mosquitto yine başlatılıyor ve 0.0.0.0:1883 dinliyordu — broker'ı kullanan alt sistem yok
    (STM seri hatta; ESP STOP'u `devre_disi`, D1.98). DÜZELTME: gözetim broker'ı yalnız ESP açıkken başlatır (`ensure_running`); ayar
    dosyası deps katmanında (K8) — DOKUNULMAZ.
(b) `/api/health` (anahtarsız) eşleşmemiş LAN istemcisine cihazın TÜNEL (internet) adresini veriyordu; telefon tünel adresini buluttan alır
    (`getRemoteUrlForDevice`), sağlıktaki alanı hiçbir istemci okumuyor (ölçüldü: frontend/ui, launcher). DÜZELTME: `tunnelUrl` yalnız cihazın
    kendi ekranına (loopback) — `/api/discovery` de aynı. KALANLAR (bilinçli): `deviceId` (K2: keşif / yanlış-cihaz koruması / anahtar
    halkası; 2.4.2 telefonları bunu bekliyor) ve `localIp` (tünelden bağlı telefon aynı Wi-Fi'de LAN'a bununla geçer).
GERÇEK: `HeadlessCore.start_headless_services` (hizmet sınıfları kayıtçı — gerçekleri 1883 / 5051 / 5353 dinler), uç (TestClient).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

LAN = ("192.168.137.20", 52001)
YEREL = ("127.0.0.1", 52003)
TUNEL_SOKET = ("127.0.0.1", 52004)
TUNEL = {"cf-connecting-ip": "203.0.113.4", "cf-ray": "9b-IST"}
TUNEL_ADRESI = "https://ornek-tunel.trycloudflare.com"


def _gozetim_kurulumu(monkeypatch, esp: str | None, zorla: bool = True) -> dict:
    import pemf_backend.headless_core as hcm

    if esp is None:
        monkeypatch.delenv("PEMF_ESP_ENABLED", raising=False)
    else:
        monkeypatch.setenv("PEMF_ESP_ENABLED", esp)
    kur: dict = {}

    class _Gozetim:
        def __init__(self, **kw):
            kur.update(kw)

        def start(self):
            kur["basladi"] = True

    class _Bos:
        def __init__(self, **kw):
            pass

        def start(self):
            pass

    monkeypatch.setattr(hcm, "MosquittoSupervisor", _Gozetim)
    monkeypatch.setattr(hcm, "NetworkStatusService", _Bos)
    monkeypatch.setattr(hcm, "UdpDiscoveryService", _Bos)
    c = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    c.event_bus = object()
    c.api_port = 8123
    import logging

    c.logger = logging.getLogger("shp18")
    c.start_headless_services(ensure_mosquitto=zorla)
    return kur


@pytest.mark.parametrize("esp", [None, "0"])
def test_KRITIK_a_ESP_kapaliyken_broker_BASLATILMAZ_gozetim_yine_kurulur(monkeypatch, esp):
    kur = _gozetim_kurulumu(monkeypatch, esp)
    assert kur.get("basladi") is True  # gözetim (durum + mDNS) yine koşar
    assert kur["ensure_running"] is False, "ESP kapalıyken broker zorla başlatılıyor (0.0.0.0:1883 dinler)"


def test_KARSIT_a_ESP_aciksa_broker_eskisi_gibi_BASLATILIR(monkeypatch):
    assert _gozetim_kurulumu(monkeypatch, "1")["ensure_running"] is True


def test_KARSIT_a_ESP_acik_ama_operator_zorlamayi_KAPATTI_baslatilmaz(monkeypatch):
    """`backend_service --no-mosquitto-ensure` (sunucu profili / harici broker) ESP açıkken de geçerli kalır."""
    assert _gozetim_kurulumu(monkeypatch, "1", zorla=False)["ensure_running"] is False


@pytest.fixture
def uc(monkeypatch):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server
    from pemf_backend.network import tunnel_manager

    monkeypatch.setenv("PEMF_ENABLE_TUNNEL", "1")
    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(tunnel_manager, "get_tunnel_url", lambda: TUNEL_ADRESI)

    def c(adres):
        return TestClient(api_server.app, client=adres)

    return c


@pytest.mark.parametrize("yol", ["/api/health", "/api/discovery"])
def test_KRITIK_b_eslesmemis_LAN_istemcisine_TUNEL_adresi_VERILMEZ(uc, yol):
    g = uc(LAN).get(yol).json()
    assert g.get("tunnelUrl") is None, f"{yol} eşleşmemiş LAN istemcisine cihazın internet adresini verdi"


@pytest.mark.parametrize("yol", ["/api/health", "/api/discovery"])
def test_KARSIT_b_cihazin_KENDI_ekrani_tunel_adresini_GORUR_tunel_GORMEZ(uc, yol):
    assert uc(YEREL).get(yol).json().get("tunnelUrl") == TUNEL_ADRESI
    assert uc(TUNEL_SOKET).get(yol, headers=TUNEL).json().get("tunnelUrl") is None


def test_KARSIT_b_kesif_alanlari_KALIR_deviceId_LANa_localIp_herkese(uc):
    """K2: 2.4.2 telefonları ve keşif `deviceId`ye dayanır; `localIp` tünelden LAN'a geçişte okunur — kaldırılmaz."""
    lan = uc(LAN).get("/api/health").json()
    assert lan.get("deviceId") and lan.get("service") == "PEMF-Vet"
    assert "localIp" in lan and "localIp" in uc(TUNEL_SOKET).get("/api/health", headers=TUNEL).json()

# -*- coding: utf-8 -*-
"""LE1 f2 (istem 68 · 66 CT1 bulgusu 27-11) — "cihazın kendi ekranı" kararı TEK loopback kuralıyla verilir.

ÖLÇÜLEN (`7aec3d0f`, gerçek uygulama): üç ayrı kural vardı —
  * kimlik ara katmanı (`is_local_request`) `127.0.0.0/8`i yerel sayıyor ama IPv4-eşlemeli `::ffff:127.0.0.1`i UZAK sayıyordu (401);
  * `is_loopback_request` / `cihazin_kendisinden_mi` eşlemeliyi cihaz sayıyor ama `127.0.0.2`yi SAYMIYORDU (`delete_all` 403);
  * istemci `backendBuMakinede()` `[::1]`i hiç tanımıyordu (ayrı jest kapısı).
YS2 `kaydet=1`, YS3e indirme, A-03 tümünü sil ve LE1 c3 toplu sahipsiz silme bu ayrıma dayanır.

KURAL (`pemf_backend.security.auth.loopback_adresi_mi`): 127.0.0.0/8 · ::1 · ::ffff:127.x — SOKETİN uzak adresi esas; istemcinin gönderdiği başlık
(X-Forwarded-For, cf-connecting-ip) loopback YAPMAZ, tünel isteği (cloudflared 127.0.0.1'den bağlanır ama başlık taşır) loopback SAYILMAZ.
GERÇEK: `pemf_backend.security.auth` işlevleri + gerçek uygulama (TestClient, istemci adresi soket düzeyinde).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

CIHAZ = ["127.0.0.1", "127.0.0.2", "127.255.255.254", "::1", "::ffff:127.0.0.1", "::ffff:127.9.8.7"]
CIHAZ_DEGIL = ["192.168.137.20", "10.0.0.5", "::ffff:192.168.1.5", "203.0.113.4", "fe80::1", "", "localhost", "bozuk"]


@pytest.mark.parametrize("adres", CIHAZ)
def test_KRITIK_f2_loopback_kumesi_CIHAZ_sayilir(adres):
    from pemf_backend.security import auth

    assert auth.loopback_adresi_mi(adres) is True, adres
    assert auth.is_loopback_request(adres) is True, adres
    assert auth.is_local_request(adres) is True, adres


@pytest.mark.parametrize("adres", CIHAZ_DEGIL)
def test_KARSIT_f2_loopback_disi_CIHAZ_sayilmaz(adres):
    from pemf_backend.security import auth

    assert auth.loopback_adresi_mi(adres) is False, adres
    assert auth.is_loopback_request(adres) is False, adres


def test_KRITIK_f2_tunel_istegi_loopback_SAYILMAZ():
    from pemf_backend.security import auth

    for adres in CIHAZ:
        assert auth.is_loopback_request(adres, via_proxy=True) is False, adres
        assert auth.is_local_request(adres, via_proxy=True) is False, adres


def _c(host):
    from pemf_backend.api import api_server

    return TestClient(api_server.app, client=(host, 51871))


@pytest.mark.parametrize("adres", ["127.0.0.2", "::ffff:127.0.0.1"])
def test_KRITIK_f2_cihaz_ekrani_tumunu_sil_kapisini_GECER(adres):
    """A-03 kapısı (`cihazin_kendisinden_mi`): cihaz adresi onay gövdesine (400) ulaşır, 'yalnız cihazdan' 403'ü almaz."""
    r = _c(adres).post("/api/patients/delete_all", json={})
    assert r.status_code == 400, (adres, r.status_code, r.text[:160])


@pytest.mark.parametrize(
    "adres,baslik",
    [
        ("192.168.137.20", {"X-Forwarded-For": "127.0.0.1"}),
        ("192.168.137.20", {"cf-connecting-ip": "127.0.0.1"}),
        ("127.0.0.1", {"cf-ray": "9b-IST", "cf-connecting-ip": "203.0.113.4"}),
        ("::ffff:127.0.0.1", {"X-Forwarded-For": "203.0.113.4"}),
    ],
)
def test_KARSIT_f2_baslik_SAHTELENEMEZ_tunel_cihaz_degil(adres, baslik):
    r = _c(adres).post("/api/patients/delete_all", json={}, headers=baslik)
    assert r.status_code in (401, 403), (adres, baslik, r.status_code)


def test_KRITIK_f2_ara_katman_esleme_loopbacki_cihaz_sayar(monkeypatch):
    """Üretim profili (kimlik zorunlu): eşlemeli loopback cihaz ekranıdır — anahtarsız hasta listesi alır (eskiden 401)."""
    import pemf_backend.security.auth as auth

    monkeypatch.setattr(auth, "_require", True)
    assert _c("::ffff:127.0.0.1").get("/api/patients").status_code == 200
    assert _c("127.0.0.2").get("/api/patients").status_code == 200

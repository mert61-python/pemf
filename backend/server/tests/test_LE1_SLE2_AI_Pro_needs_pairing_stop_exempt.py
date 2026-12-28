# -*- coding: utf-8 -*-
"""LE1 S-LE.2 (istem 68 · sahip 28-11 "karar bekleyenlerde önerilenleri kullan") — AI Pro (otonom seans — bobin SÜRER) uçları artık
EŞLEŞTİRME ister; DURDURMA uçları her cihazdan anahtarsız kalır (Ö.4-Y8 · A-25).

ÖLÇÜLEN (`c82a8892`): `/api/ai/pro` + `/api/ai/ai_pro` önekleri `_EXEMPT_PREFIXES`teydi (sahip 2026-07-01: "uzaktan başlat / durdur,
token istemesin") → klinik ağındaki eşleştirilmemiş cihaz ve tünel adresini bilen herkes kimliksiz otonom seans BAŞLATABİLİYORDU;
Y329 ("yetkili uçlar yalnız eşleştirilmiş cihaza") bununla çelişiyordu. Sahip 28-11 önerilen seçeneği seçti.
KURAL: önekler muaf listeden ÇIKAR; `/api/ai/pro/stop` + `/api/ai/pro/hazirlik/durdur` TAM yol olarak muaf (durdurma). AI ANALİZ uçları
(`/api/ai/vision|disease|rna|sound` — bobin sürmez) AYNEN muaf. Cihazın kendisi (loopback) ve eşleştirilmiş cihaz her şeye erişir.
GERÇEK: uygulama (TestClient — istemci adresi soket düzeyinde), `pemf_backend.security.pairing` (conftest geçici kaydı).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

LAN = ("192.168.137.30", 52301)
YEREL = ("127.0.0.1", 52302)
TUNEL_SOKET = ("127.0.0.1", 52303)
TUNEL = {"cf-connecting-ip": "203.0.113.4", "cf-ray": "9b-IST"}
BASLATMA = [
    ("POST", "/api/ai/pro/start"),
    ("POST", "/api/ai/pro/propose"),
    ("POST", "/api/ai/pro/approve"),
    ("POST", "/api/ai/pro/organ"),
    ("POST", "/api/ai/pro/surdur"),  # TE-4 · Y521: sürdürme START tarafıdır → eşleştirme ister
    ("POST", "/api/ai/pro/calibrate"),
    ("POST", "/api/ai/pro/hazirlik/baslat"),
    ("POST", "/api/ai/ai_pro/frame"),
    ("GET", "/api/ai/pro/status"),
    ("GET", "/api/ai/pro/kalibrasyon"),
    ("POST", "/api/ai/pro/kalibrasyon/kaydet"),
]
DURDURMA = ["/api/ai/pro/stop", "/api/ai/pro/hazirlik/durdur"]


@pytest.fixture
def o(monkeypatch):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server

    monkeypatch.setenv("PEMF_ENABLE_TUNNEL", "1")
    monkeypatch.setattr(auth, "_require", True)

    def c(adres):
        return TestClient(api_server.app, client=adres)

    return type("O", (), {"c": staticmethod(c), "auth": auth})


def _istek(c, yontem, yol, bas=None):
    return c.get(yol, headers=bas or {}) if yontem == "GET" else c.post(yol, json={}, headers=bas or {})


@pytest.mark.parametrize("yontem,yol", BASLATMA)
def test_KRITIK_SLE2_AI_Pro_eslesmemis_LANdan_ve_tunelden_KIMLIKSIZ_401(o, yontem, yol):
    lan = _istek(o.c(LAN), yontem, yol)
    assert lan.status_code == 401 and lan.json().get("kod") == "eslestirilmemis", (yol, lan.status_code, lan.text[:120])
    assert _istek(o.c(TUNEL_SOKET), yontem, yol, TUNEL).status_code == 401, yol


@pytest.mark.parametrize("yontem,yol", BASLATMA)
def test_KARSIT_SLE2_AI_Pro_eslesmis_cihaz_ve_cihaz_ekrani_UCA_ulasir(o, yontem, yol):
    from pemf_backend.security import pairing as eslesme

    anahtar, _ = eslesme.eslestir("t")
    for c, bas in (
        (o.c(LAN), {"X-API-Key": anahtar}),
        (o.c(YEREL), {}),
        (o.c(TUNEL_SOKET), dict(TUNEL, **{"X-API-Key": anahtar})),
    ):
        r = _istek(c, yontem, yol, bas)
        assert r.status_code != 401 and r.json().get("kod") != "eslestirilmemis", (yol, r.status_code, r.text[:120])


@pytest.mark.parametrize("yol", DURDURMA)
@pytest.mark.parametrize("adres,bas", [(LAN, {}), (TUNEL_SOKET, TUNEL)], ids=["lan", "tunel"])
def test_KRITIK_SLE2_AI_Pro_DURDURMA_her_cihazdan_ANAHTARSIZ(o, yol, adres, bas):
    r = o.c(adres).post(yol, json={}, headers=bas)
    assert r.status_code not in (401, 403), (yol, r.status_code, r.text[:120])


@pytest.mark.parametrize("yol", ["/api/ai/vision", "/api/ai/disease", "/api/ai/rna", "/api/ai/sound"])
def test_KARSIT_SLE2_AI_ANALIZ_uclari_muafiyeti_AYNEN(o, yol):
    assert o.auth.is_exempt(yol) and o.auth.is_exempt(yol + "/x"), yol
    assert not o.auth.is_exempt("/api/ai/pro/start") and not o.auth.is_exempt("/api/ai/ai_pro/frame")

# -*- coding: utf-8 -*-
"""GI3 · GB-A3 (ORTA) — launcher çalışan backend'i SAHİPLENİRKEN ve Supabase access + refresh jetonunu DEVREDERKEN kimliği yalnız sabit
`"service":"PEMF-Vet"` gövdesiyle ölçüyordu; aynı PC'deki ikinci Windows hesabı loopback portunu önce bağlayıp o gövdeyi dönerse jetonlar
ona gidiyordu. `launcherNonce` sahiplenmeye çare DEĞİL: `/api/health` her yerel (loopback) sürece HAM yansıtır — başka hesap canlı
backend'den toplayıp sonra kendi dinleyicisinden tekrar oynatabilir.

Kural (backend yanı): launcher çocuğa `PEMF_SAHIPLIK_SIRRI` verir (kopyası yalnız kullanıcıya özel kurulum kökünde). Sır HİÇBİR yanıtta
görünmez; `GET /api/health?launcherChallenge=<hex>` yalnız loopback'e `launcherProof = HMAC-SHA256(sır, "<challenge>:<dinlenen port>")`
döner. Port bağı: başka porttaki sahte dinleyici meydan okumayı gerçek backend'e AKTARSA da kanıt o portu tutmaz.

Sahte YOK: gerçek FastAPI uygulaması (`TestClient`, loopback istemci); yalnız ortam değişkeni."""

from __future__ import annotations

import hashlib
import hmac

import pytest
from fastapi.testclient import TestClient

SIR = "a3f1c0de" * 8
MEYDAN = "0123456789abcdef" * 4


def _saglik(monkeypatch, *, sir=SIR, meydan=MEYDAN, istemci="127.0.0.1", port=8123, basliklar=None):
    from pemf_backend.api import api_server

    if sir is None:
        monkeypatch.delenv("PEMF_SAHIPLIK_SIRRI", raising=False)
    else:
        monkeypatch.setenv("PEMF_SAHIPLIK_SIRRI", sir)
    yol = "/api/health" if meydan is None else f"/api/health?launcherChallenge={meydan}"
    with TestClient(api_server.app, base_url=f"http://127.0.0.1:{port}", client=(istemci, 51234)) as c:
        r = c.get(yol, headers=basliklar or {})
    assert r.status_code == 200
    return r.json(), r.text


def _beklenen(meydan=MEYDAN, port=8123, sir=SIR):
    return hmac.new(sir.encode("utf-8"), f"{meydan}:{port}".encode("utf-8"), hashlib.sha256).hexdigest()


def test_GBA3_loopbacke_HMAC_kanit_doner_SIR_yanitta_GORUNMEZ(monkeypatch):
    govde, ham = _saglik(monkeypatch)
    assert govde.get("launcherProof") == _beklenen(), (
        "sahiplik kanıtı yok / yanlış — launcher backend'i sırla doğrulayamaz"
    )
    assert SIR not in ham, "sahiplik SIRRI yanıtta göründü (toplanıp tekrar oynatılabilirdi)"


def test_GBA3_kanit_DINLENEN_porta_bagli_aktarma_ise_yaramaz(monkeypatch):
    """Başka porttaki dinleyici meydan okumayı bu backend'e aktarırsa dönen kanıt ONUN portunu tutmaz."""
    govde, _ = _saglik(monkeypatch, port=8124)
    assert govde.get("launcherProof") == _beklenen(port=8124)
    assert govde.get("launcherProof") != _beklenen(port=8123)


@pytest.mark.parametrize(
    "durum,kw",
    [
        ("sır verilmemiş (eski launcher / servis modu)", {"sir": None}),
        ("meydan okuma yok", {"meydan": None}),
        ("meydan okuma kısa", {"meydan": "abc123"}),
        ("meydan okuma hex değil", {"meydan": "g" * 64}),
        ("meydan okuma çok uzun", {"meydan": "a" * 129}),
        ("tünel (Cloudflare başlığı)", {"basliklar": {"cf-connecting-ip": "203.0.113.10"}}),
        ("LAN istemcisi", {"istemci": "192.168.1.50"}),
    ],
)
def test_GBA3_kanit_YALNIZ_sir_meydan_okuma_ve_loopback_varken(monkeypatch, durum, kw):
    govde, ham = _saglik(monkeypatch, **kw)
    assert govde.get("launcherProof") is None, f"{durum}: kanıt üretildi"
    assert SIR not in ham
    assert govde.get("status") == "online" and govde.get("service") == "PEMF-Vet"  # karşıt: sağlık AYNEN


@pytest.mark.parametrize("sunucu", [None, (), ("127.0.0.1",), ("127.0.0.1", "8123"), ("127.0.0.1", None)])
def test_GBA3_dinlenen_PORT_bilinmezse_kanit_YOK_fail_closed(monkeypatch, sunucu):
    """GI3 (Y242 — test yazılabilen satıra pragma YASAK): ASGI `scope["server"]` yoksa / portu tamsayı değilse (unix soketi,
    eksik sunucu bilgisi) kanıt ÜRETİLMEZ — port bağı olmadan HMAC aktarmaya açık olurdu. Karşıt: aynı istek portla kanıt alır."""
    from pemf_backend.api import system_router
    from starlette.requests import Request

    monkeypatch.setenv("PEMF_SAHIPLIK_SIRRI", SIR)

    def _istek(srv):
        kapsam = {
            "type": "http",
            "method": "GET",
            "path": "/api/health",
            "headers": [],
            "query_string": f"launcherChallenge={MEYDAN}".encode(),
        }
        if srv is not None:
            kapsam["server"] = srv
        return Request(kapsam)

    assert system_router._sahiplik_kaniti(_istek(sunucu), True) is None
    assert system_router._sahiplik_kaniti(_istek(("127.0.0.1", 8123)), True) == _beklenen()

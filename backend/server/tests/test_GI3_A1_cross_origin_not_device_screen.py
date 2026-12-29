"""GI3 · GI2-A.1 = GB-A1 (YÜKSEK): LAN kökenli sayfa cihazın tarayıcısında açılınca loopback'ten "cihazın kendisi" SAYILMAZ.

Saldırı: klinik ağındaki bir sayfa (Origin ``http://192.168.50.23``) cihaz PC'sinin tarayıcısında açılır, ``fetch("http://127.0.0.1:<port>")``
atar. Soket loopback olduğu için LE1 (Y329) LAN sınırı atlanıyor, varsayılan CORS LAN kökenine ACAO verdiği için yanıt OKUNUYORDU: genel cihaz
anahtarı (``/api/auth/token``), kurtarma kodu, hasta listesi, cihaz-ekranı-yalnız uçlar.

Düzeltme: "cihazın kendisi" kararı Origin'e bağlı — Origin YOKSA (launcher reqwest, yerel istemci, aynı kökenli GET) ya da loopback kökeniyse
(``localhost`` / ``127.x`` / ``[::1]`` — uygulama penceresi ``http://127.0.0.1:<port>``) davranış AYNEN; başka her köken (LAN, ``*.local``,
``null``) cihaz ekranı DEĞİL → anahtar ister. CORS listesi bilerek DEĞİŞMEDİ (``test_security_hardening`` LAN web panelini izinli tutar;
delik Origin bağlamasıyla kapanır).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

LAN_KOKENI = "http://192.168.50.23"


@pytest.fixture
def uygulama(monkeypatch, tmp_path):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server
    from pemf_backend.security import pairing as eslesme

    monkeypatch.delenv("PEMF_API_TOKEN", raising=False)
    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(eslesme, "_dosya_yolu", tmp_path / eslesme.KAYIT_ADI)
    eslesme._sifirla_test_icin()
    yield api_server.app
    eslesme._sifirla_test_icin()


@pytest.mark.parametrize(
    "koken", [LAN_KOKENI, "http://pemf-vet.local:8000", "null", "http://127.0.0.1.evil.com", "https://saldirgan.ornek"]
)
def test_capraz_kokenli_sayfa_loopbackten_genel_anahtari_ALAMAZ(uygulama, koken):
    yerel = TestClient(uygulama, client=("127.0.0.1", 50111))
    r = yerel.get("/api/auth/token", headers={"Origin": koken})
    govde = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    assert r.status_code in (401, 403) and not (govde or {}).get("token"), (
        r.status_code,
        r.headers.get("access-control-allow-origin"),
    )


def test_kimlik_zorunlu_degilken_de_anahtar_ucu_capraz_kokene_VERMEZ(uygulama, monkeypatch):
    """Orta katman kimlik istemiyorsa (geliştirici kipi) anahtar ucunun KENDİ Origin denetimi tek savunma."""
    import pemf_backend.security.auth as auth

    monkeypatch.setattr(auth, "_require", False)
    yerel = TestClient(uygulama, client=("127.0.0.1", 50112))
    r = yerel.get("/api/auth/token", headers={"Origin": LAN_KOKENI})
    assert r.status_code == 403 and "token" not in r.json()
    assert yerel.get("/api/auth/token").status_code == 200


def test_capraz_kokenli_sayfa_korunan_ucu_ve_kurtarma_kodunu_OKUYAMAZ(uygulama):
    yerel = TestClient(uygulama, client=("127.0.0.1", 50113))
    assert yerel.get("/api/patients", headers={"Origin": LAN_KOKENI}).status_code == 401
    assert yerel.get("/api/system/recovery-code", headers={"Origin": LAN_KOKENI}).status_code in (401, 403)


@pytest.mark.parametrize(
    "baslik",
    [{}, {"Origin": "http://127.0.0.1:8000"}, {"Origin": "http://localhost:8081"}, {"Origin": "http://[::1]:8000"}],
    ids=["originsiz", "loopback-ip", "localhost", "ipv6"],
)
def test_KARSIT_cihazin_kendi_ekrani_ve_launcher_AYNEN(uygulama, baslik):
    yerel = TestClient(uygulama, client=("127.0.0.1", 50114))
    r = yerel.get("/api/auth/token", headers=baslik)
    assert r.status_code == 200 and r.json().get("token")
    assert yerel.get("/api/patients", headers=baslik).status_code == 200


class _Istek:
    def __init__(self, host, basliklar):
        self.headers = {k.lower(): v for k, v in basliklar.items()}
        self.client = type("C", (), {"host": host})()


def test_yetki_yardimcilari_capraz_kokeni_cihaz_saymaz():
    from pemf_backend.api import system_router
    from pemf_backend.security.auth import capraz_kokenli_mi, cihazin_kendisinden_mi, is_privileged_request

    lan = _Istek("127.0.0.1", {"Origin": LAN_KOKENI})
    kendi = _Istek("127.0.0.1", {"Origin": "http://127.0.0.1:8000"})
    originsiz = _Istek("::1", {})
    assert (cihazin_kendisinden_mi(lan), is_privileged_request(lan), system_router._loopback_mu(lan)) == (
        False,
        False,
        False,
    )
    assert (cihazin_kendisinden_mi(kendi), is_privileged_request(kendi), system_router._loopback_mu(kendi)) == (
        True,
        True,
        True,
    )
    assert (cihazin_kendisinden_mi(originsiz), system_router._loopback_mu(originsiz)) == (True, True)
    assert capraz_kokenli_mi({}) is False and capraz_kokenli_mi(None) is False
    assert capraz_kokenli_mi({"origin": "  "}) is False
    assert capraz_kokenli_mi({"origin": "HTTP://LOCALHOST"}) is False
    assert capraz_kokenli_mi({"origin": "http://localhost.evil.com"}) is True

# -*- coding: utf-8 -*-
"""SEC-1 (Y572 · istem 137 OK1 `DENETIM\\OLU-KOD.md` S-OK1.1 · R243 E:G4b) — hiçbir istemcinin çağırmadığı kimlik uçları SALDIRI YÜZEYİ.

KANIT (G4b, salt okuma): sahadaki 2.4.1 (`yayin/2.4.1` = c8727638) ve 2.4.2 (`yayin/2.4.2` = 80206ea2) kaynağında `frontend/ui` (masaüstü + APK
aynı kaynak), `frontend/web`, `frontend`, `launcher`, `scripts` içinde bu dört ucu çağıran 0; kurulu 2.4.2 demetinde (14 JS dosyası) ve
PEMFVetClient.exe'de 0 (aynı demette `operators/enroll` / `auth/exchange` var — karşılaştırma). Operatör girişi Supabase + cihaz PIN'i
(`/api/operators/*`). `register` / `login` / `reset` KİMLİKSİZ (muaf önek) idi: LAN'dan sınırsız hesap açma (PBKDF2), şifre deneme,
yönetici koduyla sıfırlama; `admin-code` sırrın kendisini döndürüyordu.
KAPI: bu uçlar uygulamada YOK — eşleşmemiş LAN istemcisi de cihazın kendi ekranı (loopback) da 2xx ALAMAZ, gövdede jeton / kod yok.
KARŞIT: kullanılan kimlik uçları (eşleştirme takası, operatör PIN'i, eşleşmiş cihazlar) yerinde.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

KALDIRILAN = [
    ("POST", "/api/auth/register", {"email": "saldirgan@ornek.test", "password": "Abcdefg1"}),
    ("POST", "/api/auth/login", {"email": "hekim@ornek.test", "password": "Abcdefg1"}),
    ("POST", "/api/auth/reset", {"email": "hekim@ornek.test", "admin_code": "TAHMIN", "new_password": "Abcdefg1"}),
    ("GET", "/api/auth/admin-code", None),
]
LAN = ("192.168.137.20", 52011)
LOOPBACK = ("127.0.0.1", 52012)


@pytest.fixture
def uygulama(monkeypatch):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server

    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(auth, "_loopback_only_bind", lambda: False)
    return api_server.app


@pytest.mark.parametrize("istemci", [LAN, LOOPBACK], ids=["LAN_eslesmemis", "cihaz_ekrani"])
@pytest.mark.parametrize(("yontem", "yol", "govde"), KALDIRILAN, ids=[y for _, y, _ in KALDIRILAN])
def test_KRITIK_SEC1_kullanilmayan_kimlik_ucu_YOK_2xx_ve_sir_DONMEZ(uygulama, istemci, yontem, yol, govde):
    c = TestClient(uygulama, client=istemci, raise_server_exceptions=False)
    r = c.request(yontem, yol, json=govde)
    assert not (200 <= r.status_code < 300), (
        f"{yol} hâlâ yanıt veriyor ({r.status_code}) — kullanılmayan kimlik ucu saldırı yüzeyi"
    )
    assert r.status_code in (401, 403, 404, 405), (yol, r.status_code, r.text[:200])
    metin = r.text.lower()
    assert '"token"' not in metin and '"code"' not in metin, f"{yol} gövdesi jeton / kod taşıyor"


def test_KRITIK_SEC1_uclar_ROTA_tablosunda_YOK():
    from pemf_backend.api import api_server

    yollar = {getattr(r, "path", "") for r in api_server.app.routes}
    kalan = sorted({y for _, y, _ in KALDIRILAN} & yollar)
    assert not kalan, f"kaldırılan kimlik uçları rota tablosunda: {kalan}"


@pytest.mark.parametrize(
    "yol", ["/api/auth/exchange", "/api/auth/token", "/api/operators", "/api/operators/enroll", "/api/operators/verify"]
)
def test_KARSIT_SEC1_kullanilan_kimlik_uclari_YERINDE(yol):
    from pemf_backend.api import api_server

    assert yol in {getattr(r, "path", "") for r in api_server.app.routes}, f"{yol} yanlışlıkla kaldırıldı"


@pytest.mark.parametrize("yol", ["/api/auth/register", "/api/auth/login", "/api/auth/reset", "/api/auth/login/x"])
def test_KRITIK_INCE20_kaldirilan_uclarin_ONEKI_muaf_DEGIL(yol):
    """INC-E-20 (R4a-4 · Y634): uçlar kaldırıldı ama `auth._EXEMPT_PREFIXES` önekleri kalmıştı — aynı adla eklenecek bir uç kimliksiz açılırdı."""
    from pemf_backend.security import auth

    assert not auth.is_exempt(yol), f"{yol} hâlâ kimlik muafiyetinde"


@pytest.mark.parametrize("yol", ["/api/auth/exchange", "/api/health", "/api/session/stop"])
def test_KARSIT_INCE20_kullanilan_muafiyetler_YERINDE(yol):
    from pemf_backend.security import auth

    assert auth.is_exempt(yol), f"{yol} muafiyeti düştü (eşleştirme takası / sağlık / STOP)"

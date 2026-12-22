# -*- coding: utf-8 -*-
"""KP-3 C · `servers/auth_router.py` kapsanmayan kolları — her test bir DAVRANIŞ iddiası (uçlar doğrudan çağrılır, ağ YOK):

- `/api/auth/token`: sır deposu okunamazsa 500 + "token alınamadı" (istisna sızmaz, yığın izi yanıtta yok).
- `/api/auth/desktop-session`: sözlük olmayan JSON gövde boş sayılır → erişim jetonu yok → 422.
- `/api/auth/exchange`: çözülemeyen gövde = boş kod → 403 + deneme sayılır; doğru kodda sır deposu patlarsa 500 ve sayaç SIFIRLANIR.
- Kısıtlama kovası (eşleştirme): 1000'i aşınca YALNIZ süresi dolmuşlar atılır (etkin kilitler korunur).
- `_safe_compare`: dizgeye çevrilemeyen girdi → False (500 değil, sayaca yazılabilir).
- SEC-1 (R243 E:G4b): `/api/auth/register` · `/login` · `/reset` · `/admin-code` KALDIRILDI (çağıran yok) — kolları buradan çıktı.

Sahte EN ALT katta: sır deposu (`utils.secrets_manager.get_secret`), kimlik DB nesnesi (`get_auth_db` dönüşü), saat (`_time`), istek nesnesi.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import types

import pytest
from database import auth_db
from servers import auth
from servers import auth_router as ar
from utils import ceviri, secrets_manager


class _Istek:
    def __init__(self, govde=None, *, json_hatasi: Exception | None = None, host: str = "127.0.0.1", basliklar=None):
        self._govde = govde
        self._hata = json_hatasi
        self.headers = dict(basliklar or {})
        self.client = types.SimpleNamespace(host=host)

    async def json(self):
        if self._hata:
            raise self._hata
        return self._govde


class _KimlikDb:
    def __init__(self, kullanicilar=None, *, dogrulama_hatasi: Exception | None = None, kayit=(True, "")):
        self.k = dict(kullanicilar or {})
        self.dogrulama_hatasi = dogrulama_hatasi
        self.kayit = kayit
        self.dogrulanan: list = []

    def email_exists(self, e):
        return e in self.k

    def verify(self, e, p):
        self.dogrulanan.append(e)
        if self.dogrulama_hatasi:
            raise self.dogrulama_hatasi
        return self.k.get(e) == p

    def register(self, e, p):
        return self.kayit

    def reset_password(self, e, p):
        self.k[e] = p
        return True, ""


def _sirlar(monkeypatch, degerler: dict | None = None, hata: Exception | None = None):
    def _get(ad, *a, **k):
        if hata:
            raise hata
        return (degerler or {}).get(ad)

    monkeypatch.setattr(secrets_manager, "get_secret", _get)


@pytest.fixture
def temiz_kovalar(monkeypatch):
    monkeypatch.setattr(ar, "_exchange_throttle", {})


def _govde(yanit) -> str:
    return yanit.body.decode("utf-8")


def test_token_ucu_sir_deposu_patlarsa_500(monkeypatch):
    def _patla():
        raise OSError("api_token.txt okunamadı")

    monkeypatch.setattr(auth, "get_api_token", _patla)
    y = asyncio.run(ar._get_auth_token(_Istek()))
    assert y.status_code == 500 and ceviri.t("oturum.hata.tokenAlinamadi") in _govde(y)
    assert "api_token.txt" not in _govde(y), "istisna metni yanıta sızdı"


def test_masaustu_oturumu_sozluk_olmayan_govde_422():
    y = asyncio.run(ar._set_desktop_session(_Istek(["access_token", "x"])))
    assert y.status_code == 422 and ceviri.t("oturum.hata.accessTokenGerekli") in _govde(y)


def test_eslestirme_cozulemeyen_govde_403_ve_dogru_kodda_sir_hatasi_500(monkeypatch, temiz_kovalar):
    _sirlar(monkeypatch, {"pairing_code": "ABC123"})
    y = asyncio.run(ar._exchange_code_for_token(_Istek(json_hatasi=ValueError("bozuk json"), host="10.0.0.9")))
    assert y.status_code == 403
    kova = ar._exchange_throttle["10.0.0.9"]
    assert kova["fails"] == 1, "çözülemeyen gövde deneme sayılmadı"

    def _patla(*a, **k):
        raise OSError("eşleştirme kaydı kilitli")

    from servers import eslesme

    monkeypatch.setattr(
        eslesme, "eslestir", _patla
    )  # LE1: doğru kod artık cihaza özel anahtar YAZAR (genel anahtar değil)
    y = asyncio.run(ar._exchange_code_for_token(_Istek({"code": "abc123"}, host="10.0.0.9")))
    assert y.status_code == 500 and ceviri.t("oturum.hata.tokenAlinamadi") in _govde(y)
    assert kova["fails"] == 0, "doğru kod sonrası sayaç sıfırlanmadı"


@pytest.mark.parametrize(
    "kova_adi,fn",
    [
        ("_exchange_throttle", ar._exchange_bucket),
    ],
)
def test_kisitlama_kovasi_1000_asinca_yalniz_suresi_dolanlar_atilir(monkeypatch, kova_adi, fn):
    monkeypatch.setattr(ar, "_time", types.SimpleNamespace(time=lambda: 1000.0))
    kova = {f"dolmus{i}": {"fails": 0, "until": 999.0} for i in range(600)}
    kova.update({f"etkin{i}": {"fails": 3, "until": 2000.0} for i in range(401)})
    monkeypatch.setattr(ar, kova_adi, kova)
    yeni = fn("yeni-anahtar")
    assert yeni == {"fails": 0, "until": 0.0}
    assert not any(k.startswith("dolmus") for k in kova), "süresi dolmuş kova atılmadı"
    assert sum(k.startswith("etkin") for k in kova) == 401, "ETKİN kilit temizlikte silindi"


def test_guvenli_karsilastirma_cevrilemeyen_girdide_false():
    class _Cevrilemez:
        def __str__(self):
            raise TypeError("dizgeye çevrilemez")

    assert ar._safe_compare(_Cevrilemez(), "kod") is False
    assert ar._safe_compare("kod", "kod") is True

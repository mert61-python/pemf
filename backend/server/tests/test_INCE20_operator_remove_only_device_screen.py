# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-E-20 (R4 artımlı R4a-4 · Y634 · R243 E:G5-H) — `POST /api/operators/remove` YALNIZ cihazın kendi ekranından.

ÖLÇÜLEN (R4a-4 GY-1 / GY-2): SEC-1'in 5. ucu hiçbir istemcide çağrılmıyor (`git grep operators/remove` → yalnız auth_router + testler) ama
kapısı `enforce_privileged` (loopback VEYA geçerli cihaz anahtarı) idi → eşleşmiş HER telefon bir hekimin PIN kaydını silebiliyor, ardından
`/api/operators/enroll` aynı e-postayı YENİ kayıt sayıp saldırganın PIN'iyle açıyordu (iki adımda kimlik ele geçirme; Y109 atıf korumasının
baypası). Artık `auth.cihazin_kendisinden_mi` (127.0.0.1 / ::1; tünel / ters-proxy SAYILMAZ; cihaz anahtarı KABUL EDİLMEZ).
GERÇEK: uç, operatör kaydı (süreç-tekil auth DB), PIN doğrulaması, jetonlar.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

HEKIM = "dr.ince20@klinik.test"
PIN = "246810"
SALDIRGAN_PIN = "135791"
LAN = ("192.168.1.77", 51234)
LOOPBACK = ("127.0.0.1", 51235)


@pytest.fixture
def o(monkeypatch):
    from pemf_backend.api import api_server
    from pemf_backend.security import auth, operator_tokens
    from pemf_backend.security.auth_db import get_auth_db

    monkeypatch.setattr(
        auth, "check_token", lambda t: t == "ESLESMIS-TELEFON"
    )  # LAN istemcisi GEÇERLİ cihaz anahtarı taşır
    yerel = TestClient(api_server.app, client=LOOPBACK)
    lan = TestClient(api_server.app, client=LAN, headers={"X-API-Key": "ESLESMIS-TELEFON"})
    adb = get_auth_db()
    adb.remove_operator(HEKIM)
    r = yerel.post("/api/operators/enroll", json={"email": HEKIM, "display_name": "Ince20", "pin": PIN})
    assert r.status_code == 200, r.text[:300]
    try:
        yield type("O", (), {"yerel": yerel, "lan": lan, "adb": adb})
    finally:
        adb.remove_operator(HEKIM)
        operator_tokens.iptal_email(HEKIM)


def _kayitli(o) -> bool:
    return any(op.get("email") == HEKIM for op in o.yerel.get("/api/operators").json().get("data", []))


def test_KRITIK_INCE20_eslesmis_telefon_hekim_kaydini_SILEMEZ(o):
    from pemf_backend.common import translate as ceviri

    r = o.lan.post("/api/operators/remove", json={"email": HEKIM})
    assert r.status_code == 403, (r.status_code, r.text[:200])
    assert r.json()["detail"] == ceviri.t("kimlik.hata.operatorCikarmaCihazdan")
    assert _kayitli(o), "eşleşmiş telefon hekim kaydını sildi"


def test_KRITIK_INCE20_tunel_istegi_cihaz_ekrani_SAYILMAZ(o):
    r = o.yerel.post("/api/operators/remove", json={"email": HEKIM}, headers={"CF-Connecting-IP": "8.8.8.8"})
    assert r.status_code == 403, r.status_code
    assert _kayitli(o)


def test_KRITIK_INCE20_iki_adimda_kimlik_ELE_GECIRILEMEZ(o):
    # 1) sil (artık 403) → 2) aynı e-postayı saldırganın PIN'iyle kaydet: kayıt DURDUĞU için eski PIN istenir → reddedilir.
    assert o.lan.post("/api/operators/remove", json={"email": HEKIM}).status_code == 403
    r = o.lan.post("/api/operators/enroll", json={"email": HEKIM, "display_name": "Ince20", "pin": SALDIRGAN_PIN})
    assert r.status_code != 200, f"başkasının kaydı saldırgan PIN'iyle yeniden açıldı ({r.status_code})"
    assert (
        o.yerel.post("/api/operators/verify", json={"email": HEKIM, "pin": PIN}).status_code == 200
    )  # hekimin PIN'i geçerli
    assert o.yerel.post("/api/operators/verify", json={"email": HEKIM, "pin": SALDIRGAN_PIN}).status_code != 200


def test_KARSIT_INCE20_cihazin_kendi_ekrani_hekimi_CIKARIR_jetonu_dusurur(o):
    jeton = o.yerel.post("/api/operators/verify", json={"email": HEKIM, "pin": PIN}).json()["operator_token"]
    r = o.yerel.post("/api/operators/remove", json={"email": HEKIM})
    assert r.status_code == 200, r.text[:200]
    assert not _kayitli(o)
    from pemf_backend.security import operator_tokens

    assert operator_tokens.cozumle(jeton) == "", "çıkarılan hekimin jetonu geçerli kaldı"

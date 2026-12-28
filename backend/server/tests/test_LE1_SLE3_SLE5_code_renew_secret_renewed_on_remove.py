# -*- coding: utf-8 -*-
"""LE1 S-LE.3 + S-LE.5 (istem 68 · sahip 28-11 "karar bekleyenlerde önerilenleri kullan").

S-LE.3 ÖLÇÜLEN (`c82a8892`): eşleştirme kodu KALICI — cihaz ekranını bir kez görmüş biri sonra istediği an yeniden eşleşebiliyordu; kodu
değiştirmenin tek yolu ortam değişkeniyle (`PEMF_RESET_PAIRING_CODE=1`) yeniden başlatmaktı. KURAL: cihaz ekranında "Eşleştirme kodunu
yenile" (`POST /api/auth/eslestirme-kodu/yenile`, YALNIZ loopback + bilinçli JSON) — dosya (ekran / bulut kaydı) ve sır deposu (takas)
AYNI yeni koda; eski kod takasta 403; eşleşmiş telefonlar ETKİLENMEZ (anahtarları koddan bağımsız).
S-LE.5 ÖLÇÜLEN: çözümleme (eşleştirme) sırrı cihaz başına tek ve kalıcı — kaldırılan telefon tünel adresini çözmeye devam ediyordu. KURAL:
eşleştirme kaldırılınca sır YENİLENİR (bulut özeti bir sonraki kalp atışında yeni değere yazılır); öteki telefonların anahtarı geçerli kalır.
GERÇEK: uçlar (TestClient), `pemf_backend.security.pairing`, sır deposu + `pairing_code.txt` (conftest veri kökü), `sync_worker` (sahte EN ALT: Supabase).
"""

from __future__ import annotations

import hashlib

import pytest
from fastapi.testclient import TestClient

LAN = ("192.168.137.40", 52401)
YEREL = ("127.0.0.1", 52402)
YOL = "/api/auth/eslestirme-kodu/yenile"


@pytest.fixture
def o(monkeypatch):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server
    from pemf_backend.security import pairing as eslesme

    monkeypatch.setattr(auth, "_require", True)

    def c(adres):
        return TestClient(api_server.app, client=adres)

    return type("O", (), {"c": staticmethod(c), "es": eslesme})


def _kod(o):
    return o.c(YEREL).get("/api/health").json()["pairingCode"]


def test_KRITIK_SLE3_cihaz_ekrani_kodu_YENILER_eski_kod_GECMEZ_eslesmis_telefon_ETKILENMEZ(o):
    eski = _kod(o)
    a = o.c(LAN).post("/api/auth/exchange", json={"code": eski}).json()["token"]
    r = o.c(YEREL).post(YOL, json={})
    assert r.status_code == 200, r.text[:200]
    yeni = r.json()["kod"]
    assert yeni != eski and len(yeni) == 8 and _kod(o) == yeni
    assert o.c(LAN).post("/api/auth/exchange", json={"code": eski}).status_code == 403, "ESKİ kod hâlâ eşleştiriyor"
    assert o.c(LAN).post("/api/auth/exchange", json={"code": yeni}).status_code == 200
    assert o.c(LAN).get("/api/patients", headers={"X-API-Key": a}).status_code == 200, "eşleşmiş telefon kilitlendi"


def test_KRITIK_SLE3_kod_yenileme_YALNIZ_cihaz_ekranindan_ve_bilincli_JSON(o):
    a, _ = o.es.eslestir("t")
    eski = _kod(o)
    assert o.c(LAN).post(YOL, json={}, headers={"X-API-Key": a}).status_code == 403
    assert o.c(LAN).post(YOL, json={}).status_code == 401
    # GI3 · GI2-A.1: loopback DIŞI kökenli sayfa artık KİMLİK katmanında durur (401); içerik türü kapısı (415) cihazdaki yerel
    # kökenli sayfa için ölçülür (tek kalan ortam yetkisi).
    capraz = o.c(YEREL).post(
        YOL, content=b"{}", headers={"Content-Type": "text/plain", "Origin": "http://kotu.example"}
    )
    assert capraz.status_code == 401
    basit = o.c(YEREL).post(
        YOL, content=b"{}", headers={"Content-Type": "text/plain", "Origin": "http://localhost:3000"}
    )
    assert basit.status_code == 415
    assert _kod(o) == eski, "reddedilen istek kodu değiştirdi"


def test_KARSIT_SLE3_kod_yazilamazsa_503_eylem_iletisi_kod_degismez(o, monkeypatch):
    eski = _kod(o)

    def _patla(*a, **k):
        raise OSError("sır deposu kilitli")

    monkeypatch.setattr(o.es, "kodu_yenile", _patla)
    r = o.c(YEREL).post(YOL, json={})
    assert r.status_code == 503 and "yeniden başlatıp" in r.json()["detail"], r.text[:200]
    assert _kod(o) == eski


def test_KRITIK_SLE5_kaldirmada_cozumleme_sirri_YENILENIR_oteki_telefon_ETKILENMEZ(o):
    a, ka = o.es.eslestir("A")
    b, _ = o.es.eslestir("B")
    sir1 = o.es.cozumleme_sirri()
    assert o.es.kaldir(ka["kimlik"]) is True
    sir2 = o.es.cozumleme_sirri()
    assert sir2 != sir1 and len(sir2) >= 32, "kaldırılan telefon eski sırla tünel adresini çözmeye devam eder"
    o.es._sifirla_test_icin()
    assert o.es.cozumleme_sirri() == sir2, "yeni sır kalıcı yazılmadı"
    assert o.es.anahtar_gecerli(b) and not o.es.anahtar_gecerli(a)
    assert o.es.kaldir("yok-boyle-bir-kimlik") is False
    assert o.es.cozumleme_sirri() == sir2, "bulunamayan kaldırma sırrı değiştirdi"


def test_KRITIK_SLE5_bulut_ozeti_kaldirmadan_sonra_YENI_sirla_yazilir(o):
    from pemf_backend.network import sync_worker as sw

    kayit = []

    class _Rpc:
        def rpc(self, ad, govde):
            kayit.append((ad, govde))

            class _Y:
                def execute(self_inner):
                    return type("R", (), {"data": True})()

            return _Y()

    w = sw.CloudSyncWorker.__new__(sw.CloudSyncWorker)
    w.client = _Rpc()
    w._reg_secret = "BULUT-SIRRI"
    _, k = o.es.eslestir("A")
    assert w._cozumleme_sirri_kaydet("C1") is True
    o.es.kaldir(k["kimlik"])
    assert w._cozumleme_sirri_kaydet("C1") is True
    ozetler = [g["p_sir_ozet"] for a, g in kayit if a == "set_resolve_secret"]
    assert (
        len(ozetler) == 2
        and ozetler[1] == hashlib.sha256(o.es.cozumleme_sirri().encode("utf-8")).hexdigest() != ozetler[0]
    )

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""AYRICALIKLI UÇLAR — LAN MUAFİYETİ YOK (2026-08-09 üretim-hazırlık denetimi, ENGEL).

ARIZA: `backend/server/src/pemf_backend/security/auth.is_local_request` LAN'ı (10/8, 172.16/12, 192.168/16) auth-MUAF sayar ve
middleware bunu TÜM uçlara uygular. 2026-08-08'de eklenen uçlar niteliksel olarak farklıydı:
  • /api/data/export      → TÜM hasta+seans+AI geçmişini ÇAĞIRANIN parolasıyla tek dosyada verir
  • /api/ai/log/delete_all → VACUUM'lu, geri dönülemez siler
  • /api/operators/enroll  → bir hekimin kimliğini devralmaya izin verir
Bunlar LAN'a kimliksiz açıkken at-rest şifreleme HİÇBİR ŞEY korumaz — veriyi uygulamanın kendisi
çözüp teslim eder. Klinik hotspot parolası 2.4.1'e dek her makinede aynıydı (2.4.2 HU-242.1: cihaz başına); LAN yine güvenilmez.

KURAL: loopback (cihazın kendisi) VEYA geçerli cihaz token'ı. LAN TEK BAŞINA YETMEZ.
"""

import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="module")
def app():
    from pemf_backend.api import api_server

    return api_server.app


# LAN istemcisi taklidi: TestClient varsayılan 'testclient' host'u yerine GERÇEK bir LAN IP'si.
def _lan(app, **kw):
    return TestClient(app, client=("192.168.1.77", 51234), **kw)


def _loopback(app, **kw):
    return TestClient(app, client=("127.0.0.1", 51234), **kw)


@pytest.fixture(autouse=True)
def _operator_birakmaz():
    """O-A2.4: `/api/operators/enroll` kolları `a@x.com`u süreç-tekil auth DB'de BIRAKIP sıradaki teste devrediyordu
    (sonraki dosyalar "kayıtlı operatörlü cihaz" kipine düşerdi). Bu dosya yalnız yetki KAPISINI ölçer (`!= 403`); kaydın
    kendisi sonraki teste taşınmaz. Gözcü: conftest `_operator_kaydi_sizmaz`."""
    yield
    import sys

    adb = getattr(
        sys.modules.get("pemf_backend.security.auth_db"), "_auth_db", None
    )  # tekil yoksa kurulmaz (yan etki yok)
    if adb is None:
        return
    from pemf_backend.security import operator_tokens

    adb.remove_operator("a@x.com")
    operator_tokens.iptal_email("a@x.com")


AYRICALIKLI = [
    ("/api/data/export", {"passphrase": "p"}),
    ("/api/data/import", {"passphrase": "p", "blob_b64": "", "confirm": "REPLACE_ALL"}),
    ("/api/ai/log/delete", {"id": 1}),
    ("/api/ai/log/delete_all", {"confirm": "DELETE_ALL"}),
    ("/api/ai/log/delete_bulk", {"ids": [1], "confirm": "DELETE_SELECTED"}),
    ("/api/operators/enroll", {"email": "a@x.com", "display_name": "A", "pin": "123456"}),
    # INC-E-20 (R243 E:G5-H · Y634): `/api/operators/remove` artık DAHA SIKI — yalnız cihazın kendi ekranı (eşleşmiş anahtar da 403);
    # kapısı `backend/server/tests/test_INCE20_operator_remove_only_device_screen.py`.
]


@pytest.mark.parametrize("yol,govde", AYRICALIKLI)
def test_KRITIK_LAN_token_olmadan_REDDEDILIR(app, yol, govde):
    """Klinik WiFi'sindeki rastgele bir cihaz bu uçlara ERİŞEMEMELİ."""
    r = _lan(app).post(yol, json=govde)
    assert r.status_code == 403, f"{yol} LAN'dan kimliksiz gecti ({r.status_code})"
    assert "Yerel ağda olmak yeterli değildir" in r.json()["detail"]


@pytest.mark.parametrize("yol,govde", AYRICALIKLI)
def test_loopback_gecer(app, yol, govde):
    """Cihazın KENDİSİ (masaüstü client) engellenmemeli — fiziksel erişim zaten tam yetkidir."""
    r = _loopback(app).post(yol, json=govde)
    assert r.status_code != 403, f"{yol} loopback'ten 403 verdi — masaustu client kirilir"


@pytest.mark.parametrize("yol,govde", AYRICALIKLI)
def test_LAN_gecerli_token_ile_gecer(app, yol, govde, monkeypatch):
    """Eşleştirilmiş mobil uygulama LAN'da token taşır → meşru kullanım KIRILMAMALI."""
    from pemf_backend.security import auth

    monkeypatch.setattr(auth, "check_token", lambda t: t == "DOGRU-TOKEN")
    r = _lan(app).post(yol, json=govde, headers={"X-API-Key": "DOGRU-TOKEN"})
    assert r.status_code != 403, f"{yol} gecerli token'la 403 verdi"


@pytest.mark.parametrize("yol,govde", AYRICALIKLI)
def test_LAN_yanlis_token_REDDEDILIR(app, yol, govde, monkeypatch):
    from pemf_backend.security import auth

    monkeypatch.setattr(auth, "check_token", lambda t: t == "DOGRU-TOKEN")
    r = _lan(app).post(yol, json=govde, headers={"X-API-Key": "YANLIS"})
    assert r.status_code == 403


def test_KRITIK_tunel_istegi_loopback_SAYILMAZ(app):
    """cloudflared 127.0.0.1'DEN bağlanır → proxy başlığı varsa UZAK sayılmalı, yoksa internetten
    gelen bir istek 'cihazın kendisi' gibi görünürdü."""
    r = _loopback(app).post("/api/data/export", json={"passphrase": "p"}, headers={"CF-Connecting-IP": "8.8.8.8"})
    assert r.status_code == 403, "tunelden gelen istek loopback sayildi"


def test_bearer_basligi_da_kabul_edilir(app, monkeypatch):
    """Mobil istemci bazı yollarda Authorization: Bearer kullanır."""
    from pemf_backend.security import auth

    monkeypatch.setattr(auth, "check_token", lambda t: t == "T")
    r = _lan(app).post("/api/ai/log/delete", json={"id": 1}, headers={"Authorization": "Bearer T"})
    assert r.status_code != 403


def test_sorgu_parametresi_token_da_kabul_edilir(app, monkeypatch):
    from pemf_backend.security import auth

    monkeypatch.setattr(auth, "check_token", lambda t: t == "T")
    r = _lan(app).post("/api/ai/log/delete?token=T", json={"id": 1})
    assert r.status_code != 403


def test_SIRADAN_uclar_LAN_muafiyetini_KORUR(app):
    """⚠️ REGRESYON KAPISI: bu düzeltme YALNIZ yıkıcı/PII uçlarını kapsamalı. Telemetri/okuma
    uçları LAN'da token istemeye başlarsa mobil uygulama ve web arayüzü kırılır."""
    for yol in ("/api/health", "/api/ai/log?limit=1", "/api/patients", "/api/operators"):
        r = _lan(app).get(yol)
        assert r.status_code != 403, f"{yol} yanlislikla kapatildi — mesru kullanim kirilir"


# ── UZAKTAN PII OKUMA — kampanya S18'in doğruladığı özelliğin KİLİDİ (2026-08-15) ──────────
#
# Kampanya "araştırmacı profilinin görmemesi gereken bir PII, kimlik doğrulaması olmadan
# UZAKTAN alınabiliyor mu?" diye sordu; ölçülen cevap HAYIR. Ama bu özelliği kilitleyen bir
# test YOKTU — yani doğru davranış, kazara doğruydu ve sessizce kaybolabilirdi.
#
# ⚠️ BU TESTLER LAN MUAFİYETİNE DOKUNMAZ. LAN'ın token'sız okuyabilmesi BİLİNÇLİ bir karardır
# (`test_SIRADAN_uclar_LAN_muafiyetini_KORUR` onu mühürler: mobil app + web arayüzü LAN'da
# token'sız çalışır). Burada kilitlenen şey yalnız UZAK/TÜNEL istemcisidir.

# ⚠️ YALNIZ `/api/patients`. `/api/history/` BİLEREK DIŞARIDA: bu dosyanın DB fixture'ı yok ve
# geçmiş ucu gerçek veri dizinindeki tedavi DB'sini açmaya çalışıyor → bu makinede (çözülemeyen
# öksüz DB yüzünden) 500 veriyor ve testin ÖLÇTÜĞÜ ŞEY auth olmaktan çıkıyor. Kilitlenmek istenen
# değişmez "uzak istemci PII okuyamaz"dır; bunu tek bir PII taşıyan uç KANITLAR. Ucu eklemek
# isteyen ÖNCE izole bir DB fixture'ı yazmalı — aksi halde test, auth'u değil DB durumunu ölçer.
PII_TASIYAN_OKUMA_UCLARI = [
    "/api/patients",
]


@pytest.mark.parametrize("yol", PII_TASIYAN_OKUMA_UCLARI)
def test_KRITIK_UZAK_istemci_PII_okuyamaz(app, yol, monkeypatch):
    """Tünelden gelen (uzak) bir istemci, token'sız hasta PII'sini OKUYAMAMALI.

    Tünel `127.0.0.1`den bağlanır; uzaklık `CF-Connecting-IP` ile anlaşılır (bkz.
    `test_KRITIK_tunel_istegi_loopback_SAYILMAZ`). Bu test o ayrımın PII OKUMA yollarında da
    geçerli olduğunu kilitler.

    ⚠️ `PEMF_REQUIRE_AUTH=1` ÜRETİM YAPILANDIRMASIDIR — launcher backend'i her zaman böyle
    başlatır (`launcher/core/src/install.rs::backend_env_with`, ENV_REQUIRE_AUTH="1"). Ölçüldü:
    bu değişken YOKKEN (geliştirme varsayılanı) uzak istemci de 200 alır, yani hasta verisi
    tünel üzerinden token'sız okunabilir. Backend'i ELLE, auth'suz ve tünel açık çalıştırmak
    bu korumayı devre dışı bırakır — bu bir dağıtım notudur, koddaki kusur değil.
    """
    # ⚠️ `require_auth()` degeri MODUL DUZEYINDE onbellege alinir (`auth._require`), ilk
    # cagrida okunur. Yalniz `setenv` etkisizdir — onbellek sifirlanmali ki GERCEK kod
    # yolu (env okuma) calissin.
    from pemf_backend.security import auth as _auth

    monkeypatch.setenv("PEMF_REQUIRE_AUTH", "1")
    monkeypatch.setattr(_auth, "_require", None)
    r = _loopback(app).get(yol, headers={"CF-Connecting-IP": "8.8.8.8"})
    assert r.status_code in (401, 403), (
        f"{yol}: UZAK istemci token'siz PII okuyabildi (HTTP {r.status_code}) — "
        "tunel acikken internetten hasta verisi cekilebilir"
    )


def test_LAN_okumasi_KORUNUR_karsit_kanit(app, monkeypatch):
    """⚠️ LE1 (istem 68 · sahip Y329 — A-01 / A-02 / Y206 DEĞİŞTİ): auth AÇIKKEN klinik ağındaki EŞLEŞTİRİLMEMİŞ cihaz PII okuyamaz
    (401 + `kod: eslestirilmemis`); EŞLEŞTİRİLMİŞ cihaz (kod takasıyla aldığı cihaza özel anahtar) okur — mobil uygulama ve web
    arayüzü bir kez eşleştirilince kırılmaz. Eski karşı-kanıt ("LAN anahtarsız okur") kararın kendisiyle birlikte ters döndü."""
    from pemf_backend.security import pairing as eslesme

    anahtar, _ = eslesme.eslestir("test-telefon")
    # ⚠️ `require_auth()` degeri MODUL DUZEYINDE onbellege alinir (`auth._require`), ilk
    # cagrida okunur. Yalniz `setenv` etkisizdir — onbellek sifirlanmali ki GERCEK kod
    # yolu (env okuma) calissin.
    from pemf_backend.security import auth as _auth

    monkeypatch.setenv("PEMF_REQUIRE_AUTH", "1")
    monkeypatch.setattr(_auth, "_require", None)
    for yol in PII_TASIYAN_OKUMA_UCLARI:
        r = _lan(app).get(yol)
        assert r.status_code == 401 and r.json().get("kod") == "eslestirilmemis", (
            f"{yol}: eşleştirilmemiş LAN PII okudu"
        )
        r = _lan(app).get(yol, headers={"X-API-Key": anahtar})
        assert r.status_code not in (401, 403), f"{yol}: EŞLEŞTİRİLMİŞ LAN okuyamadı — mobil app kirilir"


def test_LOOPBACK_okumasi_KORUNUR_karsit_kanit(app, monkeypatch):
    """Karşı-kanıt: cihazın KENDİSİ (web arayüzü backend'den servis edilir) okuyabilmeli."""
    # ⚠️ `require_auth()` degeri MODUL DUZEYINDE onbellege alinir (`auth._require`), ilk
    # cagrida okunur. Yalniz `setenv` etkisizdir — onbellek sifirlanmali ki GERCEK kod
    # yolu (env okuma) calissin.
    from pemf_backend.security import auth as _auth

    monkeypatch.setenv("PEMF_REQUIRE_AUTH", "1")
    monkeypatch.setattr(_auth, "_require", None)
    for yol in PII_TASIYAN_OKUMA_UCLARI:
        r = _loopback(app).get(yol)
        assert r.status_code not in (401, 403), f"{yol}: cihazin kendi arayuzu kapatilmis"

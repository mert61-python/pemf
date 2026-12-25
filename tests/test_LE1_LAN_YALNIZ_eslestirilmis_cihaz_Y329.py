# -*- coding: utf-8 -*-
"""LE1 c1 · c2 · c4 · b iptal (istem 68 · sahip Y329) — klinik ağında yetkili erişim YALNIZ eşleştirilmiş cihaza.

ÖLÇÜLEN (`7aec3d0f`, üretim profili — PEMF_REQUIRE_AUTH=1, tünel açık; gerçek uygulama): LAN'daki eşleştirilmemiş, anahtarsız cihaz
  * `GET /api/auth/token` ile cihazın genel anahtarını ALIYORDU (200);
  * `GET /api/health` / `/api/system/info` eşleştirme kodunu veriyordu (→ `/api/auth/exchange` → anahtar);
  * AI geçmişi listesi, PDF, seans geçmişi, CSV, hasta listesi, `/metrics`, WS canlı veri anahtarsız açıktı (A-02 / Y126 / Y206);
  * `/api/auth/exchange` her eşleştirmede AYNI genel anahtarı veriyordu → tek telefonun eşleştirmesini kaldırmak imkânsızdı.
Ayrıca tünelden anahtarsız `/api/session/stop` 401 alıyordu (A-25 uygulanmamış) ve E-stop zincirinin 3. adımı
(`/api/hardware/command` stop_all_coils) anahtar istiyordu.

KURAL (Y329): loopback (cihaz ekranı) DEĞİŞMEZ · tünel kuralı DEĞİŞMEZ (anahtar ister) · LAN artık toptan muaf DEĞİL — eşleştirme
anahtarı ister; eşleştirilmemiş cihaza açık kalanlar: ACİL DURDUR / STOP (anahtarsız, Ö.4-Y8 · A-25), sağlık, keşif, eşleştirme,
genel muafiyet listesi ve arayüzün kendi statik dosyaları. 401 / 403 iletisi EYLEM söyler (TR + EN) ve `kod: eslestirilmemis` taşır.
Eşleştirme cihaza ÖZEL anahtar verir; cihaz ekranından kaldırılan anahtar ANINDA 401. Genel anahtar sürüm geçişinde BİR KEZ yenilenir.

GERÇEK: uygulama (TestClient — istemci adresi soket düzeyinde), `servers.eslesme` (geçici veri kökü), GERÇEK `HardwareController`
(kayıtçı kuyruk — `kayitci_donanim.gercek_hc`). Sahte yalnız EN ALTTA: eşleştirme kodu değeri (sır deposu).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

KOD = "K7M2Q9XA"
TUNEL = {"cf-connecting-ip": "203.0.113.4", "cf-ray": "9b-IST"}
LAN = ("192.168.137.20", 52001)
LAN2 = ("192.168.137.21", 52002)
YEREL = ("127.0.0.1", 52003)
TUNEL_SOKET = ("127.0.0.1", 52004)
HASTA_VERISI = [
    "/api/ai/log?limit=5",
    "/api/ai/log/999999/pdf",
    "/api/history/",
    "/api/history/export_csv",
    "/api/patients",
    "/metrics",
]
TR_ILETI = "Bu cihaz eşleştirilmemiş"


@pytest.fixture
def o(monkeypatch, tmp_path):
    import servers.auth as auth
    from servers import api_server, eslesme
    from utils import path_utils
    from utils import secrets_manager as sm

    monkeypatch.setenv("PEMF_ENABLE_TUNNEL", "1")
    monkeypatch.delenv("PEMF_API_TOKEN", raising=False)
    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(eslesme, "_dosya_yolu", tmp_path / eslesme.KAYIT_ADI)
    eslesme._sifirla_test_icin()
    _gercek = sm.get_secret
    monkeypatch.setattr(sm, "get_secret", lambda k, *a, **kw: KOD if k == "pairing_code" else _gercek(k, *a, **kw))
    monkeypatch.setattr(path_utils, "get_pairing_code", lambda: KOD)

    def c(adres, **kw):
        return TestClient(api_server.app, client=adres, **kw)

    try:
        yield type("O", (), {"c": staticmethod(c), "auth": auth, "es": eslesme, "api": api_server, "tmp": tmp_path})
    finally:
        eslesme._sifirla_test_icin()


def _eslestir(o, adres=LAN, ad="Telefon A", bas=None):
    r = o.c(adres).post("/api/auth/exchange", json={"code": KOD, "ad": ad}, headers=bas or {})
    assert r.status_code == 200, r.text[:200]
    return r.json()


def _eslesmemis_mi(r):
    assert r.status_code in (401, 403), (r.status_code, r.text[:200])
    g = r.json()
    assert g.get("kod") == "eslestirilmemis", g
    assert TR_ILETI in g.get("detail", ""), g


# ── c1: anahtar LAN'dan eşleştirmesiz VERİLMEZ ──────────────────────────────────────────────────────────────────────────────────


def test_KRITIK_c1_eslesmemis_LAN_anahtar_ALAMAZ_403_eylem_iletisi(o):
    r = o.c(LAN).get("/api/auth/token")
    assert r.status_code == 403 and "token" not in r.json(), r.text[:200]
    _eslesmemis_mi(r)


def test_KRITIK_c4_ileti_INGILIZCE_de_EYLEM_soyler(o):
    r = o.c(LAN).get("/api/patients", headers={"X-PEMF-Dil": "en"})
    assert r.status_code == 401 and r.json().get("kod") == "eslestirilmemis"
    d = r.json()["detail"]
    assert "not paired" in d and "pairing code" in d, d


def test_KRITIK_c1_eslestirilmis_LAN_cihazina_da_genel_anahtar_VERILMEZ_anahtar_ucu(o):
    a = _eslestir(o)["token"]
    r = o.c(LAN).get("/api/auth/token", headers={"X-API-Key": a})
    assert r.status_code == 403 and "token" not in r.json(), r.text[:200]
    _eslesmemis_mi(r)


def test_KARSIT_c1_cihaz_ekrani_anahtar_ALIR(o):
    r = o.c(YEREL).get("/api/auth/token")
    assert r.status_code == 200 and r.json().get("token"), r.text[:120]


def test_KRITIK_c1_kod_LANa_SIZMAZ_yalniz_cihaz_ekrani_gorur(o):
    for yol in ("/api/health", "/api/system/info"):
        lan = o.c(LAN).get(yol)
        assert lan.status_code in (200, 401), (yol, lan.status_code)
        if lan.status_code == 200:
            assert not lan.json().get("pairingCode"), (yol, "eşleştirme kodu LAN'a sızdı")
        assert KOD not in lan.text, yol
        assert o.c(YEREL).get(yol).json().get("pairingCode") == KOD, yol


# ── c2: hasta verisi LAN'dan anahtarsız OKUNAMAZ ─────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("yol", HASTA_VERISI)
def test_KRITIK_c2_hasta_verisi_eslesmemis_LANdan_401(o, yol):
    _eslesmemis_mi(o.c(LAN).get(yol))


def test_KRITIK_c2_eski_genel_anahtar_yenilenince_LANdan_GECMEZ(o):
    """Sahada LAN'a dağıtılmış genel anahtar (güncelleme öncesi her telefonda) yenilemeden sonra kanıt değildir."""
    eski = o.auth.get_api_token()
    assert o.c(LAN).get("/api/patients", headers={"X-API-Key": eski}).status_code == 200  # geçiş öncesi (bugünkü kopya)
    assert o.es.genel_anahtari_bir_kez_yenile() == "yenilendi"
    _eslesmemis_mi(o.c(LAN).get("/api/patients", headers={"X-API-Key": eski}))
    assert o.c(TUNEL_SOKET).get("/api/patients", headers=dict(TUNEL, **{"X-API-Key": eski})).status_code == 401
    assert o.es.genel_anahtari_bir_kez_yenile() == "atlandi:yapildi"  # BİR KEZ
    assert o.c(YEREL).get("/api/patients").status_code == 200  # cihaz ekranı etkilenmez


def test_KARSIT_c2_genel_anahtar_yenileme_ORTAM_anahtarina_dokunmaz(o, monkeypatch):
    monkeypatch.setenv("PEMF_API_TOKEN", "OPERATOR-SABIT-ANAHTAR")
    assert o.es.genel_anahtari_bir_kez_yenile() == "atlandi:ortam"


def test_KRITIK_c2_WS_eslesmemis_LANda_REDDEDILIR(o):
    from starlette.websockets import WebSocketDisconnect

    with pytest.raises(WebSocketDisconnect) as e:
        with o.c(LAN).websocket_connect("/ws") as ws:
            ws.receive_text()
    assert e.value.code == 1008


def test_KARSIT_c2_arayuz_dosyalari_eslesmemis_LANa_ACIK(o):
    """Sayfa açılabilsin (rehber gösterilebilsin): `/api/` dışı statik yollar 401 ALMAZ."""
    for yol in ("/", "/index.html", "/_expo/static/js/web/entry.js", "/favicon.ico"):
        assert o.c(LAN).get(yol).status_code != 401, yol


# ── eşleştirme: cihaza özel anahtar · her şeye erişir · kalıcı ───────────────────────────────────────────────────────────────────


def test_KRITIK_eslestirilmis_istemci_HER_SEYE_erisir_LAN_ve_tunel(o):
    a = _eslestir(o)["token"]
    assert a != o.auth.get_api_token(), "eşleştirme genel anahtarı DAĞITMAMALI"
    for yol in HASTA_VERISI:
        assert o.c(LAN).get(yol, headers={"X-API-Key": a}).status_code not in (401, 403), yol
        assert o.c(TUNEL_SOKET).get(yol, headers=dict(TUNEL, **{"X-API-Key": a})).status_code not in (401, 403), yol
    with o.c(LAN).websocket_connect(f"/ws?token={a}") as ws:
        assert "snapshot" in ws.receive_text()


def test_KRITIK_iki_telefon_AYRI_anahtar_alir(o):
    a = _eslestir(o, LAN, "A")["token"]
    b = _eslestir(o, LAN2, "B")["token"]
    assert a != b


def test_KRITIK_eslesme_KALICI_backend_yeniden_baslasa_da_yeniden_eslestirme_ISTEMEZ(o):
    a = _eslestir(o)["token"]
    o.es._sifirla_test_icin()  # süreç yeniden başladı: bellek boş, disk aynı
    assert o.c(LAN).get("/api/patients", headers={"X-API-Key": a}).status_code == 200
    assert a not in (o.tmp / o.es.KAYIT_ADI).read_text(encoding="utf-8"), "anahtarın KENDİSİ diske yazıldı"


def test_KRITIK_yanlis_kod_ANAHTAR_vermez(o):
    r = o.c(LAN).post("/api/auth/exchange", json={"code": "YANLIS99"})
    assert r.status_code == 403 and "token" not in r.text


# ── b: iptal (cihaz ekranında "eşleşmiş cihazlar" + kaldır) ─────────────────────────────────────────────────────────────────────


def test_KRITIK_iptal_edilen_eslestirmenin_anahtari_ANINDA_401(o):
    a = _eslestir(o, ad="Telefon A")
    b = _eslestir(o, LAN2, "Telefon B")["token"]
    liste = o.c(YEREL).get("/api/auth/eslesmis-cihazlar")
    assert liste.status_code == 200
    adlar = {c["ad"]: c["kimlik"] for c in liste.json()["cihazlar"]}
    assert set(adlar) == {"Telefon A", "Telefon B"}
    assert "ozet" not in liste.text and a["token"] not in liste.text
    basit = o.c(YEREL).post(
        f"/api/auth/eslesmis-cihazlar/{adlar['Telefon A']}/kaldir",
        content=b"{}",
        headers={"Content-Type": "text/plain", "Origin": "http://localhost:3000"},
    )
    assert basit.status_code == 415, "yerel kökenli basit POST eşleştirme kaldırdı (CSRF)"
    # GI3 · GI2-A.1: loopback DIŞI kökenli sayfa (cihazın tarayıcısında açılmış) kimlik katmanında durur.
    capraz = o.c(YEREL).post(
        f"/api/auth/eslesmis-cihazlar/{adlar['Telefon A']}/kaldir",
        content=b"{}",
        headers={"Content-Type": "text/plain", "Origin": "http://kotu.example"},
    )
    assert capraz.status_code == 401, "çapraz köken basit POST eşleştirme kaldırdı (CSRF)"
    assert o.c(LAN).get("/api/patients", headers={"X-API-Key": a["token"]}).status_code == 200
    r = o.c(YEREL).post(f"/api/auth/eslesmis-cihazlar/{adlar['Telefon A']}/kaldir", json={})
    assert r.status_code == 200, r.text[:200]
    assert o.c(YEREL).post(f"/api/auth/eslesmis-cihazlar/{adlar['Telefon A']}/kaldir", json={}).status_code == 404
    _eslesmemis_mi(o.c(LAN).get("/api/patients", headers={"X-API-Key": a["token"]}))
    assert o.c(TUNEL_SOKET).get("/api/patients", headers=dict(TUNEL, **{"X-API-Key": a["token"]})).status_code == 401
    assert o.c(LAN2).get("/api/patients", headers={"X-API-Key": b}).status_code == 200  # diğer telefon etkilenmez


def test_KRITIK_eslesme_listesi_ve_kaldirma_YALNIZ_cihaz_ekranindan(o):
    a = _eslestir(o)["token"]
    kimlik = o.c(YEREL).get("/api/auth/eslesmis-cihazlar").json()["cihazlar"][0]["kimlik"]
    for c, bas in ((o.c(LAN), {"X-API-Key": a}), (o.c(TUNEL_SOKET), dict(TUNEL, **{"X-API-Key": a}))):
        assert c.get("/api/auth/eslesmis-cihazlar", headers=bas).status_code == 403
        assert c.post(f"/api/auth/eslesmis-cihazlar/{kimlik}/kaldir", headers=bas).status_code == 403
    assert o.c(LAN).get("/api/patients", headers={"X-API-Key": a}).status_code == 200  # kaldırılmadı


def test_KARSIT_kayit_OKUNAMAZSA_anahtar_gecmez_ve_kayit_EZILMEZ(o):
    a = _eslestir(o)["token"]
    p = o.tmp / o.es.KAYIT_ADI
    saglam = p.read_bytes()
    p.write_text("{bozuk", encoding="utf-8")
    o.es._sifirla_test_icin()
    _eslesmemis_mi(o.c(LAN).get("/api/patients", headers={"X-API-Key": a}))
    r = o.c(LAN2).post("/api/auth/exchange", json={"code": KOD})
    assert r.status_code == 500 and "token" not in r.json()
    assert p.read_text(encoding="utf-8") == "{bozuk", "okunamayan kayıt EZİLDİ (diğer telefonlar silinirdi)"
    p.write_bytes(saglam)


def test_KARSIT_kayit_dolunca_YENI_eslestirme_reddedilir(o, monkeypatch):
    monkeypatch.setattr(o.es, "AZAMI_CIHAZ", 2)
    _eslestir(o)
    _eslestir(o, LAN2)
    r = o.c(LAN).post("/api/auth/exchange", json={"code": KOD})
    assert r.status_code == 409 and "token" not in r.text, r.text[:200]


# ── ⚠️ ACİL DURDUR + STOP: eşleştirilmemiş LAN'dan ANAHTARSIZ 200 ve bobin DURUR (Ö.4-Y8 · A-25) ──────────────────────────────────


@pytest.fixture
def donanim(o, monkeypatch):
    from kayitci_donanim import gercek_hc

    with gercek_hc() as hc:
        monkeypatch.setattr(o.api.state, "hardware", hc)
        monkeypatch.setattr(o.api.state, "core", hc._core if hasattr(hc, "_core") else object())
        yield hc


@pytest.mark.parametrize(
    "yol,govde",
    [
        ("/api/hardware/emergency_stop", {}),
        ("/api/session/stop", {}),
        ("/api/hardware/command", {"command": "stop_all_coils", "params": {}}),
        ("/api/v1/hardware/emergency_stop", {}),
    ],
)
@pytest.mark.parametrize("adres,bas", [(LAN, {}), (TUNEL_SOKET, TUNEL)], ids=["lan", "tunel"])
def test_KRITIK_ACIL_DURDUR_ve_STOP_eslesmemis_ANAHTARSIZ_200_ve_bobin_DURUR(o, donanim, yol, govde, adres, bas):
    once = donanim.stop_all_cagri
    r = o.c(adres).post(yol, json=govde, headers=bas)
    assert r.status_code == 200, (yol, r.status_code, r.text[:200])
    assert donanim.stop_all_cagri > once, f"{yol}: 200 döndü ama STM'e STOP gitmedi"


def test_KARSIT_STOP_disi_donanim_komutu_eslesmemis_LANdan_401(o, donanim):
    for govde in (
        {"command": "start_coil", "params": {"coil": 1, "freq": 50.0}},
        {"command": "set_duty", "params": {}},
        {"command": "STOP_ALL_COILS_degil"},
        "bozuk-govde",
    ):
        r = o.c(LAN).post("/api/hardware/command", json=govde)
        assert r.status_code == 401, (govde, r.status_code)
    assert o.c(LAN).post("/api/session/start", json={}).status_code == 401


@pytest.mark.parametrize("adres,bas", [(LAN, {}), (TUNEL_SOKET, TUNEL)], ids=["lan", "tunel"])
@pytest.mark.parametrize(
    "yontem,yol",
    [
        ("GET", "/api/dashboard-snapshot"),
        ("POST", "/api/session/start"),
        ("POST", "/api/coil/batch"),
        ("POST", "/api/coil/1/control"),
    ],
)
def test_KRITIK_INC_A76_canli_veri_ve_baslatma_eslesmemis_401(o, donanim, yontem, yol, adres, bas):
    """Arayüz "sunucu bu telefonu reddetti" kararını YALNIZ bu dört uçtan öğrenir (`tanitimGecidi.ts` KIMLIK_ISTEYEN, INC-A-73): biri
    anahtarsız açılırsa eşleşmemiş telefonda öğreticinin örnek Durdur'u cihazda süren gerçek seansı bitirir."""
    r = o.c(adres).request(
        yontem, yol, headers=bas, json={"coil_ids": [1], "start": True} if yontem == "POST" else None
    )
    assert r.status_code == 401, (yol, r.status_code, r.text[:200])


# ── tünel kuralı AYNI ───────────────────────────────────────────────────────────────────────────────────────────────────────────


def test_KARSIT_tunel_kurali_AYNI_anahtarsiz_401_anahtar_ucu_403(o):
    for yol in HASTA_VERISI:
        assert o.c(TUNEL_SOKET).get(yol, headers=TUNEL).status_code == 401, yol
    assert o.c(TUNEL_SOKET).get("/api/auth/token", headers=TUNEL).status_code in (401, 403)
    a = _eslestir(o, TUNEL_SOKET, bas=TUNEL)["token"]  # uzak kod eşleştirmesi (A-60) tünelden de çalışır
    assert o.c(TUNEL_SOKET).get("/api/auth/token", headers=dict(TUNEL, **{"X-API-Key": a})).status_code == 403

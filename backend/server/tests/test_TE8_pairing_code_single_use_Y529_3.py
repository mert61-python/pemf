# -*- coding: utf-8 -*-
"""TE-8 · Y529-3 (tezgâh 15-12, güvenlik) — eşleştirme kodu TEK KULLANIMLIK + her yeni eşleşmede cihaz ekranında bildirim + günlük.

ÖLÇÜLEN (2.4.1, tezgâh 15-12 NOTLAR 349–350 · `G\\telefon\\e6_chrome_eslesti.png`): 20:19'da telefon uygulamasında kullanılan AYNI
kod 20:27:53'te telefonun Chrome'unu da eşleştirdi (8 dk sonra). Kod KALICI tasarlanmıştı (`supabase_devices.sql` "kalıcı eşleştirme
kodu"; `/api/auth/exchange` her doğru kodla yeni anahtar veriyordu) → kodu bir kez görmüş biri (ekran fotoğrafı, yanındaki kişi) sahibin
haberi olmadan yeni cihaz ekleyebiliyordu.

YOL KANITI (önce): cihaz ekranındaki kod (`/api/health` · `/api/system/info` `pairingCode`, YALNIZ cihazın kendi ekranına) =
`pairing_code.txt` = sır deposu `pairing_code` (`/api/auth/exchange` bununla karşılaştırır) = bulut kaydı (`upsert_device`
`p_pairing_code`, kalp atışı). LAN (mDNS → takas) ve uzak (bulut `resolve_device(p_code)` → tünel → AYNI takas ucu) yollarının İKİSİ
de kodu `/api/auth/exchange`te harcar → kural TEK yerde.

KURAL (Y529-3): doğru kod takasta TÜKETİLİR (karşılaştırma + yenileme AYNI kilitte — eşzamanlı iki takastan yalnız biri geçer),
yenisi üretilir (ekran + sır + bulut — bulut kaydı HEMEN yeniden yayınlanır), her yeni eşleşmede cihaz ekranında UYARI bildirimi
(iki dilde) + günlük satırı ("Eşleştirildi: <kimlik> <ad>" — kod / anahtar YAZILMAZ). Kod yenilenemezse eşleştirme YAPILMAZ (503,
fail-closed). LE1 / Y329 (yanlış kod 403, IP başına 8 hata kilidi, eşleşmiş telefonların anahtarı) DEĞİŞMEZ. Bulut şeması DEĞİŞMEZ.
GERÇEK: uçlar (TestClient), `pemf_backend.security.pairing`, sır deposu + `pairing_code.txt` (conftest veri kökü), `sync_worker` kayıt yolu
(sahte EN ALT: Supabase istemcisi, tünel adresi).
"""

from __future__ import annotations

import logging
import threading
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from pemf_testkit.time_limit import DUZENEK_SN

LAN = ("192.168.137.60", 52601)
LAN2 = ("192.168.137.61", 52602)
YEREL = ("127.0.0.1", 52603)
TUNEL_SOKET = ("127.0.0.1", 52604)
TUNEL = {"cf-connecting-ip": "203.0.113.9", "cf-ray": "9c-IST"}
TAKAS = "/api/auth/exchange"


@pytest.fixture
def o(monkeypatch):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server, auth_router
    from pemf_backend.security import pairing as eslesme

    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(auth_router, "_exchange_throttle", {})  # IP başına hata kovası testler arası sızmasın
    bildirim: list = []
    monkeypatch.setattr(api_server, "_push_notification", lambda m, t="info": bildirim.append((m, t)))
    eslesme.kodu_yenile()  # her test TAZE kodla (önceki testlerin kodu sızmasın)

    def c(adres):
        return TestClient(api_server.app, client=adres)

    return SimpleNamespace(c=c, es=eslesme, api=api_server, bildirim=bildirim)


def _ekran_kodu(o) -> str:
    return o.c(YEREL).get("/api/health").json()["pairingCode"]


def test_KRITIK_TE8_ekrandaki_kod_TEK_KULLANIMLIK_LAN_ikinci_takas_403_yeni_kod_ekranda(o):
    from pemf_backend.common import path_utils
    from pemf_backend.security import secrets_manager as sm

    kod = _ekran_kodu(o)
    assert kod == path_utils.get_pairing_code() == sm.get_secret("pairing_code"), (
        "ekran / dosya / takas kodu aynı kaynak değil"
    )
    r = o.c(LAN).post(TAKAS, json={"code": kod, "ad": "samsung SM-S918B"})
    assert r.status_code == 200, r.text[:200]
    anahtar = r.json()["token"]
    yeni = _ekran_kodu(o)
    assert yeni and yeni != kod, "başarılı eşleşmeden sonra cihaz ekranındaki kod DEĞİŞMEDİ"
    assert sm.get_secret("pairing_code") == yeni == path_utils.get_pairing_code()
    ikinci = o.c(LAN2).post(TAKAS, json={"code": kod, "ad": "Tarayıcı"})
    assert ikinci.status_code == 403, f"TE-8: AYNI kod ikinci istemciyi eşleştirdi ({ikinci.status_code})"
    assert o.c(LAN).get("/api/patients", headers={"X-API-Key": anahtar}).status_code == 200, (
        "eşleşmiş telefon kilitlendi"
    )
    assert o.c(LAN2).post(TAKAS, json={"code": yeni}).status_code == 200, "yeni kod eşleştirmedi"


def test_KRITIK_TE8_UZAK_tunel_yolu_AYNI_kural_kod_harcanir_LANda_da_gecmez(o):
    kod = _ekran_kodu(o)
    r = o.c(TUNEL_SOKET).post(TAKAS, json={"code": kod}, headers=TUNEL)
    assert r.status_code == 200, r.text[:200]
    assert o.c(LAN).post(TAKAS, json={"code": kod}).status_code == 403, "tünelden harcanan kod LAN'da yeniden geçti"
    assert o.c(TUNEL_SOKET).post(TAKAS, json={"code": kod}, headers=TUNEL).status_code == 403
    assert _ekran_kodu(o) != kod


def test_KRITIK_TE8_ESZAMANLI_iki_takastan_YALNIZ_biri_gecer(o, monkeypatch):
    """Karşılaştırma + yenileme AYNI kilitte. MUTASYON: kilit kaldırılırsa (ya da karşılaştırma kilit dışına alınırsa) ilk takas
    yenilemedeyken ikinci takas eski kodu doğrular → iki cihaz eşleşir → KIRMIZI."""
    kod = _ekran_kodu(o)
    gercek = o.es.kodu_yenile
    yenilemede = threading.Event()
    birak = threading.Event()

    def _yavas():
        yenilemede.set()
        assert birak.wait(10)
        return gercek()

    monkeypatch.setattr(o.es, "kodu_yenile", _yavas)
    sonuc: dict = {}

    def _takas(ad, adres):
        sonuc[ad] = o.c(adres).post(TAKAS, json={"code": kod}).status_code

    a = threading.Thread(target=_takas, args=("a", LAN))
    a.start()
    assert yenilemede.wait(10), "aparat: ilk takas yenilemeye girmedi"
    b = threading.Thread(target=_takas, args=("b", LAN2))
    b.start()
    b.join(1.5)  # b kilitte beklemeli (karşılaştırma yapamadan)
    birak.set()
    a.join(10)
    b.join(10)
    assert sorted(sonuc.values()) == [200, 403], f"eşzamanlı iki takas: {sonuc}"


def test_KRITIK_TE8_her_yeni_eslesmede_cihaz_ekraninda_UYARI_bildirimi_iki_dilde(o):
    from pemf_backend.device import live_state

    yakalanan: list = []

    def _yakala(m, t="info"):
        yakalanan.append((m, t, dict(live_state._BILDIRIM_MESAJLARI.get() or {})))

    o.api._push_notification = _yakala  # fikstür monkeypatch'i geri alır
    kod = _ekran_kodu(o)
    assert o.c(LAN).post(TAKAS, json={"code": kod, "ad": "samsung SM-S918B"}).status_code == 200
    assert len(yakalanan) == 1, yakalanan
    mesaj, tur, diller = yakalanan[0]
    assert tur == "warning"
    assert "Yeni cihaz eşleştirildi: samsung SM-S918B" in mesaj and "Eşleşmiş cihazlar" in mesaj, mesaj
    assert "New device paired: samsung SM-S918B" in diller["en"] and "Paired devices" in diller["en"], diller
    assert kod not in mesaj and _ekran_kodu(o) not in mesaj, "bildirimde eşleştirme kodu var"
    # yanlış kod → bildirim YOK
    assert o.c(LAN2).post(TAKAS, json={"code": kod}).status_code == 403
    assert len(yakalanan) == 1


def test_KRITIK_TE8_gunluk_satiri_kimlik_ad_kod_ve_anahtar_YAZILMAZ(o, caplog):
    kod = _ekran_kodu(o)
    caplog.set_level(logging.INFO)
    r = o.c(LAN).post(TAKAS, json={"code": kod, "ad": "samsung SM-S918B"})
    assert r.status_code == 200
    kayit = r.json()["cihaz"]
    satirlar = [x.getMessage() for x in caplog.records]
    assert f"Eşleştirildi: {kayit['kimlik'][:8]} samsung SM-S918B" in satirlar, satirlar
    assert any(s.startswith("Eşleştirme kodu tüketildi") for s in satirlar), satirlar
    tum = "\n".join(satirlar)
    for gizli in (kod, _ekran_kodu(o), r.json()["token"]):
        assert gizli not in tum, "günlükte eşleştirme kodu / anahtar var"


def test_KRITIK_TE8_kod_yenilenemezse_ESLESTIRME_YAPILMAZ_503_eylem(o, monkeypatch):
    """Fail-closed: kod tüketilemiyorsa anahtar verilmez (yoksa kod yeniden kullanılabilir kalırdı). MUTASYON: hata yutulup eşleşme
    sürdürülürse → 200 → KIRMIZI."""
    kod = _ekran_kodu(o)
    once = len(o.es.listele())

    def _patla():
        raise OSError("sır deposu kilitli")

    monkeypatch.setattr(o.es, "kodu_yenile", _patla)
    r = o.c(LAN).post(TAKAS, json={"code": kod})
    assert r.status_code == 503 and "token" not in r.json(), r.text[:200]
    assert "yeniden başlatıp" in r.json()["detail"], r.json()
    assert len(o.es.listele()) == once, "kod tüketilemediği hâlde eşleşme kaydı eklendi"


def test_KARSIT_TE8_yanlis_kod_403_ve_8_hata_kilidi_AYNEN_kod_DEGISMEZ(o):
    kod = _ekran_kodu(o)
    for _ in range(7):
        assert o.c(LAN).post(TAKAS, json={"code": "YANLIS99"}).status_code == 403
    assert o.c(LAN).post(TAKAS, json={"code": "YANLIS99"}).status_code == 403
    assert o.c(LAN).post(TAKAS, json={"code": kod}).status_code == 429, "8 hata kilidi değişti"
    assert _ekran_kodu(o) == kod, "yanlış kod denemeleri kodu tüketti"
    assert o.c(LAN2).post(TAKAS, json={"code": ""}).status_code == 403
    assert _ekran_kodu(o) == kod


def test_TE8_kayit_dolu_409_kod_yine_TUKETILIR(o, monkeypatch):
    """Kapasite dolu (AZAMI_CIHAZ) → 409; kod doğrulandığı an tüketilmiştir (ekranda yeni kod) — kodu gören kişi kapasite açılınca
    eski kodla eşleşemez."""
    kod = _ekran_kodu(o)
    monkeypatch.setattr(o.es, "AZAMI_CIHAZ", len(o.es.listele()))
    r = o.c(LAN).post(TAKAS, json={"code": kod})
    assert r.status_code == 409, r.text[:200]
    assert _ekran_kodu(o) != kod


def test_KRITIK_TE8_bulut_kaydi_YENI_kodu_tasir_ve_HEMEN_yeniden_yayinlanir(o, monkeypatch):
    """Uzak yol (`resolve_device(p_code)`) bulut kaydındaki kodla çözülür: tüketimden sonra kayıt yeni kodu taşır ve kalp atışı
    beklenmeden yayın tetiklenir. MUTASYON: hemen-yayın çağrısı silinirse → KIRMIZI."""
    from pemf_backend.network import auto_discovery, sync_worker, tunnel_manager
    from pemf_backend.security import secrets_manager as sm

    cagri: list = []

    class _Sorgu:
        def __init__(self, ad, params):
            self.ad, self.params = ad, params

        def execute(self):
            return SimpleNamespace(data=True if self.ad == "set_resolve_secret" else [])

    class _Istemci:
        def rpc(self, ad, params):
            cagri.append((ad, dict(params)))
            return _Sorgu(ad, params)

    w = sync_worker.CloudSyncWorker("", "", interval_sec=60)
    w.supabase_url, w.supabase_key = "https://ornek.supabase.co", "anon-anahtar"
    w.client = _Istemci()
    yayinlandi = threading.Event()
    gercek_yayin = w.publish_now

    def _yayin(*a, **k):
        gercek_yayin(*a, **k)
        yayinlandi.set()

    monkeypatch.setattr(w, "publish_now", _yayin)
    monkeypatch.setattr(sync_worker, "_sync_worker", w)
    gercek_kasa = sm.get_secret
    monkeypatch.setattr(
        sm, "get_secret", lambda ad, *a, **k: "te8-sir" if ad == "device_registry_secret" else gercek_kasa(ad, *a, **k)
    )
    monkeypatch.setattr(auto_discovery, "_get_local_ip", lambda *a, **k: "192.168.1.10")
    monkeypatch.setattr(tunnel_manager, "get_tunnel_url", lambda: "https://te8.trycloudflare.com")
    kod = _ekran_kodu(o)
    assert o.c(TUNEL_SOKET).post(TAKAS, json={"code": kod}, headers=TUNEL).status_code == 200
    assert yayinlandi.wait(DUZENEK_SN), (
        "tüketimden sonra bulut kaydı HEMEN yeniden yayınlanmadı (60 sn kalp atışı beklenir)"
    )
    yuk = [p for ad, p in cagri if ad == "upsert_device"]
    assert yuk and yuk[-1]["p_pairing_code"] == _ekran_kodu(o) != kod, yuk


def test_TE8_bulut_isci_yoksa_ya_da_patlarsa_takas_ETKILENMEZ(o, monkeypatch):
    from pemf_backend.network import sync_worker

    monkeypatch.setattr(sync_worker, "_sync_worker", None)
    assert o.c(LAN).post(TAKAS, json={"code": _ekran_kodu(o)}).status_code == 200

    def _patla():
        raise RuntimeError("sahte: bulut")

    monkeypatch.setattr(sync_worker, "get_cloud_sync", _patla)
    assert o.c(LAN2).post(TAKAS, json={"code": _ekran_kodu(o)}).status_code == 200


def test_TE8_eslesmis_cihaz_listesi_GUNCEL_kodu_tasir_yalniz_cihaz_ekranina(o):
    """Cihaz ekranı listeyi 5 sn'de bir yoklar → liste yanıtındaki güncel kodla ekrandaki kod da tazelenir (GEÇ GELEN VERİ: kod bir
    eşleşmeyle SONRADAN değişir). Liste yalnız cihazın kendi ekranına (LAN / tünel 401 / 403)."""
    kod = _ekran_kodu(o)
    assert o.c(YEREL).get("/api/auth/eslesmis-cihazlar").json().get("kod") == kod, "liste güncel kodu taşımıyor"
    assert o.c(LAN).post(TAKAS, json={"code": kod}).status_code == 200
    assert o.c(YEREL).get("/api/auth/eslesmis-cihazlar").json().get("kod") == _ekran_kodu(o) != kod
    assert o.c(LAN).get("/api/auth/eslesmis-cihazlar").status_code in (401, 403)


def test_TE8_liste_kod_okunamazsa_liste_YINE_doner_kod_alani_YOK(o, monkeypatch):
    from pemf_backend.common import path_utils

    def _patla():
        raise OSError("sahte: veri kökü")

    monkeypatch.setattr(path_utils, "get_pairing_code", _patla)
    r = o.c(YEREL).get("/api/auth/eslesmis-cihazlar")
    assert r.status_code == 200 and "cihazlar" in r.json() and "kod" not in r.json(), r.text[:200]


def test_TE8_bildirim_URETILEMEZSE_eslesme_YINE_tamam(o, monkeypatch):
    def _patla(*a, **k):
        raise RuntimeError("sahte: bildirim")

    monkeypatch.setattr(o.api, "_bildir", _patla)
    assert o.c(LAN).post(TAKAS, json={"code": _ekran_kodu(o)}).status_code == 200


def test_TE8_kod_okuma_HATASI_takasi_reddeder(o, monkeypatch):
    from pemf_backend.security import secrets_manager as sm

    kod = _ekran_kodu(o)

    def _patla(*a, **k):
        raise OSError("sahte: sır deposu")

    monkeypatch.setattr(sm, "get_secret", _patla)
    assert o.c(LAN).post(TAKAS, json={"code": kod}).status_code == 403

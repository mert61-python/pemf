# -*- coding: utf-8 -*-
"""SHP-6 · ÖNCELİKLİ · GÜVENLİK (istem 136 G1; sahip 21-12: "eşleşmeyi kaldırdım, yeşil görünüyor, hâlâ canlı yazıyor").

ÖLÇÜLEN KUSUR (`ZINCIR/R242/telefon_testi_2112/5_…png` + `6_…png`; istem 135 DY1 kumda: kaldırılanın soketi 12 sn'de 160 ileti aldı):
anahtar yalnız soket AÇILIRKEN denetleniyordu (`api_server.websocket_endpoint`); `auth_router._eslesmeyi_kaldir` açık soketlere
dokunmuyordu → kaldırılan telefon uygulama kapanana / backend yeniden başlayana dek canlı durumu (bobin, etkin seans, `patient`, AI
sonucu) almayı sürdürüyordu. İSTENEN: kaldır → o eşleşmenin soketi 1 sn içinde 1008 ile kapanır, yayın listesinden çıkar; öteki
telefonların soketi AÇIK kalır; ACİL DURDUR eşleştirmesiz çalışmaya devam eder (uç anahtarsız — `test_security_invariants_behavior`).

GERÇEK: uygulama (TestClient — istemci adresi soket düzeyinde), `pemf_backend.security.pairing` (geçici veri kökü), `pemf_backend.device.live_state`, kaldırma ucu.
Sahte EN ALT: eşleştirme kodu değeri (sır deposu).
"""

from __future__ import annotations

import asyncio
import threading

import pytest
from fastapi.testclient import TestClient

KOD = "K7M2Q9XA"
LAN = ("192.168.137.20", 52001)
LAN2 = ("192.168.137.21", 52002)
YEREL = ("127.0.0.1", 52003)


@pytest.fixture
def o(monkeypatch, tmp_path):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server
    from pemf_backend.common import path_utils
    from pemf_backend.device import live_state
    from pemf_backend.security import pairing as eslesme
    from pemf_backend.security import secrets_manager as sm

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
        yield type("O", (), {"c": staticmethod(c), "es": eslesme, "ls": live_state, "auth": auth})
    finally:
        eslesme._sifirla_test_icin()


def _eslestir(o, adres, ad):
    r = o.c(adres).post("/api/auth/exchange", json={"code": KOD, "ad": ad})
    assert r.status_code == 200, r.text[:200]
    return r.json()["token"]


def _kimlik(o, ad):
    liste = o.c(YEREL).get("/api/auth/eslesmis-cihazlar").json()["cihazlar"]
    return {c["ad"]: c["kimlik"] for c in liste}[ad]


def _sureli_al(ws, sn=2.0):
    """`ws.receive()` — süre dolarsa None (soket açık kaldı; test asılmaz)."""
    sonuc = {}

    def _al():
        try:
            sonuc["m"] = ws.receive()
        except Exception as e:  # noqa: BLE001 — kapanış istisnası da bir sonuçtur
            sonuc["m"] = {"istisna": repr(e)}

    t = threading.Thread(target=_al, daemon=True)
    t.start()
    t.join(sn)
    return sonuc.get("m")


def _snapshot_al(ws):
    m = ws.receive_json()
    assert m["type"] == "snapshot", m  # aparat: soket gerçekten kabul edildi ve canlı durum aldı


def test_KRITIK_kaldirilan_telefonun_ACIK_soketi_1_sn_icinde_1008_ile_kapanir_ote_ki_ACIK_kalir(o):
    a = _eslestir(o, LAN, "Telefon A")
    b = _eslestir(o, LAN2, "Telefon B")
    with o.c(LAN).websocket_connect(f"/ws?token={a}") as wa, o.c(LAN2).websocket_connect(f"/ws?token={b}") as wb:
        _snapshot_al(wa)
        _snapshot_al(wb)
        r = o.c(YEREL).post(f"/api/auth/eslesmis-cihazlar/{_kimlik(o, 'Telefon A')}/kaldir", json={})
        assert r.status_code == 200, r.text[:200]
        m = _sureli_al(wa, 1.0)
        assert m is not None, "kaldırılan telefonun soketi 1 sn içinde KAPANMADI (canlı yayın sürüyor)"
        assert m.get("type") == "websocket.close" and m.get("code") == 1008, m
        # Öteki telefon etkilenmez: soket açık, ping → pong.
        wb.send_json({"type": "ping"})
        assert wb.receive_json() == {"type": "pong"}
        with o.ls._ws_lock:
            kalan = {k for (_ws, k, _d) in o.ls._ws_kimlikleri.values()}
        assert kalan == {_kimlik(o, "Telefon B")}, kalan


def test_KRITIK_kaldirilan_soket_YAYIN_LISTESINDEN_hemen_cikar_sonraki_yayin_GITMEZ(o):
    a = _eslestir(o, LAN, "Telefon A")
    b = _eslestir(o, LAN2, "Telefon B")
    with o.c(LAN).websocket_connect(f"/ws?token={a}") as wa, o.c(LAN2).websocket_connect(f"/ws?token={b}") as wb:
        _snapshot_al(wa)
        _snapshot_al(wb)
        with o.ls._ws_lock:
            once = len(o.ls._ws_clients)
        sayi = o.ls.ws_eslesme_kapat(_kimlik(o, "Telefon A"))
        with o.ls._ws_lock:
            sonra = len(o.ls._ws_clients)
        # Kapatma çağrısı DÖNDÜĞÜNDE (soketin kapanışını beklemeden) liste küçülmüş: bir sonraki `_ws_broadcast_sync` ona gitmez.
        assert (sayi, once - sonra) == (1, 1), (sayi, once, sonra)
        m = _sureli_al(wa, 1.0)
        assert m is not None and m.get("code") == 1008, m
        assert o.ls.ws_eslesme_kapat(_kimlik(o, "Telefon B")) == 1  # aparat: B de kayıtlıydı (kimlik başına ayrı)


def test_KRITIK_anahtar_denetimi_ile_kayit_ARASINDA_kaldirilirsa_soket_yine_KAPANIR(o, monkeypatch):
    a = _eslestir(o, LAN, "Telefon A")
    cagri = []
    gercek = o.auth.check_token

    def _kaldirildi_arada(tok):
        cagri.append(tok)
        return gercek(tok) if len(cagri) == 1 else False  # ikinci denetim: eşleşme bu arada kaldırıldı

    monkeypatch.setattr(o.auth, "check_token", _kaldirildi_arada)
    with o.c(LAN).websocket_connect(f"/ws?token={a}") as wa:
        m = _sureli_al(wa, 1.0)
        assert m is not None and m.get("type") == "websocket.close" and m.get("code") == 1008, m
    assert len(cagri) == 2
    with o.ls._ws_lock:
        assert not o.ls._ws_kimlikleri


def test_KARSIT_genel_anahtar_ve_cihazin_kendisi_KAYITSIZ_eslesme_kaldirma_onlari_kapatmaz(o):
    from pemf_backend.security.auth import get_api_token

    a = _eslestir(o, LAN, "Telefon A")
    genel = get_api_token()
    with o.c(LAN2).websocket_connect(f"/ws?token={genel}") as wg, o.c(YEREL).websocket_connect("/ws") as wy:
        _snapshot_al(wg)
        _snapshot_al(wy)
        with o.ls._ws_lock:
            assert not o.ls._ws_kimlikleri
        assert (
            o.c(YEREL).post(f"/api/auth/eslesmis-cihazlar/{_kimlik(o, 'Telefon A')}/kaldir", json={}).status_code == 200
        )
        for w in (wg, wy):
            w.send_json({"type": "ping"})
            assert w.receive_json() == {"type": "pong"}
    assert a


def test_KARSIT_eslesme_kimligi_OKUNAMAZSA_genel_anahtarla_baglanti_SURER_kayitsiz(o, monkeypatch):
    from pemf_backend.security.auth import get_api_token

    def _patla(_tok):
        raise OSError("kayıt okunamıyor")

    monkeypatch.setattr(o.es, "anahtar_kimligi", _patla)
    with o.c(LAN).websocket_connect(f"/ws?token={get_api_token()}") as w:
        _snapshot_al(w)
        with o.ls._ws_lock:
            assert not o.ls._ws_kimlikleri


def test_KARSIT_soket_kapatma_HATASI_kaldirmayi_geri_almaz(o, monkeypatch):
    a = _eslestir(o, LAN, "Telefon A")
    kimlik = _kimlik(o, "Telefon A")

    def _patla(_k):
        raise RuntimeError("kapatma hatası")

    monkeypatch.setattr(o.ls, "ws_eslesme_kapat", _patla)
    assert o.c(YEREL).post(f"/api/auth/eslesmis-cihazlar/{kimlik}/kaldir", json={}).status_code == 200
    assert o.c(LAN).get("/api/patients", headers={"X-API-Key": a}).status_code == 401  # eşleşme yine kaldırıldı


def test_KARSIT_olay_dongusu_KAPALIYSA_soket_yine_listeden_cikar_istisna_SIZMAZ(o):
    class SahteSoket:
        def __init__(self):
            self.kapatildi = False

        async def close(self, code=1000):
            self.kapatildi = True

    dongu = asyncio.new_event_loop()
    dongu.close()
    s = SahteSoket()
    with o.ls._ws_lock:
        o.ls._ws_clients.append(s)
    o.ls.ws_kimlik_kaydet(s, "k1", dongu)
    try:
        assert o.ls.ws_eslesme_kapat("k1") == 1
        with o.ls._ws_lock:
            assert not any(c is s for c in o.ls._ws_clients) and not o.ls._ws_kimlikleri
        assert s.kapatildi is False  # kapalı döngüye planlanamadı; eşyordam kapatıldı (uyarı günlükte)
    finally:
        with o.ls._ws_lock:
            if any(c is s for c in o.ls._ws_clients):
                o.ls._ws_clients.remove(s)
        o.ls.ws_kimlik_sil(s)


def test_KARSIT_kayitli_olmayan_kimlik_kapatmaz(o):
    assert o.ls.ws_eslesme_kapat("yok") == 0


def test_anahtar_kimligi_GECERSIZ_ve_metin_disi_anahtarda_bos(o):
    assert o.es.anahtar_kimligi("") == "" and o.es.anahtar_kimligi(None) == "" and o.es.anahtar_kimligi(5) == ""
    assert o.es.anahtar_kimligi("bilinmeyen") == ""
    a = _eslestir(o, LAN, "Telefon A")
    assert o.es.anahtar_kimligi(a) == _kimlik(o, "Telefon A")

"""INC-G1-7 (R243 erken inceleme `ZINCIR/R243/inceleme/G1.md`, Y582 · D:G2a) — SHP-6 WS yarışının ikinci penceresi.

`websocket_endpoint` önce `check_token(tok)` (geçerli), SONRA ayrı bir aramayla `_ws_eslesme_kimligi(tok)` alıyordu. Eşleşme iki
çağrı ARASINDA kaldırılırsa (`_eslesmeyi_kaldir` → `asyncio.to_thread(eslesme.kaldir)`, önbellek başka iş parçacığında değişir)
kimlik "" döner: soket genel anahtarlı sayılır, `ws_kimlik_kaydet` atlanır ve kabul sonrası yeniden denetim de
`if _ws_eslesme and …` yüzünden ATLANIRDI → `ws_eslesme_kapat` soketi bulamaz, kaldırılan telefon bobin / seans / hasta adı
yayınını almayı sürdürür (SHP-6'nın kapattığı sızıntı). Düzeltme: anahtar gerekiyorsa yeniden denetim KOŞULSUZ.
Sahte EN ALT: eşleştirme kodu değeri (sır deposu) + kaldırmanın düştüğü an (kimlik aramasının hemen öncesi).
"""

from __future__ import annotations

import threading

import pytest
from fastapi.testclient import TestClient

KOD = "K7M2Q9XB"
LAN = ("192.168.137.30", 52101)
LAN2 = ("192.168.137.31", 52102)
YEREL = ("127.0.0.1", 52103)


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
        yield type("O", (), {"c": staticmethod(c), "es": eslesme, "ls": live_state, "api": api_server})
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


def test_KRITIK_anahtar_denetimi_ile_KIMLIK_ARAMASI_arasinda_kaldirilirsa_soket_KAPANIR(o, monkeypatch):
    a = _eslestir(o, LAN, "Telefon A")
    kimlik = _kimlik(o, "Telefon A")
    gercek = o.api._ws_eslesme_kimligi
    aramalar = []

    def _kaldirma_arada(tok):
        aramalar.append(tok)
        assert o.es.kaldir(kimlik)  # aparat: kaldırma tam bu iki çağrı arasına düştü
        return gercek(tok)  # gerçek arama: kayıt artık yok → ""

    monkeypatch.setattr(o.api, "_ws_eslesme_kimligi", _kaldirma_arada)
    with o.c(LAN).websocket_connect(f"/ws?token={a}") as wa:
        m = _sureli_al(wa, 1.0)
        assert m is not None and m.get("type") == "websocket.close" and m.get("code") == 1008, (
            f"kaldırılan telefonun soketi AÇIK kaldı (ilk ileti türü {(m or {}).get('type')}) — kimlik '' dönünce yeniden denetim atlanıyor"
        )
    assert aramalar == [a]
    with o.ls._ws_lock:
        assert not o.ls._ws_kimlikleri


def test_KARSIT_genel_anahtar_ve_gecerli_eslesme_yeniden_denetimden_GECER(o):
    """Koşulsuz yeniden denetim geçerli bağlantıları düşürmez: genel anahtar (kimlik "") ve kaldırılmamış eşleşme açık kalır."""
    from pemf_backend.security.auth import get_api_token

    a = _eslestir(o, LAN, "Telefon A")
    with (
        o.c(LAN2).websocket_connect(f"/ws?token={get_api_token()}") as wg,
        o.c(LAN).websocket_connect(f"/ws?token={a}") as wa,
        o.c(YEREL).websocket_connect("/ws") as wy,
    ):
        for w in (wg, wa, wy):
            assert w.receive_json()["type"] == "snapshot"
            w.send_json({"type": "ping"})
            assert w.receive_json() == {"type": "pong"}

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GI3 · GI2-B.3 (DÜŞÜK) KAPISI — kart bobinin duty'sini REDDETTİĞİNDE (Y74 — çift yönlüde > %50) toplu uç (`POST /api/coil/batch`,
Kontrol "Parametreleri güncelle") o bobinin satırını tekil uçla (TD6 · K3) AYNI ret biçiminde döndürür: `status: "error"` +
`kartReddetti: true` + `mesaj` (operatörün eylem metni); koşu kaydı AÇILMAZ.

ÖLÇÜLDÜ (uç 3e4ae26d, önce-KIRMIZI): tekil uç `error + kartReddetti` dönerken toplu uç satırları `"status": "success"` döndü (arayüz
"uygulandı" dedi, kayda "koştu" yazıldı; ardından NACK işleyicisi seansı ACİL DURDUR'la kesiyordu — sessiz değil, ilk yanıt yanlış).

⚠️ Karta / backend'e duty sınırı EKLENMEZ (Ö.4-Y9): reddi kart verir, uç yalnız yanıtı okur. STOP ASLA beklemez (Ö.4-Y8).
Sahte EN ALT katta: kart yanıtı (çekirdeğin `stm_yanitlari_sonra` satırları — firmware'in NACK satırı). HC GERÇEK (kayıtçı donanım).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from pemf_testkit.kayitci_donanim import _KayitciCore, gercek_hc

NACK = "-> STM_NACK: RANGE coil={c} field=duty value_milli=800 max_milli=500 kip=bipolar"


class _KartCore(_KayitciCore):
    """Her paketten sonra kart `red` kümesindeki bobinler için duty TAVANI NACK'i döner; ötekiler için yanıt yok (bekleme dolar)."""

    def __init__(self, red=(1, 2)):
        super().__init__()
        self.red = tuple(red)

    def stm_yanit_sayaci(self):
        return 0

    def stm_yanitlari_sonra(self, taban):
        return [("nack", NACK.format(c=c)) for c in self.red]

    def _parse_stm_ok(self, satir):
        return []


@pytest.fixture
def ortam(monkeypatch):
    from pemf_backend.api import api_server as api
    from pemf_backend.device import estop_mandali

    estop_mandali.sifirla("gi3-b3")
    monkeypatch.setattr(api, "_push_notification", lambda *a, **k: None)
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda *a, **k: None)
    kosu: list = []
    monkeypatch.setattr(api, "_begin_coil_run", lambda cid, *a, **k: kosu.append(cid))
    with gercek_hc() as hc:
        hc.core = _KartCore()
        monkeypatch.setattr(api.state, "hardware", hc)
        monkeypatch.setattr(api.state, "core", None)
        yield TestClient(api.app), hc, kosu
        hc.stop_all_coils()
    estop_mandali.sifirla("gi3-b3")


def _toplu(c, **ek):
    govde = {"coil_ids": [1, 2], "freq": 100, "duty": 80, "phase": 0, "duration": 60, "start": True, **ek}
    r = c.post("/api/coil/batch", json=govde)
    assert r.status_code == 200, r.text[:200]
    return r.json()["results"]


def test_KARSIT_GI2B3_tekil_uc_kart_reddi_ERROR_kartReddetti(ortam):
    c, _hc, kosu = ortam
    r = c.post("/api/coil/1/control", json={"freq": 100, "duty": 80, "phase": 0, "duration": 60, "start": True})
    assert r.status_code == 200
    j = r.json()
    assert j["status"] == "error" and j.get("kartReddetti") is True and j.get("mesaj")
    assert kosu == []


def test_KRITIK_GI2B3_toplu_uc_kart_reddi_satiri_TEKIL_ile_AYNI_bicim(ortam):
    """MUTASYON: kart yanıtı beklemesini silmek / reddi satıra işlememek → satır 'success' → KIRMIZI."""
    c, _hc, kosu = ortam
    tekil = c.post(
        "/api/coil/1/control", json={"freq": 100, "duty": 80, "phase": 0, "duration": 60, "start": True}
    ).json()
    satirlar = _toplu(c)
    assert [s["status"] for s in satirlar] == ["error", "error"], f"kart reddetti ama toplu satır: {satirlar}"
    for s in satirlar:
        assert s.get("kartReddetti") is True and s["transport"] == "stm32", s
    assert satirlar[0]["mesaj"] == tekil["mesaj"], "toplu uç ret metni tekil uçla aynı değil"
    assert kosu == [], f"reddedilen bobinler için koşu kaydı açıldı: {kosu}"


def test_KARSIT_GI2B3_yalniz_REDDEDILEN_bobin_hata_oteki_SUCCESS(ortam):
    c, hc, kosu = ortam
    hc.core.red = (2,)
    satirlar = _toplu(c, duty=40)
    assert [(s["coilId"], s["status"]) for s in satirlar] == [(1, "success"), (2, "error")], satirlar
    assert "kartReddetti" not in satirlar[0] and satirlar[1].get("kartReddetti") is True
    assert kosu == [1]


def test_KARSIT_GI2B3_STOP_ve_0Hz_kart_yanitini_BEKLEMEZ(ortam, monkeypatch):
    """Ö.4-Y8: STOP (gövde start=False) ve bobin başına 0 Hz DURDURMA kart yanıtını beklemez; satırlar eski anlamıyla."""
    from pemf_backend.api import api_server as api

    c, hc, _kosu = ortam
    bekleme: list = []

    async def _casus(*a, **k):
        bekleme.append(a)
        return ""

    monkeypatch.setattr(api, "_stm_baslatma_kart_yaniti", _casus)
    stop = _toplu(c, start=False)
    assert [s["status"] for s in stop] == ["success", "success"]
    sifir = _toplu(c, bobin_parametreleri=[{"coil_id": i, "frequency": 0, "duty": 40, "phase": 0} for i in (1, 2)])
    assert [s["status"] for s in sifir] == ["stopped", "stopped"]
    assert bekleme == [], f"STOP / 0 Hz kart yanıtını bekledi: {bekleme}"
    assert all(not s["is_running"] for s in hc.coils_state.values())

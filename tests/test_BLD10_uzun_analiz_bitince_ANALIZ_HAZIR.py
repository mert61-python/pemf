# Author: mertaygn, cglrgrkn
"""R243 D:G6b — BLD-10 (Y567): uzun yapay zekâ analizi (CT / RNA / patoloji / yara) bitince zile ve telefona "Analiz hazır".

SÖZLEŞME: yalnız analiz BAŞARIYLA dönünce, uç başına TEK bildirim; kanal Bilgi (sessiz), tür BLD-10 — ev sahibi profiline giden TEK tür
(süzgeç istemcide: `cihazBildirimi.EV_SAHIBINE_GIDEN_TURLER`). Metin yalnız analizin adını söyler (hasta adı, dosya adı, sonuç YOK) ve ad
arayüzdeki analiz adıyla AYNIDIR. Bildirim katmanı bozulsa da analiz sonucu istemciye döner. Kısa analizler haber vermez.
GERÇEK: `/api/ai/…` uçları (TestClient), `live_state._bildir`; sahte yalnız GPU servisine devir ve WS yakalayıcı.
"""

from __future__ import annotations

import base64
import json

import pytest
from pemf_backend.api import ai_router as air

from pemf_testkit import kok
from pemf_testkit.ortak.SHP22_BLDK_cihaz_bildirimi_SECILMIS_alt_kume import _cihaz, _zil
from pemf_testkit.ortak.SHP22_BLDK_cihaz_bildirimi_SECILMIS_alt_kume import ortam as ortam22  # noqa: F401 — fikstür

_ARAYUZ = kok() / "frontend" / "ui" / "src" / "i18n"
_VERI = base64.b64encode(b"Pamuk;1;2").decode()
UCLAR = [
    ("/api/ai/vision/kidney_ct", {"image_base64": _VERI}, "bobrekCt"),
    ("/api/ai/rna/kidney", {"csv_base64": _VERI}, "bobrekRna"),
    ("/api/ai/vision/histopath", {"image_base64": _VERI}, "bobrekPatoloji"),
    ("/api/ai/vision/scratch", {"image_base64": _VERI}, "yaraKapanma"),
]


@pytest.fixture
def istemci(ortam22, monkeypatch):  # noqa: F811
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as a

    ortam22.devir = {"hata": None}

    async def _devret(ad, *_a, **_k):
        if ortam22.devir["hata"]:
            raise ortam22.devir["hata"]
        return {"status": "success", "ad": ad}

    monkeypatch.setattr(air, "ai_service_enabled", lambda: True)
    monkeypatch.setattr(air, "delegate_infer", _devret)
    monkeypatch.setattr(air, "_kapili_devret", _devret)
    ortam22.cl = TestClient(a.app, client=("127.0.0.1", 50997), raise_server_exceptions=False)
    try:
        yield ortam22
    finally:
        ortam22.cl.close()


def _ad(anahtar, dil):
    return json.loads((_ARAYUZ / dil / "ai.json").read_text(encoding="utf-8"))["modul"][anahtar]["ad"]


@pytest.mark.parametrize(("yol", "veri", "ad"), UCLAR, ids=[u[2] for u in UCLAR])
def test_KRITIK_BLD10_analiz_bitince_TEK_sessiz_bildirim_adsiz(istemci, yol, veri, ad):
    r = istemci.cl.post(yol, data=veri)
    assert r.status_code == 200 and r.json()["status"] == "success", r.text
    c = _cihaz(istemci.yayin)
    assert [(x["tur"], x["kanal"]) for x in c] == [("BLD-10", "bilgi")], c
    assert c[0]["mesajlar"] == {"tr": f"Analiz hazır: {_ad(ad, 'tr')}", "en": f"Analysis ready: {_ad(ad, 'en')}"}
    assert [z["message"] for z in _zil(istemci.yayin)] == [c[0]["mesajlar"]["tr"]], "zil telefonun üst kümesidir"


@pytest.mark.parametrize(("yol", "veri", "ad"), UCLAR, ids=[u[2] for u in UCLAR])
def test_KRITIK_BLD10_analiz_BASARISIZSA_hazir_DEMEZ(istemci, yol, veri, ad):
    istemci.devir["hata"] = RuntimeError("servis düştü")
    assert istemci.cl.post(yol, data=veri).status_code >= 400
    assert _cihaz(istemci.yayin) == [] and _zil(istemci.yayin) == []


def test_BLD10_kisa_analiz_haber_vermez(istemci):
    assert istemci.cl.post("/api/ai/vision/thermal", data={"image_base64": _VERI}).status_code == 200
    assert _cihaz(istemci.yayin) == []


def test_KRITIK_BLD10_bildirim_BOZULSA_da_analiz_sonucu_doner(istemci, monkeypatch, caplog):
    def _patlak(*_a, **_k):
        raise RuntimeError("bildirim yok")

    monkeypatch.setattr(istemci.ls, "_bildir", _patlak)
    r = istemci.cl.post(UCLAR[0][0], data=UCLAR[0][1])
    assert r.status_code == 200 and r.json()["status"] == "success"
    assert "analiz bildirimi" in caplog.text.lower(), "hata sessizce yutulmaz"

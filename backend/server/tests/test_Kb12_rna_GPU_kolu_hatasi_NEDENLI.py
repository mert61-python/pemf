# -*- coding: utf-8 -*-
"""K-b12 (UX-067 GPU mikroservis kolu, istem 136B G5b-4a) — GPU servisi açıkken böbrek RNA CSV sorunları da 400 + NEDENLİ ileti.

ÖLÇÜLEN (0693d1b5): UX-067 gömülü yolu düzeltmişti (CSV yok / boş / okunamadı / gen sütunu → 400 + eylem iletisi); ama GPU servisi
açıkken (`ai_service_enabled`) yönlendirici `/infer/rna`'ya devrediyor, servis ayrıştırma hatasını `_err500` ile 500'e çeviriyor, 400'ünü
de `raise_for_status` → genel `_ai_fail` 500 "RNA analizi başarısız" yapıyordu — kullanıcı NEDENİ öğrenemiyordu.
SONRA: servis girdi reddine `kod` koyar (ham ayrıştırıcı iletisi istemciye gitmez); yönlendirici kodu gömülü yolla AYNI istek dilindeki
iletiye çevirir. KARŞIT: bilinmeyen kod / 400 dışı / gövdesiz yanıt / model hatası AYNEN genel 500.
"""

from __future__ import annotations

import base64

import httpx
import pytest
from fastapi.testclient import TestClient

OKUNAMADI_TR = "CSV okunamadı — beklenen: satır = hasta, sütun = gen, 1. sütun hasta kimliği"


@pytest.fixture()
def gpu(monkeypatch):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    devir = {"yanit": None, "cagri": 0}

    async def _devret(name, **kw):
        devir["cagri"] += 1
        assert name == "rna"
        istek = httpx.Request("POST", "http://127.0.0.1:1/infer/rna")
        kod, govde = devir["yanit"]
        yanit = httpx.Response(kod, request=istek, **({"json": govde} if govde is not None else {"content": b"<html>"}))
        yanit.raise_for_status()
        return yanit.json()

    monkeypatch.setattr(air, "ai_service_enabled", lambda: True)
    monkeypatch.setattr(air, "delegate_infer", _devret)
    apis.app.dependency_overrides[air.require_research] = lambda: True
    try:
        yield TestClient(apis.app, client=("127.0.0.1", 51234)), devir
    finally:
        apis.app.dependency_overrides.pop(air.require_research, None)


def _gonder(client, dil: str = "tr"):
    return client.post(
        "/api/ai/rna/kidney",
        data={"csv_base64": base64.b64encode(b"id,g1\n1,2\n").decode()},
        headers={"X-PEMF-Dil": dil},
    )


def test_KRITIK_GPU_kolunda_okunamadi_400_NEDENLI(gpu):
    client, devir = gpu
    devir["yanit"] = (400, {"error": "CSV okunamadı", "kod": "rnaCsvOkunamadi"})
    r = _gonder(client)
    assert r.status_code == 400, r.text
    assert r.json()["detail"].startswith(OKUNAMADI_TR)
    assert devir["cagri"] == 1


def test_KRITIK_GPU_kolunda_gen_sutunu_ve_bos_csv_400_NEDENLI_istek_dilinde(gpu):
    client, devir = gpu
    devir["yanit"] = (400, {"error": "x", "kod": "genSutunSayisi", "beklenen": 20531, "gelen": 7})
    r = _gonder(client)
    assert r.status_code == 400 and "beklenen 20531" in r.json()["detail"] and "gelen 7" in r.json()["detail"], r.text
    devir["yanit"] = (400, {"error": "x", "kod": "rnaCsvBos"})
    r2 = _gonder(client, "en")
    assert r2.status_code == 400 and r2.json()["detail"] == "The CSV is empty — there are no patient rows.", r2.text


@pytest.mark.parametrize(
    "yanit",
    [
        (400, {"error": "bilinmeyen", "kod": "yeniKod"}),
        (400, None),
        (503, {"error": "model yok"}),
        (400, ["liste"]),
        (422, {"error": "x", "kod": "rnaCsvBos"}),
    ],
    ids=["bilinmeyen_kod", "govdesiz", "503", "sozluk_degil", "422_kodlu"],
)
def test_KARSIT_GPU_kolunda_girdi_reddi_OLMAYAN_AYNEN_genel_500(gpu, yanit):
    client, devir = gpu
    devir["yanit"] = yanit
    r = _gonder(client)
    assert r.status_code == 500, r.text
    assert "RNA" in r.json()["detail"]


# ── GPU servisi (`backend/ai/src/pemf_ai_service/app.py /infer/rna`) — kodlu 400, ham ayrıştırıcı iletisi SIZMAZ ───────────────────────────────────
@pytest.fixture()
def svc(monkeypatch):
    from pemf_ai_service import app as m

    class _Rna:
        expected_cols = 3
        classes = ["KIRC", "other"]

        def predict(self, df):
            return [{"label": "other"} for _ in range(len(df))]

    monkeypatch.setattr(m.predictors, "get", lambda ad: _Rna())
    return TestClient(m.app)


def _csv(c, veri: bytes):
    return c.post("/infer/rna", files={"file": ("r.csv", veri, "text/csv")})


def test_KRITIK_servis_okunamayan_csv_400_kod_HAM_hata_SIZMAZ(svc, monkeypatch):
    import pandas as pd

    def _patla(*a, **k):
        raise pd.errors.ParserError("Error tokenizing data. C error: GIZLI_AYRINTI")

    monkeypatch.setattr(pd, "read_csv", _patla)
    r = _csv(svc, b"id,g1,g2,g3\n" + b"p1,1,2,3\n" * 10)
    assert r.status_code == 400, r.text
    assert r.json()["kod"] == "rnaCsvOkunamadi"
    assert "GIZLI_AYRINTI" not in r.text and "tokenizing" not in r.text


def test_servis_bos_kucuk_ve_sutun_uyusmazligi_kodlu_400(svc):
    r = _csv(svc, b"id,g1\n")
    assert r.status_code == 400 and r.json()["kod"] == "rnaCsvBos"
    r2 = _csv(svc, b"id,gen_uzun_ad_1,gen_uzun_ad_2,gen_uzun_ad_3,gen_uzun_ad_4\n")
    assert r2.status_code == 400 and r2.json()["kod"] == "rnaCsvBos", r2.text
    r3 = _csv(svc, b"id,gen_uzun_ad_1,gen_uzun_ad_2\n" + b"p1,1,2\n" * 10)
    assert r3.status_code == 400, r3.text
    assert r3.json() | {"error": ""} == {"error": "", "kod": "genSutunSayisi", "beklenen": 3, "gelen": 2}


def test_KARSIT_servis_gecerli_csv_200(svc):
    r = _csv(svc, b"id,gen_1,gen_2,gen_3\n" + b"hasta_1,1,2,3\n" * 3)
    assert r.status_code == 200 and r.json()["n_patients"] == 3, r.text

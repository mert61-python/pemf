# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-067 (istem 136B G5-AI; RNA kolu): böbrek RNA analizinde CSV sorunları (yok / boş / okunamadı / > 60 MB) `ValueError` olarak
genel `except` → `_ai_fail` ile 500 "RNA analiz hatası"na dönüyordu — kullanıcı NEDENİ öğrenemiyordu.
SONRA: 400 + nedenli, EYLEM söyleyen ileti (istek dilinde). Ayrıştırıcının ham hata metni istemciye SIZDIRILMAZ (B-4.1 — yalnız
günlükte). KARŞIT: model / çıkarım hatası (gerçek sunucu hatası) AYNEN 500 "RNA analiz hatası".
"""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def istemci(monkeypatch):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    return TestClient(apis.app, client=("127.0.0.1", 51234)), air


def _b64(metin: bytes) -> str:
    return base64.b64encode(metin).decode()


def test_KRITIK_csv_yok_400_nedenli(istemci):
    client, _ = istemci
    r = client.post("/api/ai/rna/kidney", data={})
    assert r.status_code == 400, r.text
    assert r.json()["detail"] == "CSV verisi bulunamadı — bir .csv dosyası seçin."


def test_KRITIK_csv_bos_400_nedenli(istemci):
    client, _ = istemci
    r = client.post("/api/ai/rna/kidney", data={"csv_base64": _b64(b"id,g1,g2\n")})
    assert r.status_code == 400, r.text
    assert r.json()["detail"] == "CSV boş — hasta satırı yok."


def test_KRITIK_csv_okunamadi_400_nedenli_HAM_hata_SIZMAZ(istemci, monkeypatch):
    client, air = istemci
    import pandas as pd

    def _patla(*a, **k):
        raise pd.errors.ParserError("Error tokenizing data. C error: GIZLI_AYRINTI")

    monkeypatch.setattr(pd, "read_csv", _patla)
    r = client.post("/api/ai/rna/kidney", data={"csv_base64": _b64(b"x,y\n1,2\n")})
    assert r.status_code == 400, r.text
    d = r.json()["detail"]
    assert d.startswith("CSV okunamadı — beklenen: satır = hasta, sütun = gen, 1. sütun hasta kimliği")
    assert "GIZLI_AYRINTI" not in d and "tokenizing" not in d


def test_KRITIK_csv_cok_buyuk_400_nedenli(istemci):
    client, _ = istemci
    buyuk = b"0" * (60 * 1024 * 1024 + 2)
    r = client.post("/api/ai/rna/kidney", files={"file": ("b.csv", buyuk, "text/csv")})
    assert r.status_code == 400, r.text
    assert r.json()["detail"].startswith("CSV çok büyük (60 MB sınırı)")


def test_ingilizce_ileti(istemci):
    client, _ = istemci
    r = client.post("/api/ai/rna/kidney", data={"csv_base64": _b64(b"id,g1\n")}, headers={"X-PEMF-Dil": "en"})
    assert r.status_code == 400
    assert r.json()["detail"] == "The CSV is empty — there are no patient rows."


def test_KARSIT_model_hatasi_AYNEN_500(istemci, monkeypatch):
    client, air = istemci

    def _yukleme_hatasi(ad, yukleyici):
        raise RuntimeError("model dosyası bozuk (test)")

    monkeypatch.setattr(air, "_get_or_load_model", _yukleme_hatasi)
    r = client.post("/api/ai/rna/kidney", data={"csv_base64": _b64(b"id,g1\nP1,0.5\n")})
    assert r.status_code == 500, r.text
    assert r.json()["detail"] == "RNA analiz hatası"

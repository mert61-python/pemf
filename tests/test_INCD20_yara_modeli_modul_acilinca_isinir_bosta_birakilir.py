# -*- coding: utf-8 -*-
"""INC-D-20 (SHP-15 bellek kolu, Y597 / K-d13 (1)–(2)) — yara modeli (CPN, ~2,5 GB özel bellek) açılışta değil MODÜL AÇILINCA ısınır,
son kullanımdan 15 dk sonra bellekten BIRAKILIR.

ÖLÇÜLEN KUSUR (D:G2a, DY düzeneği): araştırma paketi kurulu makinede yara modeli açılışta ısınıyor ve hiç bırakılmıyordu → boşta özel
bellek +2,5 GB (SURUM 4,0 GB ölçüsü). Bırakma yolu (`birak`) ve "modül açıldı, ısıt" ucu YOKTU — açılış ısıtması kapatılamazdı
(INC-D-21: D, bu uç birleşince `api_server._scratch_isit_baslat`'ı kapatır).

KAPI (davranış): (1) `birak()` yüklü modeli önbellekten çıkarır, analiz / ısıtma sürerken (tek-iş kilidi) HİÇBİR ŞEY yapmaz; (2)
`POST /api/ai/vision/scratch/isit` idempotent: yoksa ısıtmayı AYRI iş parçacığında başlatır ("hazirlaniyor"), yüklüyse "hazir",
GPU servisinde "mikroservis", paket yoksa "kurulu_degil"; JSON gövdesiz (basit POST) 422; (3) boşta zamanlayıcı süre dolunca bırakır,
dolmadıysa kalan süreye, kilit doluysa 60 sn sonraya yeniden kurulur; (4) gömülü analiz son kullanımı yeniler. 15 dk TEST SABİTİDİR
(mutasyon hedefinden okunmaz). Model YÜKLENMEZ: önbellek / `isit` / `scratch_analiz` sahte, torch sahte modül.
"""

from __future__ import annotations

import sys
import threading
import time
import types

import numpy as np
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

BOSTA_SN = 15 * 60


@pytest.fixture()
def ipd(monkeypatch):
    import ai_hub.inference_paper_dilek_hoca.inference_paper_dilek_hoca as m

    monkeypatch.setattr(m, "_PREDICTOR_CACHE", {})
    yield m
    if m._KILIT.locked():
        m._KILIT.release()


def _sahte_torch(monkeypatch, *, cuda: bool = True, hata: bool = False):
    sayac = {"bosalt": 0}

    def _var():
        if hata:
            raise RuntimeError("cuda sürücüsü yok")
        return cuda

    t = types.ModuleType("torch")
    t.cuda = types.SimpleNamespace(
        is_available=_var, empty_cache=lambda: sayac.__setitem__("bosalt", sayac["bosalt"] + 1)
    )
    monkeypatch.setitem(sys.modules, "torch", t)
    return sayac


# ── 1) birak() / durum() ────────────────────────────────────────────────────────────────────────────────────────────────────
def test_birak_YUKLU_modeli_onbellekten_cikarir_ve_CUDA_onbellegini_bosaltir(ipd, monkeypatch):
    sayac = _sahte_torch(monkeypatch)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd.durum() == "hazir"
    assert ipd.birak() is True
    assert "cpn" not in ipd._PREDICTOR_CACHE
    assert sayac["bosalt"] == 1
    assert ipd.durum() == "yok"
    assert not ipd._KILIT.locked(), "bırakma kilidi geri vermeli"


def test_birak_ANALIZ_SURERKEN_hicbir_sey_yapmaz_kilit_BEKLENMEZ(ipd, monkeypatch):
    _sahte_torch(monkeypatch)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd._KILIT.acquire(blocking=False)
    t0 = time.monotonic()
    assert ipd.birak() is False
    assert time.monotonic() - t0 < 1.0
    assert "cpn" in ipd._PREDICTOR_CACHE, "analiz sürerken model bellekten ÇIKARILMAZ"


def test_birak_model_YOKKEN_false_ve_durum_kilitliyken_HAZIRLANIYOR(ipd, monkeypatch):
    sayac = _sahte_torch(monkeypatch)
    assert ipd.birak() is False
    assert sayac["bosalt"] == 0
    assert ipd.durum() == "yok"
    assert ipd._KILIT.acquire(blocking=False)
    assert ipd.durum() == "hazirlaniyor"


def test_birak_CUDA_yoksa_bosaltmaz_torch_yuklu_degilse_ICE_AKTARMAZ(ipd, monkeypatch):
    sayac = _sahte_torch(monkeypatch, cuda=False)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd.birak() is True
    assert sayac["bosalt"] == 0
    monkeypatch.delitem(sys.modules, "torch", raising=False)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd.birak() is True
    assert "torch" not in sys.modules, "bırakma torch'u İÇE AKTARMAZ (A9)"


def test_birak_CUDA_hatasi_birakmayi_dusurmez(ipd, monkeypatch, caplog):
    _sahte_torch(monkeypatch, hata=True)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    with caplog.at_level("WARNING", logger="pemf.scratch"):
        assert ipd.birak() is True
    assert "cpn" not in ipd._PREDICTOR_CACHE
    assert any("CUDA" in r.getMessage() for r in caplog.records)


# ── 2) POST /api/ai/vision/scratch/isit ─────────────────────────────────────────────────────────────────────────────────────
class _SahteZamanlayici:
    kurulan: list = []

    def __init__(self, sn, hedef):
        self.sn, self.hedef, self.daemon, self.name, self.basladi = sn, hedef, False, "", False
        _SahteZamanlayici.kurulan.append(self)

    def start(self):
        self.basladi = True


@pytest.fixture()
def air(monkeypatch, ipd):
    from servers import ai_router as m

    _SahteZamanlayici.kurulan = []
    monkeypatch.setattr(m._ai_threading, "Timer", _SahteZamanlayici)
    monkeypatch.setattr(m, "_scratch_bosta", {"son": 0.0, "zamanlayici": None})
    monkeypatch.setattr(m, "ai_service_enabled", lambda: False)
    return m


@pytest.fixture()
def uc(air, ipd, monkeypatch):
    from servers import api_server

    isit_cagri = []
    bitti = threading.Event()

    def _isit():
        isit_cagri.append(threading.current_thread().name)
        ipd._PREDICTOR_CACHE["cpn"] = object()
        bitti.set()
        return "cpu"

    monkeypatch.setattr(ipd, "isit", _isit)
    api_server.app.dependency_overrides[air.require_research] = lambda: True
    try:
        yield TestClient(api_server.app, client=("127.0.0.1", 51234)), isit_cagri, bitti
    finally:
        api_server.app.dependency_overrides.pop(air.require_research, None)


def _isit(client, govde=None):
    return client.post("/api/ai/vision/scratch/isit", json={} if govde is None else govde)


def test_isit_model_YOKKEN_ayri_is_parcaciginda_isitir_sonra_HAZIR_ve_IDEMPOTENT(uc, air):
    client, isit_cagri, bitti = uc
    r = _isit(client)
    assert r.status_code == 200, r.text
    assert r.json()["durum"] == "hazirlaniyor"
    assert bitti.wait(5)
    assert isit_cagri == ["scratch-isit"], "ısıtma varsayılan yürütücüde değil AYRI iş parçacığında"
    r2 = _isit(client)
    assert r2.json()["durum"] == "hazir"
    assert isit_cagri == ["scratch-isit"], "yüklü modelde ikinci ısıtma YOK"
    assert air._scratch_bosta["son"] > 0
    assert len(_SahteZamanlayici.kurulan) == 1, "her kullanımda TEK boşta zamanlayıcısı"
    z = _SahteZamanlayici.kurulan[0]
    assert z.basladi and z.daemon and z.sn == BOSTA_SN


def test_isit_YUKLENIRKEN_ikinci_isitma_baslatmaz(uc, ipd):
    client, isit_cagri, _ = uc
    assert ipd._KILIT.acquire(blocking=False)
    r = _isit(client)
    assert r.json()["durum"] == "hazirlaniyor"
    time.sleep(0.2)
    assert isit_cagri == []


def test_isit_GPU_servisinde_MIKROSERVIS_paket_yoksa_KURULU_DEGIL(uc, air, monkeypatch):
    client, isit_cagri, _ = uc
    monkeypatch.setattr(air, "ai_service_enabled", lambda: True)
    assert _isit(client).json()["durum"] == "mikroservis"
    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    import importlib.util as iu

    gercek = iu.find_spec
    monkeypatch.setattr(iu, "find_spec", lambda ad, *a, **k: None if ad.endswith(".cell.cpn") else gercek(ad, *a, **k))
    assert _isit(client).json()["durum"] == "kurulu_degil"
    time.sleep(0.2)
    assert isit_cagri == []
    assert air._scratch_bosta["son"] == 0.0, "ısıtılmayan modelde boşta zamanlayıcısı kurulmaz"


def test_isit_JSON_govdesiz_basit_POST_422_ve_arastirma_yetkisi_ister(uc, air):
    client, isit_cagri, _ = uc
    r = client.post("/api/ai/vision/scratch/isit")
    assert r.status_code == 422
    from servers import api_server

    def _yetkisiz():
        raise HTTPException(status_code=403, detail="arastirma yok")

    api_server.app.dependency_overrides[air.require_research] = _yetkisiz
    assert _isit(client).status_code == 403
    time.sleep(0.2)
    assert isit_cagri == []


# ── 3) boşta zamanlayıcısı ──────────────────────────────────────────────────────────────────────────────────────────────────
def test_bosta_SURE_DOLUNCA_birakir(air, ipd):
    ipd._PREDICTOR_CACHE["cpn"] = object()
    air._scratch_bosta["son"] = time.monotonic() - BOSTA_SN - 1
    air._scratch_bosta_denetle()
    assert "cpn" not in ipd._PREDICTOR_CACHE
    assert _SahteZamanlayici.kurulan == []
    assert air._scratch_bosta["zamanlayici"] is None


def test_bosta_ARADA_KULLANILDIYSA_birakmaz_kalan_sureye_kurar(air, ipd):
    ipd._PREDICTOR_CACHE["cpn"] = object()
    air._scratch_bosta["son"] = time.monotonic() - 60
    air._scratch_bosta_denetle()
    assert "cpn" in ipd._PREDICTOR_CACHE
    assert len(_SahteZamanlayici.kurulan) == 1
    z = _SahteZamanlayici.kurulan[0]
    assert BOSTA_SN - 120 < z.sn <= BOSTA_SN - 60
    assert z.basladi and air._scratch_bosta["zamanlayici"] is z


def test_bosta_KILIT_DOLUYSA_60_sn_sonra_yeniden_model_YOKSA_kurmaz(air, ipd):
    ipd._PREDICTOR_CACHE["cpn"] = object()
    air._scratch_bosta["son"] = time.monotonic() - BOSTA_SN - 1
    assert ipd._KILIT.acquire(blocking=False)
    air._scratch_bosta_denetle()
    assert "cpn" in ipd._PREDICTOR_CACHE
    assert len(_SahteZamanlayici.kurulan) == 1, "kilit doluyken bırakma sonraya kurulmalı"
    assert _SahteZamanlayici.kurulan[0].sn == 60.0
    ipd._KILIT.release()
    ipd._PREDICTOR_CACHE.clear()
    _SahteZamanlayici.kurulan = []
    air._scratch_bosta_denetle()
    assert _SahteZamanlayici.kurulan == []


def test_gomulu_ANALIZ_son_kullanimi_yeniler(air, ipd, monkeypatch):
    from servers import api_server

    async def _coz(file, image_base64, label=""):
        return np.zeros((64, 64, 3), np.uint8)

    monkeypatch.setattr(air, "_decode_image", _coz)
    monkeypatch.setattr(ipd, "scratch_analiz", lambda *a, **k: {"n_cells": 3, "closure": None})
    api_server.app.dependency_overrides[air.require_research] = lambda: True
    try:
        client = TestClient(api_server.app, client=("127.0.0.1", 51234))
        r = client.post(
            "/api/ai/vision/scratch", data={"image_base64": "x", "scratch_yonu": "dikey", "pixel_mm": "0.0016"}
        )
    finally:
        api_server.app.dependency_overrides.pop(air.require_research, None)
    assert r.status_code == 200, r.text
    assert air._scratch_bosta["son"] > 0
    assert len(_SahteZamanlayici.kurulan) == 1

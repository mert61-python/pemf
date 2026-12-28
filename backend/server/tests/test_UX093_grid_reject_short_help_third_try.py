# -*- coding: utf-8 -*-
"""UX-093 (istem 136B G5b-3a, B1 AZ; mercek B) — petri ızgara reddi metni.

ÖNCE: ret iletisi ~60 sözcüktü ve İLK denemede "… bu kabinde kuyu tanıma şu an yetersiz (yeniden eğitim bekleniyor) — durumu teknik
desteğe bildirin." ile bitiyordu (operatör daha plakayı düzeltmeden destek çağrısı).
SÖZLEŞME: (1) `ai.pemf.canliUyari.fewCandidates` kısa NEDEN + EYLEM (plaka düz, kuyular açık, kabin ışığı) + TE-6 doğrulanan kuyu sayısı;
(2) destek cümlesi (`fewCandidatesDestek`) yalnız operatörün 3. DENEMESİNDE — deneme = hazırlık başlatma ya da "Tekrar dene" / yeniden
konumla (`_izgara_denemesi_basladi`); kare başı otomatik lokalizasyon deneme SAYILMAZ; ret görmeyen deneme sayılmaz; ızgara doğrulanınca
(kapı sürülebilir) sayaç sıfırlanır. (3) `kapi_uyari` (kod, metin) döner — ızgara reddi kodu `IZGARA_REDDI`. Yalnız GÖSTERİM: kapı kararı
değişmez. Arayüzde [Tekrar dene] UX-045'te (kapı nedeni şeritteyken).
"""

from __future__ import annotations

import pytest
from pemf_backend.ai import ai_pro_target as h
from pemf_backend.api import ai_router as air

RED = {"pemf_kapisi": {"surulebilir": False, "nedenler": ["few_candidates"]}, "plaka_eslesen": 3, "targets": []}
GECTI = {"pemf_kapisi": {"surulebilir": True, "nedenler": []}, "targets": []}
DESTEK = "teknik desteğe bildirin"


@pytest.fixture()
def dil():
    from pemf_backend.common import translate as ceviri

    jetonlar = []

    def _ayarla(d):
        jetonlar.append(ceviri.istek_dili_var.set(d))

    yield _ayarla
    for j in reversed(jetonlar):
        ceviri.istek_dili_var.reset(j)


@pytest.fixture()
def sayac(monkeypatch):
    monkeypatch.setattr(air, "_izgara_red", {"deneme": 0, "bu_denemede": False})
    monkeypatch.setattr(air, "_kapi_ardisik", {"kod": None, "sayi": 0, "engelli": 0})
    return air._izgara_red


def _uyari(monkeypatch, meta) -> str:
    """İki ardışık lokalizasyon (KA KP9: ileti aynı kodla 2. lokalizasyondan itibaren) → yayınlanan `kapi_uyari`."""
    monkeypatch.setattr(air, "_saglayici_meta", lambda: dict(meta))
    air._saglayici_cache_alanlari()
    return air._saglayici_cache_alanlari()["kapi_uyari"]


def test_KRITIK_metin_KISA_neden_eylem_sayi_DESTEK_ilk_denemede_YOK(dil):
    dil("tr")
    tr = h.kapi_uyari_metni(RED["pemf_kapisi"], "", RED)
    assert tr.startswith("Kuyu ızgarası doğrulanamadı") and "kabin ışığı" in tr and "plakayı düz" in tr
    assert tr.endswith("Doğrulanan kuyu: 3.") and DESTEK not in tr
    assert len(tr.split()) <= 25, f"ret iletisi kısalmadı ({len(tr.split())} sözcük): {tr}"
    assert DESTEK in h.kapi_uyari_metni(RED["pemf_kapisi"], "", RED, destek=True)
    dil("en")
    en = h.kapi_uyari_metni(RED["pemf_kapisi"], "", RED)
    assert en.startswith("The well grid could not be verified") and "technical support" not in en
    assert "technical support" in h.kapi_uyari_metni(RED["pemf_kapisi"], "", RED, destek=True)


def test_kapi_uyari_KOD_ve_metin():
    from pemf_ai.inference_petri_dish import plausibility as pl

    assert h.kapi_uyari(RED["pemf_kapisi"])[0] == h.IZGARA_REDDI
    assert h.kapi_uyari(None, pl.PETRI_REJECT)[0] == h.IZGARA_REDDI
    assert h.kapi_uyari({"surulebilir": False, "nedenler": ["ecc_failed"]})[0] == "ecc_failed"
    assert h.kapi_uyari(GECTI["pemf_kapisi"]) == ("", "")


def test_KRITIK_destek_YALNIZ_ucuncu_operator_denemesinde_kare_basi_lokalizasyon_SAYILMAZ(monkeypatch, sayac, dil):
    dil("tr")
    assert DESTEK not in _uyari(monkeypatch, RED)  # 1. deneme
    for _ in range(5):  # aynı denemede kare kare otomatik lokalizasyon — deneme sayılmaz
        assert DESTEK not in _uyari(monkeypatch, RED)
    air._izgara_denemesi_basladi()  # 2. deneme ("Tekrar dene")
    assert DESTEK not in _uyari(monkeypatch, RED)
    air._izgara_denemesi_basladi()  # 3. deneme
    assert DESTEK in _uyari(monkeypatch, RED)
    assert sayac["deneme"] == 2


def test_KARSIT_ret_GORMEYEN_deneme_sayilmaz_izgara_dogrulaninca_SIFIRLANIR(monkeypatch, sayac, dil):
    dil("tr")
    air._izgara_denemesi_basladi()
    air._izgara_denemesi_basladi()
    assert sayac["deneme"] == 0, "ret görmeyen deneme sayıldı"
    _uyari(monkeypatch, RED)
    air._izgara_denemesi_basladi()
    _uyari(monkeypatch, RED)
    air._izgara_denemesi_basladi()
    assert DESTEK in _uyari(monkeypatch, RED)
    _uyari(monkeypatch, GECTI)  # ızgara doğrulandı
    assert sayac == {"deneme": 0, "bu_denemede": False}
    assert DESTEK not in _uyari(monkeypatch, RED)


def test_yeniden_konumla_ucu_operator_DENEMESI_sayar(monkeypatch, sayac):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from pemf_backend.api.ai_router import ai_router

    sayac["bu_denemede"] = True
    app = FastAPI()
    app.include_router(ai_router)
    monkeypatch.setattr(air, "_ai_pro_surus_muhru", lambda: None)
    monkeypatch.setattr(air, "_sabit_numune_referansini_birak", lambda: None)
    r = TestClient(app).post("/api/ai/pro/calibrate", json={})
    assert r.status_code == 200, r.text
    assert sayac == {"deneme": 1, "bu_denemede": False}


def test_hazirlik_baslat_ucu_operator_DENEMESI_sayar(monkeypatch, sayac):
    """DA-41 devri (2.4.4): `/calibrate` ölçülüyordu, yeni hazırlık (`/hazirlik/baslat`) ölçülmüyordu — çağrı silinse kimse fark etmezdi."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from pemf_backend.api.ai_router import ai_router
    from pemf_backend.cabin import cabin_camera

    app = FastAPI()
    app.include_router(ai_router)
    monkeypatch.setattr(cabin_camera, "secili_kamera", lambda *a, **k: {"indeks": 0})
    monkeypatch.setattr(air, "_ai_pro_surus_muhru", lambda: None)
    monkeypatch.setattr(air, "_sabit_numune_referansini_birak", lambda: None)
    for ad in ("_ai_hedef_modeli", "_ai_organ_id", "_ai_relocalize", "_ai_hazirlik_hata", "_ai_hazirlik_hata_kodu"):
        monkeypatch.setattr(air, ad, getattr(air, ad))
    monkeypatch.setattr(air, "_ai_hazirlik_hata_saglayici", None)
    monkeypatch.setattr(air, "_ai_loop_active", False)
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)  # önizleme zaten çalışıyor → iş parçacığı / kamera AÇILMAZ
    c = TestClient(app)
    sayac["bu_denemede"] = True
    assert c.post("/api/ai/pro/hazirlik/baslat", json={"organ_id": 11, "model": "petri"}).status_code == 200
    assert sayac == {"deneme": 1, "bu_denemede": False}
    assert c.post("/api/ai/pro/hazirlik/baslat", json={"organ_id": 11, "model": "petri"}).status_code == 200
    assert sayac["deneme"] == 1, "ret görmeyen hazırlık deneme sayıldı"

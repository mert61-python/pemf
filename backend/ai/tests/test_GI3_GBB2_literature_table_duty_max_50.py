# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GI3 · GB-B2 (DÜŞÜK · [SAHİBE] önerilen uygulandı) KAPISI — "Otomatik" sekmesinin literatür ÖNERİ tablosunda (`CLINICAL_PROTOCOLS`)
hiçbir satırın duty'si %50'yi AŞMAZ.

ÖLÇÜLDÜ (uç 3e4ae26d, önce-KIRMIZI): "akut ağrı" satırı duty %55 → `/api/hardware/auto_preset` serbest hedef "Akut Ağrı" (alt-dize
eşleşmesi dahil) için %55 öneriyordu (çift yönlüde kart reddeder — Y74; tek yönlü bobinde kabul eder).

⚠️ YALNIZ ÖNERİ KATMANI: kart / backend kıskacı EKLENMEZ; manuel Kontrol'ün duty serbestliği (sahip kararı 08-09) AYNEN — operatör
öneriyi düzenleyip %50 üstü seans başlatabilir (bu kapı onu ÖLÇMEZ, yalnız tablonun kendi önerisini).
"""

from __future__ import annotations

import types

import pytest

#: Arayüzün 8 hedef çipi (`frontend/ui/src/screens/ControlScreen.tsx` AUTO_TARGETS) — değerleri DEĞİŞMEZ (karşıt kol).
ARAYUZ_CIPLERI = {
    "Doku İyileşmesi": 50.0,
    "Eklem Ağrısı": 50.0,
    "Kas Spazmı": 50.0,
    "Kırık İyileşmesi": 37.0,
    "Enflamasyon Azaltma": 47.0,
    "Sinir Rejenerasyonu": 42.0,
    "Bağ Dokusu Tamiri": 40.0,
    "Ödem Azaltma": 45.0,
}


def test_KAPI_GBB2_literatur_tablosunun_HER_satiri_duty_EN_COK_yuzde_50():
    from pemf_ai.recommendation import hybrid_recommender as hr

    assert len(hr.CLINICAL_PROTOCOLS) >= 20, "tablo boş / eksik okundu — kapı kör geçmesin"
    asan = {ad: p["duty"] for ad, p in hr.CLINICAL_PROTOCOLS.items() if not float(p["duty"]) <= 50.0}
    assert not asan, f"literatür öneri tablosunda duty > %50 satır var: {asan}"


@pytest.mark.parametrize("hedef", ["Akut Ağrı", "akut ağrı", "AKUT AĞRI", "Köpekte akut ağrı tedavisi"])
def test_KRITIK_GBB2_akut_agri_onerisi_yuzde_50(hedef, tmp_path):
    from pemf_ai.recommendation.hybrid_recommender import get_literature_recommendation

    r = get_literature_recommendation(hedef, app_data_dir=tmp_path)
    assert r["source"].startswith("literature"), r
    assert r["duty"] == 50.0, f"'{hedef}' önerisi duty {r['duty']} (beklenen 50.0)"
    # Satırın öteki alanları DEĞİŞMEDİ (yalnız duty çekildi).
    assert (r["freq"], r["duration"], r["intensity"], r["evidence"]) == (85, 20, 1.5, "medium")


def test_KAPI_GBB2_tablonun_her_anahtari_ONERI_ucundan_da_EN_COK_50(tmp_path):
    from pemf_ai.recommendation import hybrid_recommender as hr

    sonuc = {ad: hr.get_literature_recommendation(ad, app_data_dir=tmp_path)["duty"] for ad in hr.CLINICAL_PROTOCOLS}
    assert all(d <= 50.0 for d in sonuc.values()), sonuc


@pytest.mark.parametrize("hedef,duty", sorted(ARAYUZ_CIPLERI.items()))
def test_KARSIT_GBB2_arayuz_cipleri_AYNEN(hedef, duty, tmp_path):
    from pemf_ai.recommendation.hybrid_recommender import get_literature_recommendation

    assert get_literature_recommendation(hedef, app_data_dir=tmp_path)["duty"] == duty


def test_KRITIK_GBB2_auto_preset_UCU_akut_agri_yuzde_50(monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as api

    monkeypatch.setattr(api.state, "core", types.SimpleNamespace())
    r = TestClient(api.app).post("/api/hardware/auto_preset", json={"target_condition": "Akut Ağrı"})
    assert r.status_code == 200, r.text[:200]
    assert r.json()["parameters"]["duty"] == 50.0, r.json()

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""AP · B6 (istem 48 · S-AP.6, sahip 14 Kasım 2026 "neden + eylem"): canlı hazırlıkta kare tüketim kapısı fiziksel OLMAYAN nedenle
(`few_candidates`, `ecc_failed`, …) ya da plaka makullik reddiyle keserse arayüz NEDEN + EYLEM görür (`/ai/pro/status` `kapiUyari`,
istek dilinde). 13-11 tezgâhında koşullu kipte her kare böyle kesildi; şerit "kuyu aranıyor" deyip 120 sn sonra kedi + telefon iletisi
veriyordu. Fiziksel neden kendi metniyle (`kapiEylem`) gider → burada boş. Koşulsuz kip ÖNERİLMEZ. Yalnız gösterim (kapı kararı aynı)."""

import pytest
from fastapi.testclient import TestClient

from pemf_testkit.shared.AP_B6_gate_alert_tells_reason_and_action import dil


def test_KRITIK_izgara_dogrulanamadi_NEDEN_ve_EYLEM_iki_dilde(dil):
    from pemf_backend.ai import ai_pro_target as h

    kapi = {"surulebilir": False, "nedenler": ["few_candidates", "ecc_failed"]}
    dil("tr")
    tr = h.kapi_uyari_metni(kapi)
    assert tr.startswith("Kuyu ızgarası doğrulanamadı") and "kabin ışığı" in tr
    assert "Koşulsuz" not in tr and "yeniden çekin" not in tr
    dil("en")
    en = h.kapi_uyari_metni(kapi)
    assert en.startswith("The well grid could not be verified") and "petri" not in en.lower()


def test_KRITIK_makullik_reddi_de_NEDEN_soyler(dil):
    from pemf_ai.inference_petri_dish import plausibility as pl
    from pemf_backend.ai import ai_pro_target as h

    dil("tr")
    assert h.kapi_uyari_metni(None, pl.PETRI_REJECT).startswith("Kuyu ızgarası doğrulanamadı")


@pytest.mark.parametrize(
    "kapi",
    [
        {"surulebilir": True, "nedenler": []},
        {"surulebilir": False, "nedenler": ["kamera_oynamis", "few_candidates"]},  # fiziksel → kendi metni (kapiEylem)
        None,
    ],
)
def test_suruleblir_ya_da_FIZIKSEL_nedende_BOS(kapi):
    from pemf_backend.ai import ai_pro_target as h

    assert h.kapi_uyari_metni(kapi) == ""


def test_durum_ucu_kapiUyari_verir():
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    eski = air._ai_organ_cache.get("kapi_uyari")
    try:
        air._ai_organ_cache["kapi_uyari"] = "Kuyu ızgarası doğrulanamadı — x"
        assert TestClient(apis.app).get("/api/ai/pro/status").json()["kapiUyari"] == "Kuyu ızgarası doğrulanamadı — x"
    finally:
        air._ai_organ_cache["kapi_uyari"] = eski

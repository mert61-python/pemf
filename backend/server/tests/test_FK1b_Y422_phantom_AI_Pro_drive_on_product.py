# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""FK1b · Y422 (sahip 05-12: fantom sürüşü "neden kapalı onu anlamadım" → "2.4.0'da açılsın") — Y283'ün FANTOM ODAK kilidi
(`FANTOM_ODAK_ERTELENDI`, engel `fantomErtelendi`) ve T-f'nin ayrı fantom araştırma bayrağı KALKTI: fantom AI Pro önerisi, onayı,
başlatması ve sürüşü ODAK planıyla yapılır — araştırma bayrakları (petri `PEMF_PETRI_AIPRO_SURUS`, eski `PEMF_ARASTIRMA_AIPRO_FANTOM`) ve
kedi bayrağı YOKKEN de. AYNEN KALAN: ODAK plan engelleri (doz tavanı vb.), duty ≤ %50.
Eski `test_ODK9_Y283_fantom_AI_Pro_FAIL_CLOSED.py`'nin yerine (sözleşme Y422 ile tersine döndü).
EN ALT sahte: ODAK modeli (fizikle tutan); alan tablosu + kalibrasyon + ODAK planı GERÇEK (aparat `test_ODK_ai_pro_integration`)."""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.shared.ODK_ai_pro_integration import M2, P2, _Hat, _hazirlik, _Sonuc, o  # noqa: F401 — aparat

BAYRAKLAR = ("PEMF_PETRI_AIPRO_SURUS", "PEMF_ARASTIRMA_AIPRO_FANTOM", "PEMF_KEDI_AIPRO_SURUS")


@pytest.fixture
def b(o, monkeypatch):  # noqa: F811 — aparat fikstürü
    """Ürün varsayılanı: petri araştırma, eski fantom ve kedi bayrakları YOK (aparat ikisini açıyordu)."""
    for ad in BAYRAKLAR:
        monkeypatch.delenv(ad, raising=False)
    return o


def test_KRITIK_fantom_UCTAN_UCA_oneri_onay_BASLAT_SURER_bayraklar_YOKKEN(b):
    _hazirlik(b)
    r = b.c.post("/api/ai/pro/propose", json={"organ_id": 0, "duration_minutes": 5, "model": "fantom", "doz_mT": 0.4})
    assert r.status_code == 200, r.text[:300]
    sp = r.json()["specs"]
    assert sp["odak"]["kip"] == "FANTOM" and any(d > 0 for d in sp["D"]) and max(sp["D"]) <= 0.5, sp
    pid = r.json()["proposalId"]
    a = b.c.post("/api/ai/pro/approve", json={"proposal_id": pid, "operator_email": "arastirmaci@test.local"})
    assert a.status_code == 200, a.text[:300]
    s = b.c.post("/api/ai/pro/start", json={"proposal_id": pid})
    assert s.status_code == 200, s.text[:300]
    once = b.model.cagri
    _Hat.sonuc = _Sonuc([(P2, M2, 300)])
    j = ap.kare(b).json()
    assert j.get("driven") is True and b.model.cagri > once, j  # sürüş anı kapısı (mühür + bayrak) da geçti
    b.c.post("/api/ai/pro/stop")


def test_KRITIK_muhurlu_fantom_PREDICT_ODAK_planini_SURER_fantomErtelendi_YOK(b):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    b.tekil.odak_ayari = {"doz_mT": 0.4, "kip": "FANTOM", "hedef_etiket": "", "frek_hz": 100.0}
    D, _P, e = b.tekil.predict(*M2, 1)
    assert any(d > 0 for d in D) and max(D) <= 0.5 and e == 0.0, D
    plan = ai_pro_hedef.odak_plani(b.tekil, {"x_mm": M2[0], "y_mm": M2[1], "z_mm": M2[2]}, 1, 0.4)
    assert not plan.get("engel") and any(d > 0 for d in plan["duty"]), plan.get("engel")


@pytest.mark.parametrize("dil,parca", [("tr", "en çok"), ("en", "At most")])
def test_KARSIT_ODAK_plan_engeli_AYNEN_doz_tavani_USTU_409_bayraksiz(b, dil, parca):
    _hazirlik(b)
    r = b.c.post(
        "/api/ai/pro/propose",
        json={"organ_id": 0, "duration_minutes": 5, "model": "fantom", "doz_mT": 99.0},
        headers={"X-PEMF-Dil": dil},
    )
    assert r.status_code == 409 and parca in r.json()["detail"], r.text[:300]

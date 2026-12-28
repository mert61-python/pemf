# -*- coding: utf-8 -*-
"""BG57: böbrek (CKD) formu olmaz değeri kabul etmez, hangi kutu ve hangi aralık olduğunu söyler; hesaba giren değerler kayda ve PDF'e geçer.

Ölçülen kusur: Kreatinin −5 ve Hemoglobin 900 "olasılık %…" alıyor, harf yazılan kutu sessizce boş sayılıyor, sonuçtan sonra hangi değerlerin
girildiği hiçbir yerde görünmüyordu."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

URL = "/api/ai/disease/kidney"
FORM = {"sc": 1.2, "bu": 40, "sg": 1.02, "al": 0, "hemo": 15, "age": 50, "htn": "yes"}


@pytest.fixture
def o(monkeypatch):
    import pemf_ai.inference_human_kidney_disease as kd
    from pemf_backend.api import ai_router, api_server

    seen = []

    def predict_one(features):
        seen.append(dict(features))
        return {"prob_ckd": 0.115, "label": "notckd", "model": "X"}

    monkeypatch.setattr(kd, "predict_one", predict_one)
    api_server.app.dependency_overrides[ai_router.require_research] = lambda: None
    try:
        c = TestClient(api_server.app)
        c.seen = seen
        yield c
    finally:
        api_server.app.dependency_overrides.pop(ai_router.require_research, None)


def test_impossible_values_are_named_with_their_range(o):
    r = o.post(URL, json={**FORM, "sc": -5, "hemo": 900})
    assert r.status_code == 422 and not o.seen
    assert r.json()["detail"] == (
        "Şu değerler olamaz: Kreatinin -5 (0,1–100 mg/dL arasında olmalı); Hemoglobin 900 (1–30 g/dL arasında olmalı). "
        "Değeri ve birimini kontrol edip yeniden değerlendirin."
    )
    r = o.post(URL, json={**FORM, "sc": -5}, headers={"X-PEMF-Dil": "en"})
    assert r.json()["detail"] == (
        "These values are not possible: Creatinine -5 (must be 0.1–100 mg/dL). Check the value and its unit, then evaluate again."
    )


def test_letters_in_a_number_box_are_refused_not_skipped(o):
    r = o.post(URL, json={**FORM, "bu": "abc"})
    assert r.status_code == 422 and not o.seen
    assert "Üre 'abc' sayı değil (1–500 mg/dL arasında olmalı)" in r.json()["detail"]


def test_a_decimal_comma_is_a_number_and_an_empty_box_stays_empty(o):
    r = o.post(URL, json={**FORM, "sc": "1,2", "pot": "", "sod": "NA"})
    assert r.status_code == 200, r.text
    assert o.seen[0]["sc"] == 1.2
    assert set(r.json()["entered_values"]) == set(FORM)


@pytest.mark.parametrize(
    "field", ["age", "bp", "sg", "al", "su", "bgr", "bu", "sc", "sod", "pot", "hemo", "pcv", "wc", "rc"]
)
def test_every_number_box_has_a_range_with_open_edges(o, field):
    from pemf_backend.ai.klinik_asgari import CKD_SAYISAL

    low, high = CKD_SAYISAL[field]
    for v in (low, high):
        assert o.post(URL, json={**FORM, field: v}).status_code == 200, (field, v)
    for v in (low - 0.01 - abs(low) * 0.01, high * 1.01 + 0.01, "nan-", float(high) * 1e300):
        assert o.post(URL, json={**FORM, field: v}).status_code == 422, (field, v)


def test_the_ranges_cover_the_values_the_model_was_trained_on():
    """UCI-CKD eğitim aralığı içeride kalır; yalnız veri kümesinin bilinen yazım hataları (sodyum 4,5; potasyum 39 / 47) dışarıda."""
    from pemf_backend.ai.klinik_asgari import CKD_SAYISAL

    trained = {
        "age": (2, 90), "bp": (50, 180), "sg": (1.005, 1.025), "al": (0, 5), "su": (0, 5), "bgr": (22, 490), "bu": (1.5, 391),
        "sc": (0.4, 76), "sod": (104, 163), "pot": (2.5, 7.6), "hemo": (3.1, 17.8), "pcv": (9, 54), "wc": (2200, 26400), "rc": (2.1, 8),
    }  # fmt: skip
    assert set(trained) == set(CKD_SAYISAL)
    for k, (low, high) in trained.items():
        assert CKD_SAYISAL[k][0] <= low and high <= CKD_SAYISAL[k][1], k


def test_the_remote_service_answer_carries_the_values_too(o, monkeypatch):
    from pemf_backend.api import ai_router

    answers = [{"status": "success", "label": "ckd"}, "ham metin"]

    async def delegate(name, payload):
        assert name == "kidney_disease" and payload["sc"] == 1.2
        return answers.pop(0)

    monkeypatch.setattr(ai_router, "ai_service_enabled", lambda: True)
    monkeypatch.setattr(ai_router, "delegate_json", delegate)
    r = o.post(URL, json=FORM)
    assert r.json() == {"status": "success", "label": "ckd", "entered_values": {**FORM}}
    assert o.post(URL, json=FORM).json() == "ham metin"


def test_the_pdf_lists_the_entered_values():
    from pemf_backend.reports.ai_rapor_ogeleri import analiz_pdf_ogeleri

    values = {"htn": "yes", "sc": 1.25, "wc": 8000, "rbc": "tuhaf", "bilinmeyen": 3}
    items = analiz_pdf_ogeleri(
        {"module_id": "kidney_disease", "result_detail": {"label": "ckd", "entered_values": values}}
    )
    lines = next(i["satirlar"] for i in items if i["etiket"] == "Girilen değerler")
    assert lines == [
        "Kreatinin: 1,25 mg/dL",
        "Beyaz küre: 8000 /µL",
        "Kırmızı küre (idrar): tuhaf",
        "Hipertansiyon: Evet",
    ]


def test_every_field_and_option_of_the_form_has_a_name_in_both_languages():
    from pemf_backend.ai import ai_kapi_metni as km
    from pemf_backend.ai.klinik_asgari import CKD_KATEGORIK, CKD_SAYISAL, CKD_TOPLAM_ALAN

    assert (
        set(km.BOBREK_ALANLARI) == set(CKD_SAYISAL) | set(CKD_KATEGORIK) and len(km.BOBREK_ALANLARI) == CKD_TOPLAM_ALAN
    )
    for options in CKD_KATEGORIK.values():
        for v in options:
            full = {k: v for k in CKD_KATEGORIK}
            for lang in ("tr", "en"):
                assert all("ai.bobrek" not in s for s in km.bobrek_degerleri(full, lang))


def test_the_plain_message_of_the_shared_gate_names_the_box():
    """GPU servisi katalog taşımaz: kapının kendi iletisi de kutuyu ve aralığı söyler."""
    from pemf_backend.ai.klinik_asgari import AsgariGirdiYok, ckd_kapisi

    with pytest.raises(AsgariGirdiYok) as e:
        ckd_kapisi({**FORM, "sc": -5, "bu": "abc"})
    assert str(e.value.user_message()) == (
        "Şu değerler olamaz: bu 'abc' sayı değil (1–500 olmalı); sc '-5' (0.1–100 olmalı). Düzeltip yeniden değerlendirin."
    )

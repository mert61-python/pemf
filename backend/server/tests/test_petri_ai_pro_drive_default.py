# -*- coding: utf-8 -*-
"""Y805 (sahip 30-12, 2.4.5 #55): petri AI Pro sürüşü yeni kurulumda da AÇIK; `PEMF_PETRI_AIPRO_SURUS` kapatma bayrağı oldu.

🔴 Yeni kurulumda bayrak yok / "0" idi: petri önerisi 409 "tezgâh doğrulaması bekliyor" ile dönüyor, kart «Deneysel» yazıyordu.
SÖZLEŞME (kedi bayrağı Y764 ile AYNI): verilmemişse (yok / boş) ürün varsayılanı (açık) · `1|true|yes|on` açar · başka her değer kapatır.
Açık varsayılanda korumalar AYNEN: kabin kalibrasyonu, operatör onayı. Kapalı kol: test_ai_pro_research_flag.py."""

from __future__ import annotations

import pytest
from fastapi import HTTPException

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import kok

FLAG = "PEMF_PETRI_AIPRO_SURUS"
ON = ["1", "true", "yes", "on", " ON "]
OFF = ["0", "false", "no", "off", "kapali", "2", "evet"]


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    monkeypatch.delenv(FLAG, raising=False)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            yield ns
    finally:
        ns.c.post("/api/ai/pro/stop")
        ns.geri()


@pytest.mark.parametrize("default", [True, False])
def test_CRITICAL_flag_truth_table_for_both_defaults(monkeypatch, default):
    from pemf_backend.api import ai_router as air

    monkeypatch.setattr(air, "ARASTIRMA_AIPRO_VARSAYILAN_ACIK", default)
    monkeypatch.delenv(FLAG, raising=False)
    assert air._arastirma_aipro_acik() is default
    for value in ("", "  "):
        monkeypatch.setenv(FLAG, value)
        assert air._arastirma_aipro_acik() is default, repr(value)
    for value in ON:
        monkeypatch.setenv(FLAG, value)
        assert air._arastirma_aipro_acik() is True, repr(value)
    for value in OFF:
        monkeypatch.setenv(FLAG, value)
        assert air._arastirma_aipro_acik() is False, repr(value)


def test_CRITICAL_shipped_default_is_open_and_the_service_profile_writes_no_value():
    """MUTASYON: sabiti kapatın ya da `device.env`e değer yazın → KIRMIZI (yeni kurulumda petri sessizce kapanır)."""
    from pemf_backend.api import ai_router as air

    assert air.ARASTIRMA_AIPRO_VARSAYILAN_ACIK is True
    profile = (kok() / "infra" / "deploy" / "device.env").read_text(encoding="utf-8").splitlines()
    assert [s for s in profile if s.startswith(f"{FLAG}=")] == [] and f"# {FLAG}=0" in profile


OLD_FLAG = "PEMF_ARASTIRMA_AIPRO"


def test_CRITICAL_zero_left_in_an_old_service_environment_does_not_keep_petri_closed(o, monkeypatch):
    """2.4.5 (INC-Y): 2.4.4'ün servis kurulumu ürün varsayılanı olan `0`ı servisin ortamına yazdı ve güncelleme o ortamı yenilemez; 2.4.4 başlatıcısı
    da aynı `0`ı gönderir. İkisi de kimsenin kararı değildir. Kapatmak isteyenin yeni adı yazdığı değer ise eski ad ne derse desin geçerlidir."""
    from pemf_backend.api import ai_router as air

    monkeypatch.setenv(OLD_FLAG, "0")
    air._arastirma_aipro_kapisi(air.ai_pro_hedef.SAGLAYICILAR["petri"])  # 409 YOK
    assert o.c.get("/api/ai/pro/status").json()["arastirmaAiProAcik"] is True
    monkeypatch.setenv(OLD_FLAG, "1")
    monkeypatch.setenv(FLAG, "0")
    assert o.c.get("/api/ai/pro/status").json()["arastirmaAiProAcik"] is False


def test_CRITICAL_new_install_offers_petri_and_says_so(o):
    from pemf_backend.api import ai_router as air

    air._arastirma_aipro_kapisi(air.ai_pro_hedef.SAGLAYICILAR["petri"])  # 409 YOK
    assert o.c.get("/api/ai/pro/status").json()["arastirmaAiProAcik"] is True
    blok = o.c.get("/api/ai/hazirlik").json()["arastirmaAiPro"]
    assert blok["acik"] is True and blok["neden"] == ""


def test_CRITICAL_open_by_default_keeps_the_calibration_gate(o, monkeypatch):
    """Açılan yalnız bayrak: kabin kalibrasyonu yoksa petri önerisi yine 409 — nedeni bayrak DEĞİL, kalibrasyon."""
    from pemf_backend.api import ai_router as air

    monkeypatch.setattr(air.ai_pro_hedef, "duzlem_surus_engeli", lambda s: "kalibrasyon_yok")
    r = o.c.post("/api/ai/pro/propose", json={"organ_id": 0, "duration_minutes": 5, "model": "petri"})
    assert r.status_code == 409
    assert r.json()["detail"] == air.ai_pro_hedef.kapi_metni("kalibrasyon_yok")


def test_CRITICAL_open_by_default_still_needs_an_APPROVED_seal(o):
    from pemf_backend.ai import ai_approval

    rec = ai_approval.create("ai_pro", {"organ_id": 10, "duration_minutes": 5, "model": "petri"})
    r = o.c.post("/api/ai/pro/start", json={"proposal_id": rec["id"]})
    assert r.status_code >= 400 and not ap.calisan(o), f"operatör onayı olmadan başladı: {r.status_code} {r.text[:200]}"


def test_kill_switch_message_says_it_is_turned_off_here_not_experimental(monkeypatch):
    from pemf_backend.api import ai_router as air

    monkeypatch.setenv(FLAG, "0")
    with pytest.raises(HTTPException) as e:
        air._arastirma_aipro_kapisi(air.ai_pro_hedef.SAGLAYICILAR["petri"])
    assert e.value.status_code == 409
    text = e.value.detail.lower()
    assert "bu cihazda kapalı" in text and "tezgâh" not in text and "deneysel" not in text, e.value.detail

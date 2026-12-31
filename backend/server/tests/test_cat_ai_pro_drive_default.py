# -*- coding: utf-8 -*-
"""DS-01 (Y764, sahip 26-12): kedi AI Pro sürüşü 2.4.4'ten itibaren varsayılan AÇIK, kapatma bayrağı kaldı. Varsayılan TEK sabitte
(`ai_router.KEDI_AIPRO_SURUS_VARSAYILAN_ACIK`); taşıyıcılar (`device.env`, başlatıcı) kendiliğinden değer YAZMAZ, yalnız operatörünkini geçirir.

SÖZLEŞME: bayrak hiç verilmemişse (yok / boş) sabit geçerli · `1|true|yes|on` açar · `0|false|no|off` ve YAZIM HATASI kapatır
(kapatmak isteyen operatörün hatası bobini açık bırakmaz). Varsayılan AÇIKKEN güvenceler AYNEN: onaysız başlamaz, kapatma bayrağı
bütün zinciri kapatır, ACİL DURDUR sonrası kare sürmez. Kapalı kolun ayrıntısı: test_cat_ai_pro_kill_switch.py."""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import kok
from pemf_testkit.kd_calibration_helper import kd_gecerli_kalibrasyon  # noqa: F401 — kalibrasyon ön koşulu sağlanmış

FLAG = "PEMF_KEDI_AIPRO_SURUS"
ON = ["1", "true", "yes", "on", " ON "]
OFF = ["0", "false", "no", "off", "kapali", "2", "evet"]
D7 = [0.30, 0.31, 0.32, 0.33, 0.34, 0.35, 0.36]


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    monkeypatch.setattr(ns.air, "_predict_and_drive", lambda *a, **k: (list(D7), [0.0] * 7, 0.5))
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

    monkeypatch.setattr(air, "KEDI_AIPRO_SURUS_VARSAYILAN_ACIK", default)
    monkeypatch.delenv(FLAG, raising=False)
    assert air._kedi_aipro_surus_acik() is default
    for value in ("", "  "):
        monkeypatch.setenv(FLAG, value)
        assert air._kedi_aipro_surus_acik() is default, repr(value)
    for value in ON:
        monkeypatch.setenv(FLAG, value)
        assert air._kedi_aipro_surus_acik() is True, repr(value)
    for value in OFF:
        monkeypatch.setenv(FLAG, value)
        assert air._kedi_aipro_surus_acik() is False, repr(value)


def test_CRITICAL_shipped_default_is_open_and_no_carrier_writes_a_value():
    """Açık varsayılan yalnız sunucudadır. Servis profili ya da başlatıcı "0" yazarsa kedi sessizce kapalı kalır; "1" yazarsa geri alınmış
    2.4.3 sunucusunda (bayraksız KAPALI, kedi kaybında durma 10–14 sn) sürüş AÇILIR.
    MUTASYON: sabiti kapatın ya da taşıyıcılardan birine değer yazdırın → KIRMIZI."""
    from pemf_backend.api import ai_router as air

    assert air.KEDI_AIPRO_SURUS_VARSAYILAN_ACIK is True
    profile = (kok() / "infra" / "deploy" / "device.env").read_text(encoding="utf-8").splitlines()
    assert [s for s in profile if s.startswith(f"{FLAG}=")] == [] and f"# {FLAG}=0" in profile
    rust = (kok() / "launcher" / "core" / "src" / "install.rs").read_text(encoding="utf-8").replace("\r\n", "\n")
    assert f'pub const ENV_KEDI_AIPRO_SURUS: &str = "{FLAG}";' in rust
    assert (
        "    for ad in ENV_SAKLAMA.into_iter().chain([ENV_KEDI_AIPRO_SURUS, ENV_PETRI_AIPRO_SURUS]) {\n        if let Some(v) = getenv(ad) {"
        in rust
    )
    for name in ("ENV_KEDI_AIPRO_SURUS", "ENV_PETRI_AIPRO_SURUS"):  # petri (Y805) aynı kuralda
        assert f"{name}.to_string()" not in rust, f"başlatıcı {name} bayrağına varsayılan yazıyor"


def test_CRITICAL_open_by_default_drives_only_an_APPROVED_session(o):
    from pemf_backend.ai import ai_approval

    rec = ai_approval.create("ai_pro", {"organ_id": 2, "duration_minutes": 5, "model": "kedi"})
    r = o.c.post("/api/ai/pro/start", json={"proposal_id": rec["id"]})
    assert r.status_code >= 400 and not ap.calisan(o), f"operatör onayı olmadan başladı: {r.status_code} {r.text[:200]}"
    _pid, r = ap.onayli_baslat(o, organ=2)
    assert r.status_code == 200, r.text[:300]
    assert ap.kare(o).json().get("driven") is True and sorted(ap.calisan(o)) == list(range(1, 8))
    assert o.c.get("/api/ai/pro/status").json()["kediAiProSurusAcik"] is True


def test_CRITICAL_kill_switch_closes_the_whole_chain_when_open_by_default(o, monkeypatch):
    monkeypatch.setenv(FLAG, "0")
    _pid, r = ap.onayli_baslat(o, organ=2)
    assert r.status_code == 409 and not ap.calisan(o), r.text[:200]
    ap.muhurlu_seans_yaz(o.api, sure_dk=10, model="kedi")  # onayı bayrak kapanmadan önce alınmış seans
    n = ap.paket_sayisi(o)
    assert ap.kare(o).json().get("driven") is not True and not ap.surus_paketleri(o, n)
    assert o.c.get("/api/ai/pro/status").json()["kediAiProSurusAcik"] is False


def test_CRITICAL_emergency_stop_wins_when_open_by_default(o):
    _pid, r = ap.onayli_baslat(o, organ=2)
    assert r.status_code == 200 and ap.kare(o).json().get("driven") is True
    o.api._emergency_stop_all("manual")
    n = ap.paket_sayisi(o)
    assert ap.kare(o).json().get("driven") is not True and not ap.surus_paketleri(o, n) and ap.calisan(o) == []

# -*- coding: utf-8 -*-
"""2.4.5 #53 / #57 / #11: hazırlık KİMİN için yapıldıysa yalnız onun onayına gider; hedef modelde yoksa nedeni söylenir.

🔴 Hasta / profil değişince sunucudaki hazırlık geçerli kalıyordu: "hasta seçilmedi" ya da başka hastayla ölçülen konumdan 120 sn içinde yeni
hastaya öneri ve onay alınabiliyordu; sürmekte olan ölçüm yeni hazırlığa "bulundu" yazıyordu. ÖLÇÜT: `/propose`, `/approve`, `/start` 409 +
makine kodu (onay TÜKETİLMEZ); hiçbir kimlik göndermeyen eski arayüz ve telefon karesi (`/frame`) bugünkü gibi."""

from __future__ import annotations

import threading
import time
import types

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap

MIA = {"patient_id": "hasta-1", "patient_name": "Mia", "client_mode": "veterinarian"}
TOM = {"patient_id": "hasta-2", "patient_name": "Tom", "client_mode": "veterinarian"}
NONE_CHOSEN = {"patient_id": "", "patient_name": "", "client_mode": "veterinarian"}
RESEARCH = {**MIA, "client_mode": "researcher"}
FRAME = np.zeros((8, 8, 3), np.uint8)
TR = {"X-PEMF-Dil": "tr"}
TUNNEL = {**TR, "cf-ray": "x", "x-forwarded-for": "203.0.113.9"}


@pytest.fixture
def o(monkeypatch, tmp_path):
    ns = ap.kur(monkeypatch, tmp_path)
    air = ns.air
    ns.real_loop = air._ai_hazirlik_loop
    monkeypatch.setattr(air, "_ai_hazirlik_loop", lambda *_: None)
    for name in ("_ai_hazirlik_active", "_ai_hazirlik_thread", "_ai_hazirlik_started_at"):
        monkeypatch.setattr(air, name, getattr(air, name))
    monkeypatch.setattr(air, "_ai_hazirlik_active", False)
    monkeypatch.setattr(air.cabin_camera, "secili_kamera", lambda: {"index": 0})
    monkeypatch.setattr(air, "_saglayici_engeli", lambda s: ("", ""))
    monkeypatch.setattr(air.ai_pro_hedef, "odak_destekli", lambda s: False)
    monkeypatch.setattr(air.ai_pro_hedef, "surus_kipi_engeli", lambda odak: "")
    try:
        yield ns
    finally:
        ns.geri()


def prepare(o, identity=None, organ=2, model="kedi", headers=TR):
    r = o.c.post(
        "/api/ai/pro/hazirlik/baslat", json={"organ_id": organ, "model": model, **(identity or {})}, headers=headers
    )
    assert r.status_code == 200, r.text
    return r.json()


def found(o, organ=2, model="kedi", **more):
    """Hazırlık döngüsü hedefi buldu."""
    with o.air._ai_cache_lock:
        o.air._ai_organ_cache.update(
            x_mm=1.0, y_mm=2.0, z_mm=3.0, reliability=0.9, localized=True, kedi_var=True, at=time.time(),
            organ_id=organ, model=model, **more,
        )  # fmt: skip


def propose(o, identity, headers=TR):
    return o.c.post("/api/ai/pro/propose", json={"organ_id": 2, "duration_minutes": 5, **identity}, headers=headers)


def approve(o, pid):
    return o.c.post("/api/ai/pro/approve", json={"proposal_id": pid, "operator_email": "a@b.c"}, headers=TR)


def start(o, pid):
    return o.c.post("/api/ai/pro/start", json={"proposal_id": pid}, headers=TR)


def refusal(r):
    return r.status_code, r.headers.get("X-PEMF-Neden")


@pytest.mark.parametrize(
    "prepared, asked, code",
    [
        (MIA, TOM, "hazirlik_baska_hasta"),
        (NONE_CHOSEN, MIA, "hazirlik_baska_hasta"),
        (MIA, NONE_CHOSEN, "hazirlik_baska_hasta"),
        ({**NONE_CHOSEN, "patient_name": "Örnek A"}, {**NONE_CHOSEN, "patient_name": "Örnek B"}, "hazirlik_baska_hasta"),
        (MIA, RESEARCH, "hazirlik_baska_profil"),
        ({"client_mode": "researcher"}, MIA, "hazirlik_baska_profil"),
    ],
)  # fmt: skip
def test_CRITICAL_another_patients_preparation_gives_no_proposal(o, prepared, asked, code):
    prepare(o, prepared)
    found(o)
    r = propose(o, asked)
    assert refusal(r) == (409, code), r.text
    assert "yeniden başlatın" in r.json()["detail"]


@pytest.mark.parametrize(
    "prepared, asked",
    [
        (MIA, MIA),
        (MIA, {**MIA, "patient_name": "Mia (yeni ad)"}),  # aynı kimlik: ad sonradan düzeltilmiş olabilir
        (NONE_CHOSEN, NONE_CHOSEN),
        (None, MIA),  # eski arayüz: kimlik göndermez → denetim yok
        ({"client_mode": "veterinarian"}, MIA),  # yalnız profil bilindi
        ({"patient_id": "hasta-1"}, RESEARCH),  # yalnız hasta bilindi
    ],
)
def test_the_same_or_an_unknown_identity_goes_on(o, prepared, asked):
    prepare(o, prepared)
    found(o)
    r = propose(o, asked)
    assert r.status_code == 200, r.text


def test_CRITICAL_a_proposal_cannot_be_approved_after_the_preparation_moved_to_another_patient(o):
    prepare(o, MIA)
    found(o)
    pid = propose(o, MIA).json()["proposalId"]
    prepare(o, TOM)
    assert refusal(approve(o, pid)) == (409, "hazirlik_baska_hasta")
    prepare(o, MIA)
    assert approve(o, pid).status_code == 200


def test_CRITICAL_an_approved_seal_does_not_start_on_another_patient_and_is_not_used_up(o):
    prepare(o, MIA)
    found(o)
    pid = propose(o, MIA).json()["proposalId"]
    assert approve(o, pid).status_code == 200
    prepare(o, {**MIA, "client_mode": "researcher"})
    assert refusal(start(o, pid)) == (409, "hazirlik_baska_profil")
    prepare(o, TOM)
    assert refusal(start(o, pid)) == (409, "hazirlik_baska_hasta")
    assert o.air._ai_loop_active is False and not o.api._active_session.get("is_active")
    prepare(o, MIA)
    r = start(o, pid)  # onay yanmadı: aynı hastaya dönünce aynı onayla başlar
    assert r.status_code == 200, r.text


def test_the_phone_frame_has_no_preparation_identity(o):
    """Telefonun ölçümü masaüstündeki eski hazırlığın hastasına bağlanmaz (telefonda hazırlık ucu yok)."""
    prepare(o, MIA)
    o.air._ai_hazirlik_active = False
    o.air._ai_relocalize = True
    r = o.c.post("/api/ai/ai_pro/frame", data={"image_base64": "x"}, headers=TR)
    assert r.status_code == 200, r.text
    assert o.air._ai_organ_cache["localized"] is True and o.air._ai_organ_cache["hazirlik_kimligi"] is None
    assert propose(o, TOM).status_code == 200


def test_the_status_tells_whose_preview_is_running(o):
    get = lambda **k: o.c.get("/api/ai/pro/status", **k).json()["hazirlikKimligi"]  # noqa: E731
    assert get() is None
    prepare(o, MIA)
    o.air._ai_hazirlik_active = True
    assert get() == {"patient_id": "hasta-1", "client_mode": "veterinarian"}  # ad verilmez: uç girişsiz okunur
    assert get(headers=TUNNEL) is None
    assert o.air.ai_pro_status()["hazirlikKimligi"] == {"patient_id": "hasta-1", "client_mode": "veterinarian"}
    o.air._ai_hazirlik_active = False
    assert get() is None
    prepare(o)
    o.air._ai_hazirlik_active = True
    assert get() is None


def test_a_remote_request_without_a_login_is_not_tied_to_a_patient(o):
    """S-A1.1: `/propose` kimliksiz uzak isteğin hastasını düşürür — hazırlık da aynısını yapar, ikisi eşleşir."""
    prepare(o, MIA, headers=TUNNEL)
    assert o.air._ai_organ_cache["hazirlik_kimligi"]["patient_id"] == ""
    found(o)
    assert propose(o, MIA, headers=TUNNEL).status_code == 200
    assert refusal(propose(o, MIA)) == (409, "hazirlik_baska_hasta")


@pytest.mark.parametrize(
    "again, model, kept",
    [
        (MIA, "kedi", True),
        (TOM, "kedi", False),
        (RESEARCH, "kedi", False),
        (None, "kedi", False),
        (MIA, "fantom", False),
    ],
)
def test_candidates_stay_only_for_the_same_preparation(o, again, model, kept):
    prepare(o, MIA)
    found(o, targets=[{"id": 1}])
    prepare(o, again, organ=0, model=model)
    assert o.c.get("/api/ai/pro/status").json()["targets"] == ([{"id": 1}] if kept else [])


def test_a_target_that_is_not_in_the_model_is_said(o):
    r = prepare(o, organ=2)
    assert r["organId"] == 2 and "neden" not in r and "uyari" not in r
    r = prepare(o, organ=99)
    assert (r["organId"], r["neden"]) == (o.air._ai_organ_id, "hedef_uymuyor")
    assert r["organId"] in o.air.ai_pro_hedef.SAGLAYICILAR["kedi"].hedef_idleri()
    assert "99" in r["uyari"] and "Kedi Organ" in r["uyari"]
    o.air._ai_hazirlik_active = True  # önizleme sürerken de söylenir
    assert prepare(o, organ=99)["neden"] == "hedef_uymuyor"
    bad = o.c.post("/api/ai/pro/propose", json={"organ_id": 99}, headers=TR)
    assert refusal(bad) == (422, "hedef_uymuyor")
    o.air._ai_hazirlik_active = False
    assert refusal(o.c.post("/api/ai/pro/organ", json={"organ_id": 99}, headers=TR)) == (422, "hedef_uymuyor")


def test_a_sealed_target_that_is_not_in_the_model_does_not_start(o):
    from pemf_backend.ai import ai_approval

    pid = ai_approval.create("ai_pro", {"organ_id": 99, "duration_minutes": 5, "model": "kedi"})["id"]
    ai_approval.approve(pid, "a@b.c")
    assert refusal(start(o, pid)) == (422, "hedef_uymuyor")


def test_CRITICAL_a_measurement_begun_for_the_previous_patient_is_dropped(o, monkeypatch):
    """Sıra testi: ölçüm Mia için başladı, sürerken Tom'un hazırlığı geldi → sonuç Tom'un önizlemesine "bulundu" yazılmaz, yeniden ölçülür."""
    air = o.air
    camera = types.SimpleNamespace(isOpened=lambda: True, read=lambda: (True, FRAME), release=lambda: None)
    monkeypatch.setattr(air, "_ai_hazirlik_loop", o.real_loop)
    monkeypatch.setattr(air.cabin_camera, "kamera_ac", lambda cv: (camera, 0))
    monkeypatch.setattr(air.cabin_camera, "KararlilikIzci", lambda **k: types.SimpleNamespace(kare=lambda f: True))
    monkeypatch.setattr(air, "_hazirlik_isaret_denetimi", lambda *a: False)
    monkeypatch.setattr(air.ai_pro_hedef.SAGLAYICILAR["kedi"], "yukle", lambda: None, raising=False)
    inside, release, calls = threading.Event(), threading.Event(), []

    def localize(frame, oid, quality, **k):
        c = air._ai_organ_cache
        calls.append((oid, (c.get("hazirlik_kimligi") or {}).get("patient_id"), c["localized"]))
        if len(calls) == 1:
            inside.set()
            assert release.wait(10)
            return (True, 1.0, 1.0, 1.0, 0.9, None, True)
        air._ai_hazirlik_active = False  # ikinci ölçüm yeter
        return (True, 7.0, 7.0, 7.0, 0.9, None, True)

    monkeypatch.setattr(air, "_localize_organ_kalite_kapili", localize)
    prepare(o, MIA)
    thread = air._ai_hazirlik_thread
    try:
        assert inside.wait(10)
        prepare(o, TOM)
    finally:
        release.set()
    thread.join(10)
    air._ai_hazirlik_active = False
    assert not thread.is_alive()
    assert calls[:2] == [(2, "hasta-1", False), (2, "hasta-2", False)], "Mia'nın ölçümü Tom'a yazıldı"
    c = air._ai_organ_cache
    assert (c["x_mm"], c["hazirlik_kimligi"]["patient_id"]) == (7.0, "hasta-2")

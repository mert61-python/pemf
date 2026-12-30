# -*- coding: utf-8 -*-
"""2.4.5 #13 / #14 / #33: hazırlığın aşaması doğru söylenir — aranıyor / ölçülüyor / bulundu.

🔴 (13) yeni hazırlığın ilk saniyelerinde önceki hazırlığın kuyusu ("Kuyu C4"), konumu ve çizimi dönüyordu; (14) boş kabinde "Petri plakası
görünüyor" (plaka ölçüsü tutmayan bölge, kapıdan dönen sonuç "görüldü" sayılıyordu); (33) hiçbir şey görülmemişken "Konum ölçülüyor".
ÖLÇÜT: `subjectDetected` yalnız o ölçümde DOĞRULANAN özne için True; `evre` durum, canlı kare ve telefon karesinde aynı kuraldan. Sürme kapısı
ve `localized` DEĞİŞMEZ."""

from __future__ import annotations

import types

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.petri_plate_rig import plaka_adaylari

FRAME = np.zeros((8, 8, 3), np.uint8)
MOVED = "kamera_oynamis: sabit sahne 30 px kaymis (esik 12)"


def provider(cls_name="PetriSaglayici", targets=(), kosulsuz=False, **result):
    """Gerçek `localize` + kapı; sahte olan yalnız CV hattının sonucu."""
    from pemf_backend.ai import ai_pro_target as hedef

    r = {
        "success": True, "error": "", "method": "sabit_duzlem", "mm_per_px": 0.5, "warnings": [], "pemf_valid": True,
        "reliable": True, "coord_frame": "cabin_plane", "layout": {}, **result,
    }  # fmt: skip
    line = types.SimpleNamespace(process_image=lambda frame: (types.SimpleNamespace(**r), {}))

    class P(getattr(hedef, cls_name)):
        _onbellek = lambda self: {}  # noqa: E731
        _pipeline_kur = lambda self, cache: line  # noqa: E731
        _overlay = lambda self, *a: None  # noqa: E731
        _adaylar = lambda self, result: [dict(a) for a in targets]  # noqa: E731

    p = P()
    p.kosulsuz = kosulsuz
    return p


FAILED = {"success": False, "pemf_valid": False}


@pytest.mark.parametrize(
    "case, seen",
    [
        (dict(error="plate_not_found", **FAILED), False),
        (dict(error="plate_geometry", plate={"geometri": None}, **FAILED), False),  # GK6 B4: boş kabin / kabinde kedi
        (dict(error="not_a_petri_plate", **FAILED), False),
        (dict(error="plate_wells_below_score", **FAILED), True),  # plaka bulundu, kuyuları seçilemedi
        (dict(targets=plaka_adaylari()), True),
        (dict(targets=plaka_adaylari(), warnings=[MOVED]), True),  # plaka görülüyor, kapı başka nedenle kesiyor
        (dict(targets=plaka_adaylari(), kosulsuz=True), True),
        (dict(targets=plaka_adaylari(), kosulsuz=True, warnings=[MOVED]), True),
        (dict(targets=plaka_adaylari()[:2], kosulsuz=True), False),  # iki bobin halkası "kuyu" sanıldı
        (dict(targets=[], kosulsuz=True, warnings=[MOVED]), False),
        (dict(targets=[*plaka_adaylari()[:2], {**plaka_adaylari()[8], "z": 90.0}], kosulsuz=True, warnings=[MOVED]), False),
        (dict(cls_name="FantomSaglayici", error="tumor_cluster_not_found", **FAILED), False),
        (dict(cls_name="FantomSaglayici", error="fantom_boyu_farkli: kontur 60 mm", **FAILED), False),
        (dict(cls_name="FantomSaglayici", warnings=["fantom_ayari_yok: kalinlik girilmedi"], pemf_valid=False), False),
        (dict(cls_name="FantomSaglayici", error="no_tumor_in_phantom", **FAILED), True),
    ],
)  # fmt: skip
def test_CRITICAL_the_subject_is_seen_only_when_verified_in_that_frame(case, seen):
    p = provider(**case)
    assert p.localize(FRAME, 0)[6] is seen


@pytest.mark.parametrize(
    "case, words",
    [
        (dict(error="plate_geometry", **FAILED), "Plaka bulunamadı ya da doğrulanamadı"),
        (dict(error="plate_not_found", **FAILED), "kadrajda petri plakası"),
        (dict(cls_name="FantomSaglayici", error="fantom_boyu_farkli: kontur 60 mm", **FAILED), "antom"),
        (dict(targets=[], kosulsuz=True, warnings=[MOVED]), "laka"),
    ],
)
def test_the_refusal_still_says_the_real_reason_when_the_subject_is_not_seen(case, words):
    from pemf_backend.ai import ai_pro_target as hedef

    p = provider(**case)
    hint = p.ipucu(p.localize(FRAME, 0)[6], "Kuyu (otomatik)")
    assert words.lower() in hint.lower(), hint
    if case.get("error", "").startswith("fantom_boyu"):
        assert hint == hedef.kapi_metni("fantom_boyu_farkli")


OLD = {
    "x_mm": 11.0, "y_mm": 12.0, "z_mm": 13.0, "reliability": 0.9, "localized": True, "kedi_var": True, "method": "sabit_duzlem",
    "target_label": "Kuyu C4", "secili_id": 9, "mm_per_px": 0.5, "guven_dokumu": {"a": 1}, "overlay_bgr": FRAME, "model": "petri",
}  # fmt: skip


@pytest.fixture
def o(monkeypatch, tmp_path):
    ns = ap.kur(monkeypatch, tmp_path)
    monkeypatch.setattr(ns.air, "_ai_hazirlik_loop", lambda *_: None)
    monkeypatch.setattr(ns.air, "_ai_hazirlik_active", False)
    monkeypatch.setattr(ns.air.cabin_camera, "secili_kamera", lambda: {"index": 0})
    try:
        yield ns
    finally:
        ns.geri()


def status(o):
    return o.c.get("/api/ai/pro/status").json()


def test_CRITICAL_a_new_preparation_does_not_show_the_previous_target(o):
    o.air._ai_organ_cache.update(OLD)
    r = o.c.post("/api/ai/pro/hazirlik/baslat", json={"organ_id": 0, "model": "petri"})
    assert r.status_code == 200, r.text
    s = status(o)
    assert (s["targetLabel"], s["method"], s["subjectDetected"], s["catDetected"]) == ("", "", False, False)
    assert (s["mmPerPx"], s["reliability"], s["guvenDokumu"], s["evre"]) == (None, 0.0, None, "araniyor")
    c = o.air._ai_organ_cache
    assert (c["x_mm"], c["y_mm"], c["z_mm"], c["overlay_bgr"], c.get("secili_id")) == (0.0, 0.0, 0.0, None, None)


def test_the_stage_follows_the_measurement(o):
    assert status(o)["evre"] is None  # hazırlık da seans da yok
    c = o.air._ai_organ_cache
    o.air._ai_hazirlik_active = True
    for seen, found, stage in (
        (False, False, "araniyor"),
        (True, False, "olculuyor"),
        (True, True, "bulundu"),
        (False, False, "araniyor"),
    ):
        c.update(kedi_var=seen, localized=found)
        s = status(o)
        assert (s["evre"], s["localized"], s["subjectDetected"]) == (stage, found, seen)
    o.air._ai_hazirlik_active = False
    o.air._ai_loop_active = True
    assert status(o)["evre"] == "araniyor"
    o.air._ai_loop_active = False
    ap.muhurlu_seans_yaz(o.api)  # telefon seansı: sunucu döngüsü yok
    assert status(o)["evre"] == "araniyor"


@pytest.mark.parametrize("found, seen, stage", [(1, 1, "bulundu"), (0, 1, "olculuyor"), (0, 0, "araniyor")])
def test_the_phone_frame_tells_the_same_stage(o, monkeypatch, found, seen, stage):
    monkeypatch.setattr(o.air, "_localize_organ", lambda f, i: (bool(found), 1.0, 1.0, 1.0, 0.9, None, bool(seen)))
    o.air._ai_relocalize = True
    r = o.c.post("/api/ai/ai_pro/frame", data={"image_base64": "x", "client_id": "a"})
    assert r.status_code == 200, r.text
    assert (r.json()["evre"], r.json()["detected"]) == (stage, bool(found))
    ap.muhurlu_seans_yaz(o.api)
    monkeypatch.setattr(o.air, "_ai_owner_client", "a")
    r = o.c.post("/api/ai/ai_pro/frame", data={"image_base64": "x", "client_id": "b"}).json()
    assert (r["foreignViewer"], r["evre"]) == (True, None)  # izleyicinin karesi ölçülmedi


def test_the_live_preview_frame_carries_the_stage(monkeypatch, tmp_path):
    ns = ap.kur(monkeypatch, tmp_path)
    air = ns.air
    camera = types.SimpleNamespace(isOpened=lambda: True, read=lambda: (True, FRAME), release=lambda: None)
    monkeypatch.setattr(air.cabin_camera, "kamera_ac", lambda cv: (camera, 0))
    monkeypatch.setattr(air.cabin_camera, "KararlilikIzci", lambda **k: types.SimpleNamespace(kare=lambda f: True))
    monkeypatch.setattr(air, "_hazirlik_isaret_denetimi", lambda *a: False)
    monkeypatch.setattr(air, "_kalite_karari", lambda f: None)
    monkeypatch.setattr(air, "_localize_organ", lambda f, i: (False, 0.0, 0.0, 0.0, 0.0, None, True))
    monkeypatch.setattr(air.ai_pro_hedef.SAGLAYICILAR["kedi"], "yukle", lambda: None, raising=False)
    monkeypatch.setattr(air, "_ai_hedef_modeli", "kedi")
    monkeypatch.setattr(air, "_ai_relocalize", True)
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", None)

    def stop_after_first(message):
        ns.ws.append(message)
        air._ai_hazirlik_active = False

    monkeypatch.setattr(ns.api, "_ws_broadcast_sync", stop_after_first)
    try:
        air._ai_hazirlik_loop()
        assert [m["data"]["evre"] for m in ns.ws if m.get("type") == "ai_vision"] == ["olculuyor"]
    finally:
        ns.geri()

# -*- coding: utf-8 -*-
"""2.4.5 #B22: yeni hazırlık, ilk kendi ölçümüne dek önceki hazırlığın konum yöntemini / hedef adını / ölçeğini geri vermez.

🔴 `/hazirlik/baslat` önbelleği temizliyordu ama sağlayıcının SON ölçüm bilgisi duruyordu: ilk kare karanlıksa (ölçülmez) önbellek o eski
bilgiyle dolduruluyor, `/status` önceki plakanın yöntemini söylüyordu. ÖLÇÜT: karanlık ilk karede yöntem boş; önceki hazırlığın yarıda kalan
ölçümü de onu geri getirmez."""

from __future__ import annotations

import time

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap

OLD = {
    "method": "plate_grid",
    "mm_per_px": 0.4,
    "target_label": "Kuyu C4",
    "secili_id": 7,
    "targets": [{"id": 7}],
    "pemf_kapisi": {"surulebilir": False, "nedenler": ["kamera_oynamis"], "eylem": "Eski neden"},
}
FRAME = np.full((8, 8, 3), 120, np.uint8)
BLANK = {"method": "", "mmPerPx": None, "targets": []}


class _Camera:
    def isOpened(self):
        return True

    def get(self, _prop):
        return 0.0

    def set(self, _prop, _value):
        return True

    def read(self):
        return True, FRAME

    def release(self):
        pass


@pytest.fixture
def o(monkeypatch, tmp_path):
    ns = ap.kur(monkeypatch, tmp_path)
    air = ns.air
    ns.real_loop = air._ai_hazirlik_loop
    monkeypatch.setattr(air, "_ai_hazirlik_loop", lambda *_: None)
    for name, value in {
        "_ai_hazirlik_active": False, "_ai_hazirlik_thread": None, "_ai_hazirlik_started_at": 0.0,
        "_hazirlik_isaret_denetimi": lambda *_a: False, "_AI_HAZIRLIK_YAYIN_ARALIK_S": 1e12,
    }.items():  # fmt: skip
        monkeypatch.setattr(air, name, value)
    monkeypatch.setattr(air.cabin_camera, "kamera_ac", lambda _cv2: (_Camera(), 0))
    monkeypatch.setattr(air.cabin_camera, "secili_kamera", lambda: {"index": 0})
    monkeypatch.setattr(air.cabin_camera, "KARE_KARARLILIK_SN", 0.0)
    for s in air.ai_pro_hedef.SAGLAYICILAR.values():
        monkeypatch.setattr(type(s), "yukle", lambda self: None)
    try:
        yield ns
    finally:
        for s in air.ai_pro_hedef.SAGLAYICILAR.values():
            s.olcumu_unut()
        ns.geri()


def start_preparation(o, model):
    r = o.c.post("/api/ai/pro/hazirlik/baslat", json={"organ_id": 0, "model": model})
    assert r.status_code == 200, r.text


def run_loop(o, monkeypatch, quality, during=None):
    """Gerçek hazırlık döngüsü: `quality` sırasıyla karelerin kalite kararı; bitince döngü durur."""
    air, left = o.air, list(quality)

    def _quality(_frame):
        if len(left) == 1:
            air._ai_hazirlik_active = False
        air._ai_relocalize = True
        return left.pop(0)

    monkeypatch.setattr(air, "_kalite_karari", _quality)
    monkeypatch.setattr(air, "_kalite_dondu_mu", lambda _f: False)
    monkeypatch.setattr(air, "_localize_organ", during or (lambda *_a: pytest.fail("karanlık kare ölçüldü")))
    monkeypatch.setattr(air.time, "sleep", lambda _s: None)
    air._ai_hazirlik_active = True
    air._ai_hazirlik_started_at = time.monotonic()
    o.real_loop()


def status(o):
    s = o.c.get("/api/ai/pro/status").json()
    return {k: s[k] for k in BLANK}


@pytest.mark.parametrize("model", ["petri", "fantom"])
def test_CRITICAL_a_dark_first_frame_does_not_bring_back_the_last_preparation(o, monkeypatch, model):
    o.air.ai_pro_hedef.SAGLAYICILAR[model]._meta = dict(OLD)
    start_preparation(o, model)
    run_loop(o, monkeypatch, ["karanlik"])
    assert status(o) == BLANK
    assert (o.air._ai_organ_cache["target_label"], o.air._ai_organ_cache["secili_id"]) == ("", None)
    assert o.air._ai_organ_cache["kalite_engeli"] == "karanlik"


def test_CRITICAL_a_measurement_left_from_the_last_preparation_does_not_bring_it_back(o, monkeypatch):
    provider = o.air.ai_pro_hedef.SAGLAYICILAR["petri"]
    start_preparation(o, "petri")

    def _slow(_frame, _oid):
        start_preparation(o, "petri")  # ölçüm sürerken yeni hazırlık başladı …
        provider._meta = dict(OLD)  # … ve eski ölçüm sonradan bitti
        return True, 1.0, 2.0, 3.0, 0.9, None, True, None

    run_loop(o, monkeypatch, [None, "karanlik"], during=_slow)
    assert status(o) == BLANK and o.air._ai_organ_cache["localized"] is False


def test_the_cat_forgets_the_old_camera_reason_but_not_its_calibration(o):
    cat = o.air.ai_pro_hedef.SAGLAYICILAR["kedi"]
    cat._duzlem_engeli, cat._kabin_disi, cat._isaretten_kalibre = "kamera_oynamis", True, True
    start_preparation(o, "kedi")
    assert (cat._duzlem_engeli, cat._kabin_disi, cat._isaretten_kalibre) == (None, False, True)
    assert cat.kapi_engeli() == ("", "")
    cat._isaretten_kalibre = False


def test_a_dark_frame_in_the_same_preparation_keeps_the_known_method(o, monkeypatch):
    provider = o.air.ai_pro_hedef.SAGLAYICILAR["petri"]
    start_preparation(o, "petri")

    def _measured(_frame, _oid):
        provider._meta = dict(OLD)
        return True, 1.0, 2.0, 3.0, 0.9, None, True, None

    run_loop(o, monkeypatch, [None, "karanlik"], during=_measured)
    assert status(o)["method"] == "plate_grid"  # bu hazırlığın kendi ölçümü: rozet karanlık karede titremez

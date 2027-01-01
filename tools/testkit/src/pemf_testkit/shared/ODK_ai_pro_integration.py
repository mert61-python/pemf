# -*- coding: utf-8 -*-
"""`test_ODK_ai_pro_integration` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import os
import shutil

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import kok

KOK = str(kok())
ORNEK = os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_example.json")
P2, M2 = (200.0, 100.0), (-40.0, -140.0, 0.0)


class _Bolge:
    def __init__(self, px, mm, alan, r=10):
        self.centroid_px, self.centroid_cabin_mm = px, mm
        self.organ_id, self.area_px, self.bbox_px = 1, alan, (px[0] - r, px[1] - r, 2 * r, 2 * r)
        self.E_cancer, self.E_healthy, self.tumor_id = 0.9, 0.1, ""


class _Sonuc:
    def __init__(self, bolgeler):
        self.success, self.error, self.method, self.mm_per_px = True, None, "aruco_pnp", 0.0
        self.pemf_valid, self.reliable, self.warnings = True, True, []
        self.pemf_source, self.coord_frame, self.layout = "aruco", "cabin_aruco", {}
        self.tumor_regions = [_Bolge(p, m, a) for p, m, a in bolgeler]
        self.phantom_detection = {"primary": {"solidity": 0.9, "n_blue_inside": 5}}


class _Hat:
    sonuc = None

    def __init__(self, cfg, **kw):
        self.cfg, self._predictor, self.yolo = cfg, None, None

    def process_image(self, frame, achieved_B=None, duty_sum=None):
        return _Hat.sonuc, {}

    def render_panels(self, ctx, result, lang="tr", only=None):
        return {"07_combined": None}


class _Cfg:
    class phantom:  # noqa: N801
        achieved_B, duty_sum = 0.001, 2.4


class _Hoca:
    """Hocanın EM modeli — ODAK'ta SÜRÜŞ yolunda ÇAĞRILMAMALI."""

    def __init__(self):
        self.cagri = 0

    def predict(self, **k):
        self.cagri += 1
        return {**{f"D{i}": 0.45 for i in range(1, 8)}, **{f"P{i}": 0.0 for i in range(1, 8)}}


class _DogruModel:
    """Fizikle TAM tutan sahte ODAK modeli (tavan köşesi yönünde, istenen dozu zaman domeninde veren genlik)."""

    ozellik_ad = ["doz_mT"]

    def __init__(self, A, P_hedef_b):
        from pemf_ai.focus.field import ISARETLER

        self.A, self.MT = A, A.alan(np.asarray(P_hedef_b, float).reshape(-1, 3))
        B = np.linalg.norm(np.einsum("tij,vj->vti", self.MT, ISARETLER), axis=2).min(axis=1)
        self.u = ISARETLER[int(np.argmax(B))]
        self.kalibrasyon_kimligi = (
            A.kalibrasyon_kimlik
        )  # FT1: model eşlemesi kalibrasyon + frekansla (tablo kimliği ayrı)
        self.cagri = 0

    def ozellik(self, oz, M, doz_mT):
        return np.array([[doz_mT]])

    def tahmin(self, X):
        self.cagri += 1
        D = float(X[0, 0])
        lo, hi = 0.0, 1.0
        for _ in range(40):
            k = (lo + hi) / 2
            if self.A.td_tepe(self.MT, self.A.isaretli_duty(self.u * k)).min() < D:
                lo = k
            else:
                hi = k
        return (self.u * hi / D)[None, :]


def _kok_kur(kok):
    d = os.path.join(kok, "kabin_kalibrasyonu")
    os.makedirs(d, exist_ok=True)
    shutil.copyfile(ORNEK, os.path.join(d, "alan_kalibrasyonu.json"))
    return kok


@pytest.fixture
def o(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_target as hedef
    from pemf_ai.focus import recommend as oneri
    from pemf_backend.api import ai_router as air0

    from pemf_testkit.recorder_hardware import gercek_hc

    asil_pd = (
        air0._predict_and_drive
    )  # aparat üst kat doz sahtesini kurar → GERÇEK zarf geri (EN ALT sahte: ODAK modeli)
    ns = ap.kur(monkeypatch, tmp_path)
    monkeypatch.setattr(ns.air, "_predict_and_drive", asil_pd)
    monkeypatch.setattr(ns.air, "_localize_organ", lambda f, oid: hedef.SAGLAYICILAR["fantom"].localize(f, oid))
    ns.hoca = _Hoca()
    cache = {"cls": _Hat, "cfg": _Cfg(), "predictor": ns.hoca, "yolo": None, "yolo_path": "y.onnx"}
    monkeypatch.setattr(ns.air, "_get_or_load_model", lambda ad, y: cache)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    monkeypatch.setenv("PEMF_PETRI_AIPRO_SURUS", "1")
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO_FANTOM", "1")
    monkeypatch.setattr(hedef, "duzlem_surus_engeli", lambda _s: None)  # düzlem kapısı bu dosyanın konusu değil
    # FK1b · Y422: Y283 fantom kilidi KALKTI (sabit yok) — bayraksız ürün yolu `test_FK1b_Y422_*`ta.
    ns.kok = _kok_kur(str(tmp_path / "veri_koku"))
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: ns.kok)
    A = oneri.alan_modeli(ns.kok)
    ns.A = A
    ns.model = _DogruModel(A, [M2])
    monkeypatch.setattr(oneri, "model_al", lambda kip, **_k: ns.model)
    tekil = hedef.SAGLAYICILAR["fantom"]
    snap = {
        a: (list(v) if isinstance(v, list) else dict(v) if isinstance(v, dict) else v) for a, v in vars(tekil).items()
    }
    for a, v in vars(hedef.FantomSaglayici()).items():
        setattr(tekil, a, v)
    monkeypatch.setattr(ns.air, "_ai_hedef_modeli", "fantom")
    monkeypatch.setattr(ns.air, "_ai_organ_id", 0)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            ns.tekil = tekil
            yield ns
    finally:
        ns.c.post("/api/ai/pro/stop")
        ns.hc.stop_all_coils()
        ns.geri()
        for a in [a for a in vars(tekil) if a not in snap]:
            delattr(tekil, a)
        for a, v in snap.items():
            setattr(tekil, a, v)


def _hazirlik(o):
    _Hat.sonuc = _Sonuc([(P2, M2, 300)])
    o.air._ai_relocalize = True
    j = ap.kare(o).json()
    assert j.get("detected") is True, j


def _oner(o, **ek):
    return o.c.post("/api/ai/pro/propose", json={"organ_id": 0, "duration_minutes": 5, "model": "fantom", **ek})

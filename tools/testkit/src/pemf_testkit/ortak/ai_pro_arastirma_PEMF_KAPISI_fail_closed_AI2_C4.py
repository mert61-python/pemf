# -*- coding: utf-8 -*-
"""`test_ai_pro_arastirma_PEMF_KAPISI_fail_closed_AI2_C4` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest


# ── Sahte v2 / v3 boru hattı ────────────────────────────────────────────────────────────────────────────────────
class _Bolge:
    def __init__(self, px, mm, organ_id=1, tid="T1", wid="A1"):
        self.centroid_px, self.centroid_cabin_mm = px, mm
        self.centroid_cabin_cm = tuple(v / 10.0 for v in mm)
        self.organ_id, self.area_px, self.bbox_px = organ_id, 100, (0, 0, 20, 20)
        self.E_cancer, self.E_healthy = 0.9, 0.1
        self.tumor_id, self.well_id = tid, wid
        self.reliability, self.conf = 0.8, 0.9


class _Sonuc:
    """GEÇERLİ bir v2 / v3 sonucu (ArUco kipi); testler tek alanı bozar."""

    def __init__(self, **k):
        self.success, self.error, self.method, self.mm_per_px = True, None, "aruco_pnp", 0.0
        self.pemf_valid, self.reliable, self.warnings = True, True, []
        self.pemf_source, self.coord_frame, self.layout = "aruco", "cabin_aruco", {}
        self.tumor_regions = [_Bolge((10, 10), (-40.0, 0.0, 0.0))]
        self.healthy_regions = []
        self.wells = [_Bolge((10, 10), (-40.0, 0.0, 0.0), wid="B2")]
        self.phantom_detection = {"primary": {"solidity": 0.9, "n_blue_inside": 5}}
        self.plate, self.classification = {"plate_type": 24}, {"control_healthy": ["A1"], "control_cancer": ["B2"]}
        for a, v in k.items():
            setattr(self, a, v)


class _Hat:
    kuyruk: list = []

    def __init__(self, cfg, **kw):
        self.cfg, self._predictor, self.yolo = cfg, None, None

    def process_image(self, frame, achieved_B=None, duty_sum=None):
        return (_Hat.kuyruk[0] if _Hat.kuyruk else _Sonuc()), {}

    def render_panels(self, ctx, result, lang="tr", only=None):
        return {"07_combined": None}


class _Ongorucu:
    def __init__(self):
        self.cagri = []

    def predict(self, **k):
        self.cagri.append(k)
        return {
            **{f"D{i}": 0.3 for i in range(1, 8)},
            **{f"P{i}": 0.0 for i in range(1, 8)},
            "result_E_cancer": 0.5,
            "result_E_healthy": 0.1,
            "result_E_avg": 0.3,
        }


class _Cfg:
    class phantom:  # noqa: N801
        achieved_B, duty_sum = 0.001, 2.4


@pytest.fixture()
def sag(monkeypatch):
    import pemf_backend.ai.ai_pro_hedef as hedef
    import pemf_backend.api.ai_router as air

    ong = _Ongorucu()
    cache = {"cls": _Hat, "cfg": _Cfg(), "predictor": ong, "yolo": None, "yolo_path": "y.onnx"}
    monkeypatch.setattr(air, "_get_or_load_model", lambda ad, y: cache)
    monkeypatch.setattr(hedef, "hedef_kabin_disi_nedeni", lambda *a: "")  # kabin geometrisi bu kapının konusu değil
    _Hat.kuyruk = []
    return hedef, hedef.FantomSaglayici(), hedef.PetriSaglayici(), ong


#: (model, bozulan alanlar, beklenen neden kodu)
DURUMLAR = [
    ("petri", {"pemf_valid": False}, "pemf_gecersiz"),
    ("fantom", {"pemf_valid": False}, "pemf_gecersiz"),
    ("fantom", {"reliable": False}, "guvenilir_degil"),
    ("fantom", {"warnings": ["layout_mismatch: referans yerlesime kayit hatasi 9.1 mm"]}, "layout_mismatch"),
    ("petri", {"warnings": ["control_cancer_missed: B2 (blue=0.001)"]}, "control_cancer_missed"),
    ("petri", {"warnings": ["control_healthy_flagged: A1 (frac)"]}, "control_healthy_flagged"),
    ("petri", {"warnings": ["oblique_view: olcek degisimi x1.34"]}, "oblique_view"),
    # KD-2b · Y264: petri hattı `low_resolution` üretmez (kuyu yarıçapı eşiği kaldırıldı); kod fantom tümör eşiğinde KALIR.
    ("fantom", {"warnings": ["low_resolution: tumor yaricapi ~4px - yaklas"]}, "low_resolution"),
    ("fantom", {"warnings": ["ring_unavailable: ring_partial: halkanin %31'i gorunur (<%35)"]}, "ring_partial"),
]
_IDS = [f"{m}-{n}" for m, _, n in DURUMLAR]

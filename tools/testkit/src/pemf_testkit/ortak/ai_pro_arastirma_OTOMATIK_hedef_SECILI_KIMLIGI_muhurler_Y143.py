# -*- coding: utf-8 -*-
"""`test_ai_pro_arastirma_OTOMATIK_hedef_SECILI_KIMLIGI_muhurler_Y143` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_aparati as ap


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


class _Doz:
    """EN ALT doz katı: em_fantom `predictor.predict` — çağrıldığı koordinat kaydedilir (sürülen hedefin kanıtı)."""

    def __init__(self):
        self.cagri: list = []

    def predict(self, x, y, z, organ_id, achieved_B, duty_sum):
        self.cagri.append((x, y, z))
        return {**{f"D{i}": 0.3 for i in range(1, 8)}, **{f"P{i}": 0.0 for i in range(1, 8)}, "result_E_cancer": 0.5}


def _kare(bolgeler):
    _Hat.sonuc = _Sonuc(bolgeler)


_URUN: dict = {}


@pytest.fixture(autouse=True)
def _urun_sakla():
    from pemf_backend.api import ai_router as air

    _URUN.update(l=air._localize_organ, p=air._predict_and_drive)
    yield
    _URUN.clear()


@pytest.fixture
def o(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_hedef as hedef

    from pemf_testkit.kayitci_donanim import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    # Aparatın üst kat sahteleri kaldırılır: lokalizasyon ve doz GERÇEK sağlayıcıdan; sahte yalnız boru hattı + doz modeli.
    monkeypatch.setattr(ns.air, "_localize_organ", _URUN["l"])
    monkeypatch.setattr(ns.air, "_predict_and_drive", _URUN["p"])
    ns.doz = _Doz()
    cache = {"cls": _Hat, "cfg": _Cfg(), "predictor": ns.doz, "yolo": None, "yolo_path": "y.onnx"}
    monkeypatch.setattr(ns.air, "_get_or_load_model", lambda ad, y: cache)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)  # her kare yeniden lokalize (kare yolu)
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")  # Y145: ürün varsayılanı KAPALI — kapı açık kolla sınar
    # T-f (Y195): FANTOM sürüşü AYRI bayrakta (varsayılan KAPALI) — bu kapı fantomla sınar, açık kol.
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO_FANTOM", "1")
    tekil = hedef.SAGLAYICILAR["fantom"]
    snap = {
        a: (list(v) if isinstance(v, list) else dict(v) if isinstance(v, dict) else v) for a, v in vars(tekil).items()
    }
    for a, v in vars(hedef.FantomSaglayici()).items():  # TAZE takip durumu (sıraya bağlı kalmasın — AII-2.1 R28 dersi)
        setattr(tekil, a, v)
    monkeypatch.setattr(ns.air, "_ai_hedef_modeli", "fantom")
    monkeypatch.setattr(ns.air, "_ai_organ_id", 0)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            yield ns
    finally:
        ns.c.post("/api/ai/pro/stop")
        if ns.hc is not None:
            ns.hc.stop_all_coils()
        ns.geri()
        for a in [a for a in vars(tekil) if a not in snap]:
            delattr(tekil, a)
        for a, v in snap.items():
            setattr(tekil, a, v)


def _oner(o, organ=0):
    return o.c.post("/api/ai/pro/propose", json={"organ_id": organ, "duration_minutes": 5, "model": "fantom"})


def _onayla_baslat(o, pid):
    from pemf_backend.ai import ai_approval

    ai_approval.approve(pid, "arastirmaci@test.local")
    return o.c.post("/api/ai/pro/start", json={"proposal_id": pid})


def _hazirlik_karesi(o, bolgeler):
    _kare(bolgeler)
    o.air._ai_relocalize = True
    j = ap.kare(o).json()
    assert j.get("detected") is True, f"aparat: hazırlık karesi konumlanmadı: {j}"
    return j

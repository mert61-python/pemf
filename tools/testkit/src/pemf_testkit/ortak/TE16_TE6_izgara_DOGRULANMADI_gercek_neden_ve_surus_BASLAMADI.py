# -*- coding: utf-8 -*-
"""`test_TE16_TE6_izgara_DOGRULANMADI_gercek_neden_ve_surus_BASLAMADI` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import types

import numpy as np

from pemf_testkit.petri_plaka_aparati import plaka_adaylari

KARE = np.zeros((8, 8, 3), dtype=np.uint8)
UYARI_MAKULLIK = "kosulsuz_makullik: not_a_petri_plate - makullik denetimi reddetti, analiz surduruldu"


def _plaus(ecc_ok, n_inliers, en_az=2):
    return {
        "kip": "plaka",
        "measurable": True,
        "n_inliers": n_inliers,
        "ecc_ok": ecc_ok,
        "fit_score": 0.2,
        "thresholds": {"min_dogrulanmis": en_az, "ecc_gerekli": True},
    }


def _sonuc(warnings=(), plaus=None):
    return types.SimpleNamespace(
        success=True,
        error="",
        method="sabit_duzlem",
        mm_per_px=0.5,
        warnings=list(warnings),
        plausibility=plaus,
        pemf_valid=True,
        reliable=False,
        coord_frame="cabin_plane",
        layout={},
    )


def _saglayici(kareler):
    """kareler: [(adaylar, warnings, plausibility), …] — her `localize` bir kare tüketir (OTB T-6 düzeneği)."""
    from pemf_backend.ai import ai_pro_hedef as hedef

    sira = list(kareler)
    simdiki = {}

    class _Hat:
        def process_image(self, frame, **k):
            adaylar, uyari, plaus = sira.pop(0)
            simdiki["adaylar"] = adaylar
            return _sonuc(uyari, plaus), {}

    class _S(hedef.PetriSaglayici):
        def _onbellek(self):
            return {"cfg": None}

        def _pipeline_kur(self, cache):
            return _Hat()

        def _overlay(self, pl, ctx, result):
            return None

        def _egitim_araligi(self):
            raise RuntimeError("aralık yok")

        def _adaylar(self, result):
            return [dict(a) for a in simdiki["adaylar"]]

    s = _S()
    s.kosulsuz = True
    return s


def _c3siz():
    return plaka_adaylari(eksik=("C3", "D4", "D5", "D6"))  # 20 kuyu (15-12 karesi: "Kuyucuk 20"), C3 eşik altında

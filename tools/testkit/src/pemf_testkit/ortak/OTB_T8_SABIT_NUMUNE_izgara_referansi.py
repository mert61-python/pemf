# -*- coding: utf-8 -*-
"""`test_OTB_T8_SABIT_NUMUNE_izgara_referansi` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations


# ── sağlayıcı: seans içi sabit numune (gerçek `localize` + gerçek ODAK ızgarası; sahte: CV hattı sonucu ve adaylar) ─────────────────
def _saglayici(kareler):
    """`kareler`: her `localize` çağrısında sıradaki aday listesi (B-5 düzeneği)."""
    import types

    from pemf_backend.ai import ai_pro_hedef as hedef

    sira = list(kareler)

    class _Hat:
        def process_image(self, frame, **k):
            return types.SimpleNamespace(
                success=True,
                error="",
                method="sabit_duzlem",
                mm_per_px=0.5,
                warnings=[],
                pemf_valid=True,
                reliable=False,
                coord_frame="cabin_plane",
                layout={},
            ), {}

    class _S(hedef.PetriSaglayici):
        def _onbellek(self):
            return {"cfg": None}

        def _pipeline_kur(self, cache):
            self.son_pl_kuyu_araligi_uyari = self._sabit_izgara is not None
            return _Hat()

        def _overlay(self, pl, ctx, result):
            return None

        def _egitim_araligi(self):
            raise RuntimeError("aralık yok")

        def _adaylar(self, result):
            return [dict(a) for a in sira.pop(0)]

    s = _S()
    s.kosulsuz = True
    return s


def _kayik(adaylar, dx=0.0, dz=0.0, px_kay=0.0):
    return [{**a, "x": a["x"] + dx, "z": a["z"] + dz, "px": (a["px"][0] + px_kay, a["px"][1])} for a in adaylar]

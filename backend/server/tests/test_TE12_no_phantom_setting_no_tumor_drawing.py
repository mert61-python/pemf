# -*- coding: utf-8 -*-
"""TE-12 (tezgâh 15-12 FK2, `ekran\\fk2_1_bos_kabin_9_sahte_tumor.png`): fantom kalınlığı / tümör derinliği girilmemişken BOŞ kabinde
kare üstünde "Tumor: 9" (hepsi sol üst alüminyum profilde) çiziliyordu; güven %0, öneri yok, sürülemez (kapı doğru). Ayar girilince boş
kabinde 0 sahte hedef.

SÖZLEŞME: `fantom_ayari_yok` kapısında hocanın çizimi (overlay) ve hedef halkaları (`targets`) GÖSTERİLMEZ → ham kare; neden + eylem kapı
metniyle. Sürme kapısı AYNEN (lokalize sayılmaz). Öteki fiziksel nedenlerde (ör. kamera oynamış) çizim / adaylar AYNEN (operatör ne
görüldüğünü görür). GERÇEK: sağlayıcının `localize`i + PEMF tüketim kapısı + `_saglayici_cache_alanlari`; sahte: CV hattı sonucu, adaylar.
"""

from __future__ import annotations

import types

import numpy as np

KARE = np.zeros((8, 8, 3), dtype=np.uint8)
CIZIM = object()  # hocanın render paneli (sahte) — "Tumor: 9"
AYARSIZ = "fantom_ayari_yok: fantom kalinligi / tumor derinligi kalibrasyon ekranindan girilmedi"


def _tumorler(n=9):
    return [
        {
            "px": (1.0 + i, 1.0),
            "bbox": (0, 0, 2, 2),
            "x": -250.0 + 5 * i,
            "y": -200.0,
            "z": 40.0,
            "organ_id": 1,
            "reliability": 0.0,
            "oncelik": 1.0,
            "label": f"Tümör {i + 1}",
            "id": 0,
        }
        for i in range(n)
    ]


def _saglayici(warnings):
    from pemf_backend.ai import ai_pro_target as hedef

    class _Hat:
        def process_image(self, frame, **k):
            return (
                types.SimpleNamespace(
                    success=True,
                    error="",
                    method="sabit_duzlem",
                    mm_per_px=0.5,
                    warnings=list(warnings),
                    pemf_valid=True,
                    reliable=True,
                    coord_frame="cabin_plane",
                    layout={},
                ),
                {},
            )

    class _S(hedef.FantomSaglayici):
        def _onbellek(self):
            return {"cfg": None}

        def _pipeline_kur(self, cache):
            return _Hat()

        def _overlay(self, pl, ctx, result):
            return CIZIM

        def _egitim_araligi(self):
            raise RuntimeError("aralık yok")

        def _adaylar(self, result):
            return _tumorler()

    return _S()


def test_KRITIK_fantom_AYARI_YOKKEN_cizim_ve_hedef_halkalari_GOSTERILMEZ_surulmez_neden_kapi_metni(monkeypatch):
    from pemf_backend.ai import ai_pro_target as hedef
    from pemf_backend.api import ai_router as air

    s = _saglayici([AYARSIZ])
    r = s.localize(KARE, 0)
    assert r[0] is False, "sürme kapısı AYNEN: ayarsız fantom lokalize sayılmaz"
    assert r[5] is None, "ayar yokken hocanın 'Tumor: 9' çizimi önizlemeye gitti"
    meta = s.son_lokalizasyon_meta()
    assert meta["targets"] == [], f"ayar yokken {len(meta['targets'])} sahte tümör halkası gönderildi"
    assert "fantom_ayari_yok" in meta["pemf_kapisi"]["nedenler"]
    monkeypatch.setattr(air, "_saglayici_meta", lambda: meta)
    air._kapi_ardisik_sifirla()
    air._saglayici_cache_alanlari()
    alan = air._saglayici_cache_alanlari()
    assert alan["targets"] == [] and alan["kapi_eylem"] == hedef.kapi_metni("fantom_ayari_yok"), alan


def test_KARSIT_baska_FIZIKSEL_nedende_cizim_ve_adaylar_AYNEN():
    s = _saglayici(["kamera_oynamis: sabit sahne kalibrasyon karesiyle eslesmedi (az_eslesme)"])
    r = s.localize(KARE, 0)
    assert r[0] is False and r[5] is CIZIM, (
        "başka fiziksel nedende hocanın çizimi gizlendi (yalnız ayarsız fantomda gizlenir)"
    )
    assert len(s.son_lokalizasyon_meta()["targets"]) == 9, "başka fiziksel nedende adaylar silindi"


def test_KARSIT_ayar_VARKEN_cizim_ve_hedefler_AYNEN():
    s = _saglayici([])
    r = s.localize(KARE, 0)
    assert r[5] is CIZIM, "ayar varken çizim gizlendi"
    assert len(s.son_lokalizasyon_meta()["targets"]) == 9, "ayar varken adaylar silindi"

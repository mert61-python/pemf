# -*- coding: utf-8 -*-
"""CY2 (istem 70) — `ai_router._saglayici_meta` sağlayıcı meta'sı OKUNAMAZSA boş sözlük döner (yalnız-ek alanlar boş kalır, analiz düşmez).

Bu kol (except) hiçbir testte DOĞRUDAN hedeflenmiyordu; başka testlerin artakalan sağlayıcı durumuyla dolaylı kapsanıyordu. Gerçek-model
test dosyaları tek işçiye toplanınca (CY2, `tools/testkit/src/pemf_testkit/xdist_group.py`) dağılım değişti ve kol açık kaldı → sunucu kapsam tabanı %100'ün altına
indi (Y311: test ekleyerek kapatılır). Sahte EN ALT katta: aktif sağlayıcının meta okuması fırlatır / None döner.
"""

from __future__ import annotations

import logging


def test_KRITIK_saglayici_meta_FIRLATIRSA_bos_sozluk_ve_gunluk(monkeypatch, caplog):
    from pemf_backend.api import ai_router as air

    class _Bozuk:
        def son_lokalizasyon_meta(self):
            raise RuntimeError("sağlayıcı meta'sı okunamadı (test)")

    monkeypatch.setattr(air, "_aktif_saglayici", lambda: _Bozuk())
    with caplog.at_level(logging.DEBUG, logger=air.logger.name):
        assert air._saglayici_meta() == {}
    assert any("sağlayıcı meta okunamadı" in r.getMessage() for r in caplog.records), "hata günlüğe düşmedi"


def test_KARSIT_saglayici_meta_None_ise_bos_dolu_ise_AYNEN(monkeypatch):
    from pemf_backend.api import ai_router as air

    class _Saglayici:
        def __init__(self, meta):
            self.meta = meta

        def son_lokalizasyon_meta(self):
            return self.meta

    monkeypatch.setattr(air, "_aktif_saglayici", lambda: _Saglayici(None))
    assert air._saglayici_meta() == {}
    monkeypatch.setattr(air, "_aktif_saglayici", lambda: _Saglayici({"targets": [1]}))
    assert air._saglayici_meta() == {"targets": [1]}

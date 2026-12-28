# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""H-5.2 (1-H incelemesi) — META KAPI: canlı durumun `activeTreatment`'ı testler arası SIZMAZ (conftest
`_canli_tedavi_durumu_sizmaz`).

ÖLÇÜLEN (inceleme, klon r1x, HEAD conftest): `test_nack_gorunurlugu.py` ardından D1.112 → 3 KIRMIZI, D1.115 → 2 KIRMIZI
("[4] AKTİF TEDAVİ / SÜRÜLEN BOBİN VAR (süreç içi canlı durum) — yakılmaz"); tek başlarına yeşil. Sonda: nack testlerinden
sonra `_active_session.is_active=False` ama `_live_state["activeTreatment"]["isActive"]=True`.

KAPI (dosya içi SIRA — pytest dosyayı yukarıdan aşağı koşar): 1. kol alanı GERÇEK canlı duruma yazar (sızan test taklidi);
2. kol temiz başlamalı. Bu dosya tek başına koşulduğunda da anlamlıdır.
"""

from __future__ import annotations

_BASTA: dict = {}


def test_1_SIZDIRAN_kol_activeTreatment_AKTIF_birakir():
    from pemf_backend.api import api_server  # noqa: F401 — canlı durum modülü süreçte yüklü olsun
    from pemf_backend.device import live_state as ls

    with ls._live_state_lock:
        _BASTA["isActive"] = bool(ls._live_state["activeTreatment"].get("isActive"))
        ls._live_state["activeTreatment"]["isActive"] = True  # temizlemeden çıkar (nack testi deseni)
    assert _BASTA["isActive"] is False, f"aparat: test zaten aktif tedaviyle başladı: {_BASTA}"


def test_2_SONRAKI_test_TEMIZ_baslar():
    from pemf_backend.device import live_state as ls

    with ls._live_state_lock:
        aktif = bool(ls._live_state["activeTreatment"].get("isActive"))
    assert aktif is False, (
        "önceki testin bıraktığı activeTreatment.isActive=True bu teste SIZDI — firmware kapıları '[4] AKTİF TEDAVİ' ile "
        "sıraya bağlı kırmızı (ya da maskeli yeşil) olur"
    )


# istem 110 R2 (birleşim etkileşimi): S-DI.13'ün (R1 09234966) GEÇEN SÜRE TABANI `live_state._gecen_taban` da modül-geneldir.
# Ölçüldü (R2 hedefli küme, 790 dosya, xdist gw5): seansı GERÇEK yazıcıyla açan bir test tabanı kurup bitiyor, fikstür yalnız
# `activeTreatment`'ı geri alıyordu → sonra koşan `test_DI2_*_BEYAZ_LISTE` (alanı doğrudan `elapsedSec=5` ile yazar) `gecenSn`'yi
# BAYAT tabandan 1.0 okudu. Tek başına yeşil; kamera dalının testleri sırayı değiştirince ortaya çıktı.


def test_3_SIZDIRAN_kol_GECEN_SURE_tabanini_KURUP_birakir():
    from pemf_backend.api import api_server  # noqa: F401 — canlı durum modülü süreçte yüklü olsun
    from pemf_backend.device import live_state as ls

    _BASTA["taban"] = ls._gecen_taban
    yazildi = ls.update_live_session_state(True, "H52 sızıntı taklidi", elapsed_sec=0, duration_sec=600)
    assert _BASTA["taban"] is None, f"aparat: test zaten kurulu geçen süre tabanıyla başladı: {_BASTA}"
    assert yazildi is True and ls._gecen_taban is not None, "aparat: gerçek yazıcı tabanı kurmadı (mandal?)"


def test_4_SONRAKI_test_GECEN_SUREYI_bayat_tabandan_OKUMAZ():
    from pemf_backend.device import live_state as ls

    taban = ls._gecen_taban
    with ls._live_state_lock:
        ls._live_state["activeTreatment"].update(isActive=True, elapsedSec=5)  # DI2 deseni: alan doğrudan yazılır
    gecen = ls.aktif_tedavi_kopyasi()["elapsedSec"]
    assert taban is None and gecen == 5, (
        f"önceki testin kurduğu geçen süre tabanı bu teste SIZDI (taban={taban}, elapsedSec={gecen} ≠ 5) — ikiz `gecenSn` / Y212 "
        "benimseme testleri sıraya bağlı kırmızı olur"
    )

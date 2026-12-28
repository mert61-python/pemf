# -*- coding: utf-8 -*-
"""KA KP8 (istem 112 · Y472 (3) · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — SABİT NUMUNE HEDEF KAYBI TOLERANSI 30 → 8 SN.

FK2p: "plaka çekildi, 30 sn daha sürdü". Sahip (Y472 (3)): 5–10 sn. KA1 ölçümü: LattePanda'da ızgara + işaret pozu %90'lık ~7 sn → 8 sn.
SÖZLEŞME: petri (sabit numune) seansında doğrulanamayan turlarda pencere ÜRÜN SABİTİYLE (yamasız) 8,0 sn — 7,9 sn'de STOP yok, 8,1 sn'de
STOP (tolerans STOP'u). Kedi hattının "3 ardışık tur" kuralı değişmez (test_ODD_B1). Döngü GERÇEK `_ai_pro_loop`; zaman modül-yerel sahte
(`ai_router.time` — her tur sonu uykusu saati ilerletir); lokalizasyon sahte (hep doğrulanamaz).
"""

from __future__ import annotations

import time
import types

import numpy as np
import pytest
from pemf_backend.api import ai_router as air

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.shared.KP_ai_router_ai_pro_loops import _Kamera, _kamera_kur


def test_KRITIK_urun_sabiti_8_sn():
    assert air._SABIT_NUMUNE_TOLERANS_S == 8.0
    assert air._AI_LOST_STOP_STREAK == 3, "kedi hattının 3 ardışık tur kuralı değişmez"


@pytest.fixture
def ns(monkeypatch, tmp_path):
    o = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    try:
        yield o
    finally:
        o.air._ai_loop_active = False
        o.geri()
        o.c.close()


@pytest.mark.parametrize("son_adim, stop_beklenir", [(0.0, False), (0.2, True)])
def test_KRITIK_7_9_sn_STOP_yok_8_1_sn_TOLERANS_STOPU(ns, monkeypatch, son_adim, stop_beklenir):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.device import estop_latch

    ap.muhurlu_seans_yaz(ns.api, model="petri", onay_hedefi=1)
    monkeypatch.setattr(ai_pro_hedef.PetriSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ns.air, "_localize_organ", lambda kare, oid: (False, 0.0, 0.0, 0.0, 0.0, None, True, None))
    monkeypatch.setattr(ns.api, "_ws_broadcast_sync", lambda m: None)
    saat = {"t": 1000.0}
    adimlar = [3.95, 3.95, son_adim, 0.0]  # tur başı geçen: 0 → 3,95 → 7,90 → 7,90 + son_adim (7,9 ya da 8,1 sn)
    stoplar = []

    def _uyu(s):
        saat["t"] += adimlar.pop(0) if adimlar else 0.0
        if not adimlar:
            ns.air._ai_loop_active = False

    monkeypatch.setattr(ns.air, "time", types.SimpleNamespace(time=time.time, monotonic=lambda: saat["t"], sleep=_uyu))
    monkeypatch.setattr(
        ns.air, "_sabit_numune_stopu", lambda engel, bildir=True: stoplar.append(saat["t"] - 1000.0) or "neden"
    )
    kare = np.zeros((48, 64, 3), np.uint8)
    _kamera_kur(monkeypatch, _Kamera([kare] * 10, lambda: None))
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 3600.0)
    monkeypatch.setattr(
        ns.air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": False, "organ_id": 1, "at": 0.0}
    )
    monkeypatch.setattr(ns.air, "_ai_organ_id", 1)
    monkeypatch.setattr(ns.air, "_ai_relocalize", True)
    monkeypatch.setattr(ns.air, "_ai_hedef_modeli", "petri")
    monkeypatch.setattr(ns.air, "_ai_duration_min", 5)
    monkeypatch.setattr(ns.air, "_ai_started_at", saat["t"])
    monkeypatch.setattr(ns.air, "_ai_dongu_no", 61)
    monkeypatch.setattr(ns.air, "_ai_loop_active", True)
    ns.air._ai_pro_loop({"nesil": estop_latch.nesil(), "onay": "test-onay", "dongu": 61, "hedef": 1})
    if stop_beklenir:
        assert stoplar and stoplar[0] == pytest.approx(7.9 + son_adim), stoplar
    else:
        assert stoplar == [], f"8 sn dolmadan tolerans STOP'u: {stoplar}"

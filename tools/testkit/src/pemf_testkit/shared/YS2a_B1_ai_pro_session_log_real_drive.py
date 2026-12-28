# -*- coding: utf-8 -*-
"""`test_YS2a_B1_ai_pro_session_log_real_drive` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import threading
import time

import numpy as np

from pemf_testkit import ai_pro_rig as ap

D_PLAN = [0.30, 0.31, 0.32, 0.33, 0.34, 0.35, 0.36]
P_PLAN = [0.0, 10.0, 20.0, 30.0, 40.0, 50.0, 60.0]
DONGU_IP = ap.DONGU_IP_ADI
ENGEL_UYUMSUZ = {"engel": "plakaUyumsuz", "engel_ek": {"bulunan": 9, "sapma": 7.3}}


class _SahteKamera:
    def __init__(self, *a, **k):
        pass

    def isOpened(self):  # noqa: N802
        return True

    def read(self):
        return True, np.zeros((8, 8, 3), dtype=np.uint8)

    def release(self):
        pass


def _ortam(monkeypatch, tmp_path, *, pencere_s: float, mod: str):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    ns = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    durum = {"mod": mod, "engel": dict(ENGEL_UYUMSUZ)}

    def _lok(f, oid):
        b = durum["mod"] != "kayip"
        return (b, 10.0, 20.0, 30.0, 0.9 if b else 0.0, None, True)

    def _tahmin(x, y, z, oid):
        sag = ns.air._aktif_saglayici()
        if durum["mod"] == "engel":
            sag.son_odak_engel = dict(durum["engel"])  # ürünün `_odak_predict`i gibi: engel → sıfır plan
            return [0.0] * 7, [0.0] * 7, 0.0
        sag.son_odak_engel = None
        return list(D_PLAN), list(P_PLAN), 0.5

    petri = ai_pro_hedef.saglayici_al("petri")
    monkeypatch.setattr(petri, "son_odak_engel", None, raising=False)
    monkeypatch.setattr(ns.air.cv2, "VideoCapture", _SahteKamera)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ai_pro_hedef.PetriSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ns.air, "_arastirma_aipro_kapisi", lambda s: None)
    monkeypatch.setattr(ns.air, "_duzlem_kalibrasyonu_kapisi", lambda s: None)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 3600.0)
    # BG76: konum pencereden daha sık ölçülür (üründe 2,5 / 8 sn) — kısaltılan pencereyle aynı oran.
    monkeypatch.setattr(ns.air, "_SEANS_OLCUM_ARALIGI_S", 0.3 * pencere_s)
    monkeypatch.setattr(ns.air, "_SABIT_NUMUNE_TOLERANS_S", pencere_s, raising=False)
    monkeypatch.setattr(ns.air, "_localize_organ", _lok)
    monkeypatch.setattr(ns.air, "_predict_and_drive", _tahmin)
    monkeypatch.setattr(ns.air, "_doz_hatasi_bildirilen", {"anahtar": "<test-öncesi>"})
    return ns, durum


def _dongu_bitmesini_bekle(sure: float) -> bool:
    son = time.monotonic() + sure
    while time.monotonic() < son:
        if not any(t.name == DONGU_IP and t.is_alive() for t in threading.enumerate()):
            return True
        time.sleep(0.05)
    return False

# -*- coding: utf-8 -*-
"""`test_ODD_B1_petri_fixed_sample_plan_tolerance_Y300` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import threading

import numpy as np

from pemf_testkit import ai_pro_rig as ap

D_PLAN = [0.30, 0.31, 0.32, 0.33, 0.34, 0.35, 0.36]
P_PLAN = [0.0, 10.0, 20.0, 30.0, 40.0, 50.0, 60.0]
DONGU_IP = ap.DONGU_IP_ADI
ENGEL = {"engel": "plakaUyumsuz", "engel_ek": {"bulunan": 9, "sapma": 7.3}}


class _SahteKamera:
    def __init__(self, *a, **k):
        pass

    def isOpened(self):  # noqa: N802
        return True

    def read(self):
        return True, np.zeros((8, 8, 3), dtype=np.uint8)

    def release(self):
        pass


def _ortam(monkeypatch, tmp_path, *, pencere_s: float):
    """Döngü ortamı: `durum["mod"]` ∈ {"bulundu", "engel", "kayip"}; `durum["lok_kancasi"]` döngünün lokalizasyonunda çağrılır."""
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    ns = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    durum = {"mod": "bulundu", "lok": 0, "lok_kancasi": None}

    def _lok(f, oid):
        if threading.current_thread().name == DONGU_IP:
            durum["lok"] += 1
            kanca = durum["lok_kancasi"]
            if kanca is not None:
                durum["lok_kancasi"] = None
                kanca()
        b = durum["mod"] != "kayip"
        return (b, 10.0, 20.0, 30.0, 0.9 if b else 0.0, None, True)

    def _tahmin(x, y, z, oid):
        sag = ns.air._aktif_saglayici()
        if durum["mod"] == "engel":
            sag.son_odak_engel = dict(ENGEL)  # ürünün `_odak_predict`i gibi: engel → sıfır plan
            return [0.0] * 7, [0.0] * 7, 0.0
        sag.son_odak_engel = None
        return list(D_PLAN), list(P_PLAN), 0.5

    petri = ai_pro_hedef.saglayici_al("petri")
    monkeypatch.setattr(petri, "son_odak_engel", None, raising=False)
    monkeypatch.setattr(ns.air.cv2, "VideoCapture", _SahteKamera)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ai_pro_hedef.PetriSaglayici, "yukle", lambda self: None)
    # Araştırma bayrağı (Y145) ve sabit düzlem kalibrasyonu (Y259) kapıları bu dosyanın konusu değil (kendi kapıları var).
    monkeypatch.setattr(ns.air, "_arastirma_aipro_kapisi", lambda s: None)
    monkeypatch.setattr(ns.air, "_duzlem_kalibrasyonu_kapisi", lambda s: None)
    # Kendiliğinden (aralıklı) yeniden ölçüm YOK: yeniden ölçüm yalnız `_ai_relocalize` ile (Y300 "hemen yeniden ölç" ölçülür).
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 3600.0)
    # BG76: konum pencereden daha sık ölçülür (üründe 2,5 / 8 sn) — kısaltılan pencereyle aynı oran.
    monkeypatch.setattr(ns.air, "_SEANS_OLCUM_ARALIGI_S", 0.3 * pencere_s)
    monkeypatch.setattr(ns.air, "_SABIT_NUMUNE_TOLERANS_S", pencere_s, raising=False)  # önce-kırmızı: eski üründe yok
    monkeypatch.setattr(ns.air, "_localize_organ", _lok)
    monkeypatch.setattr(ns.air, "_predict_and_drive", _tahmin)
    monkeypatch.setattr(ns.air, "_doz_hatasi_bildirilen", {"anahtar": "<test-öncesi>"})
    return ns, durum


def _teldeki_duty(o) -> tuple:
    from pemf_testkit.recorder_hardware import paket_coz

    paketler = o.hc.core._hw_send_queue.paketler
    return tuple(round(float(x), 4) for x in paket_coz(paketler[-1])[0][:7]) if paketler else ()


def _son_ws(o) -> dict:
    for m in reversed(o.ws):
        if isinstance(m, dict) and m.get("type") == "ai_vision":
            return m.get("data") or {}
    return {}


def _calistir(monkeypatch, tmp_path, *, pencere_s: float, model: str = "petri", organ: int = 1):
    """Bağlam: (ns, durum) — GERÇEK HC + onaylı başlatma; çıkışta döngü durdurulur ve beklenir."""
    from pemf_testkit.recorder_hardware import gercek_hc

    class _Baglam:
        def __enter__(self):
            self.ns, self.durum = _ortam(monkeypatch, tmp_path, pencere_s=pencere_s)
            self.hc_ctx = gercek_hc()
            self.ns.hc = self.hc_ctx.__enter__()
            monkeypatch.setattr(self.ns.api.state, "hardware", self.ns.hc)
            return self.ns, self.durum

        def __exit__(self, *a):
            try:
                self.ns.c.post("/api/ai/pro/stop")
                ap.bekle(lambda: not self.ns.air._ai_loop_active, 5)
            finally:
                self.ns.air._ai_loop_active = False
                ap.dongu_bitir(self.ns.air)
                self.ns.hc.stop_all_coils()
                self.hc_ctx.__exit__(None, None, None)
                self.ns.geri()
            return False

    return _Baglam()


def _baslat_ve_sur(ns, *, model="petri", organ=1):
    _pid, r = ap.onayli_baslat(ns, organ=organ, model=model)
    assert r.status_code == 200, r.text[:300]
    assert ap.bekle(lambda: bool(ap.calisan(ns)) and _teldeki_duty(ns) == tuple(D_PLAN), 6), (
        f"aparat: döngü planı sürmedi (çalışan={ap.calisan(ns)})"
    )

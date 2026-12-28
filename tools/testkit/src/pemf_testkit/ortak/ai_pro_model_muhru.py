# -*- coding: utf-8 -*-
"""`test_ai_pro_model_muhru` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def muhur_env(monkeypatch):
    """Sahte bir hedef modeli kaydeder; propose/start akışını HTTP üzerinden koşturur."""
    import pemf_backend.ai.ai_pro_hedef as hedef
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    izler = {"predict": [], "localize": []}

    class _Sahte:
        ad = "sahte"
        title = "Sahte Model"
        subject_label = "sahte özne"
        achieved_B = 0.002
        duty_sum = 2.4
        join_timeout_s = 7.0
        varsayilan_hedef = 0

        def hedef_idleri(self):
            return frozenset({0, 1})

        def yukle(self):
            return None

        def localize(self, frame_bgr, hedef_id):
            izler["localize"].append(hedef_id)
            return (True, 1.0, 2.0, 3.0, 0.9, None, True, None)

        def predict(self, x_mm, y_mm, z_mm, hedef_id):
            izler["predict"].append(hedef_id)
            return [0.9] * 7, [10.0] * 7, 0.25  # 0.9 HAM → zarf 0.50'ye kırpar

        def hedef_adi(self, hedef_id):
            return f"Sahte hedef {hedef_id}"

        def ipucu(self, ozne_var, hedef_adi):
            return "sahte ipucu"

        def xai_sensitivity(self, *a, **k):
            return None

    monkeypatch.setitem(hedef.SAGLAYICILAR, "sahte", _Sahte())
    # Araştırma modelleriyle SÜRÜŞ bayrağı (2026-09-09): bu dosya mühür/akış sözleşmesini
    # ölçüyor, tezgâh kapısını değil → bayrak AÇIK. Kapının kendisi
    # backend/server/tests/test_ai_pro_arastirma_bayragi.py içinde ölçülür.
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")

    snap_cache = dict(air._ai_organ_cache)
    snap = (air._ai_organ_id, air._ai_hedef_modeli, air._ai_owner_client, air._ai_loop_active)
    with apis._session_lock:
        sess_snap = dict(apis._active_session)

    air._ai_loop_active = False
    air._ai_hazirlik_active = False
    air._ai_hedef_modeli = hedef.VARSAYILAN_MODEL
    air._ai_owner_client = ""
    monkeypatch.setattr(air, "_drive_coils_ai_pro", lambda D, P: None)

    class _KapaliCap:
        """Seans loop'u kamerayı açamaz → hemen döner (bu dosya sürüşü değil MÜHRÜ ölçüyor)."""

        def isOpened(self):  # noqa: N802  (OpenCV adı)
            return False

        def release(self):
            return None

    monkeypatch.setattr(air.cv2, "VideoCapture", lambda *a: _KapaliCap())
    monkeypatch.setattr(air.time, "sleep", lambda _s: None)  # 5x0,5 sn yeniden deneme beklemesi
    with apis._session_lock:
        apis._active_session.clear()
        apis._active_session.update({"is_active": False, "mode": "Sistem Hazır"})

    def taze_cache(model: str, hedef_id: int = 1):
        """Verilen model adına damgalı, taze bir lokalizasyon önbelleği kur."""
        import time

        air._ai_organ_id = hedef_id
        with air._ai_cache_lock:
            air._ai_organ_cache.update(
                {
                    "x_mm": 1.0,
                    "y_mm": 2.0,
                    "z_mm": 3.0,
                    "reliability": 0.9,
                    "localized": True,
                    "overlay_bgr": None,
                    "at": time.time(),
                    "organ_id": hedef_id,
                    "kedi_var": True,
                    "guven_dokumu": None,
                    "model": model,
                }
            )

    yield air, apis, TestClient(apis.app), taze_cache, izler

    # O-A2-K.1: döngü (kamera açılamaz → hemen kapanır) kapanışında seans satırını kapatır (D2.E07) — yamalar geri
    # alınmadan BEKLENİR; yoksa kapanış sonraki testin içinde koşar.
    from pemf_testkit import ai_pro_aparati as ap

    assert ap.dongu_bitir(air) == 0, "ai-pro-dongu yıkımda bitmedi"
    air._ai_loop_active = False
    air._ai_organ_cache.clear()
    air._ai_organ_cache.update(snap_cache)
    air._ai_organ_id, air._ai_hedef_modeli, air._ai_owner_client, air._ai_loop_active = snap
    with apis._session_lock:
        apis._active_session.clear()
        apis._active_session.update(sess_snap)

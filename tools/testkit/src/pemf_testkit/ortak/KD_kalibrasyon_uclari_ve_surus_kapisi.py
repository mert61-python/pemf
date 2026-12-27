# -*- coding: utf-8 -*-
"""`test_KD_kalibrasyon_uclari_ve_surus_kapisi` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import base64
import time

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import sabit_duzlem_sahne as sh


def _sag(ad: str):
    class _Sag:
        title = f"Sahte {ad}"
        subject_label = "sahte özne"
        achieved_B = 0.001
        duty_sum = 2.4
        join_timeout_s = 6.0
        varsayilan_hedef = 0

        def hedef_idleri(self):
            return frozenset({0, 1})

        def yukle(self):
            return None

        def localize(self, frame_bgr, hedef_id):
            return (True, 1.0, 2.0, 3.0, 0.9, None, True, None)

        def predict(self, x, y, z, hedef_id):
            return [0.2] * 7, [0.0] * 7, 0.3

        def hedef_adi(self, hedef_id):
            return f"{ad} {hedef_id}"

        def ipucu(self, ozne_var, hedef_adi):
            return "sahte ipucu"

        def xai_sensitivity(self, *a, **k):
            return None

    s = _Sag()
    s.ad = ad
    return s


def _jpeg(bgr) -> str:
    import cv2

    ok, b = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, 95])
    assert ok
    return base64.b64encode(b.tobytes()).decode("ascii")


@pytest.fixture()
def env(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_hedef as hedef
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis
    import pemf_backend.api.settings_router as sr
    from pemf_backend.cabin import kabin_kamerasi as kk

    monkeypatch.setitem(hedef.SAGLAYICILAR, "fantom", _sag("fantom"))
    monkeypatch.setitem(hedef.SAGLAYICILAR, "petri", _sag("petri"))
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")
    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO_FANTOM", "1")
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    secim = {"indeks": 1, "kimlik": None}
    monkeypatch.setattr(kk, "secili_kamera", lambda: dict(secim, kaynak="ayar"))
    monkeypatch.setattr(sr, "_ai_kamerasi_mesgul", lambda: False)
    izler: list = []

    class _DB:
        def record_session_event(self, sid, olay, payload=None, severity="info"):
            izler.append((olay, payload))

    monkeypatch.setattr(apis, "_get_treatment_db", lambda: _DB())
    # kabin kamerası: sentetik kabin (kamera üst kapakta; plaka `plaka` konumunda; duruş `R` / `t` — "kamera oynadı" için değişir)
    K, D = sh.ic_parametre()
    R, t = sh.poz()
    sahne = {"plaka": SOL, "plaka_var": True, "R": R, "t": t}
    monkeypatch.setattr(
        kk,
        "kare_al",
        lambda *a, **k: {
            "indeks": secim["indeks"],
            "kimlik": secim.get("kimlik"),
            "genislik": sh.W,
            "yukseklik": sh.H,
            "image_base64": _jpeg(
                sh.ciz(sahne["R"], sahne["t"], K, D, plaka=sahne["plaka"], plaka_var=sahne["plaka_var"])
            ),
        },
    )
    snap_cache = dict(air._ai_organ_cache)
    snap = (air._ai_hedef_modeli, air._ai_organ_id, air._ai_owner_client)
    air._ai_loop_active = False
    air._ai_hazirlik_active = False

    def taze(model: str, hedef_id: int = 1):
        air._ai_hedef_modeli = model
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

    yield {
        "air": air,
        "hedef": hedef,
        "client": TestClient(apis.app),
        "taze": taze,
        "izler": izler,
        "kok": tmp_path,
        "secim": secim,
        "sahne": sahne,
        "K": K,
        "D": D,
        "R": R,
        "t": t,
    }
    air._ai_loop_active = False
    air._ai_organ_cache.clear()
    air._ai_organ_cache.update(snap_cache)
    air._ai_hedef_modeli, air._ai_organ_id, air._ai_owner_client = snap


#: KD-2: kalibrasyon kabinin İKİ YANINDA (sol / sağ) iki konumla; doğrulama başka yerde.
SOL, SAG, BASKA = (115.0, -32.5), (-110.0, -32.5), (40.0, 30.0)


def _kare(e, plaka) -> dict:
    e["sahne"]["plaka"] = plaka
    k = e["client"].post("/api/ai/pro/kalibrasyon/kare", json={}).json()
    assert k["plaka"]["bulundu"] is True, k["plaka"]
    return k


def _olcumler(plaka, *, bozuk_kose=False, n=4):
    """Numaralı köşelerin (1 ön-sol, 2 ön-sağ, 3 arka-sağ, 4 arka-sol — görüntünün üstü arka) GERÇEK cetvel ölçüsü."""
    olc = sh.olcum_cm(sh.koseler(*plaka))
    if bozuk_kose:
        olc[2] = (olc[2][0] + 5.0, olc[2][1])
    sec = [0, 2] if n == 2 else list(range(4))
    return [{"solCm": o[0], "onCm": o[1]} if i in sec else None for i, o in enumerate(olc)]


def _govde(e, kareler, *, lens_fark_cm=0.0, bozuk_kose=False, n=4):
    """`kareler`: [(kare kimliği, plaka)]."""
    sol, on, taban = sh.lens_cm()
    return {
        "konumlar": [
            {"kareKimligi": kim, "olcumler": _olcumler(pl, bozuk_kose=bozuk_kose and i == 0, n=n)}
            for i, (kim, pl) in enumerate(kareler)
        ],
        "lens": {"solCm": sol + lens_fark_cm, "onCm": on, "tabanCm": taban},
        "plakaYuksekligiCm": 2.0,
    }


def _iki_kare(e):
    return [(_kare(e, SOL)["kareKimligi"], SOL), (_kare(e, SAG)["kareKimligi"], SAG)]


def _kalibre(e) -> dict:
    r = e["client"].post("/api/ai/pro/kalibrasyon/kaydet", json=_govde(e, _iki_kare(e)))
    assert r.status_code == 200, r.text
    return r.json()

# -*- coding: utf-8 -*-
"""`test_KD_sabit_duzlem_kalibrasyonu` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import numpy as np
import pytest

from pemf_testkit import sabit_duzlem_sahne as sh


class _SahteEM:
    """PetriPredictor / PhantomPredictor.predict sözleşmesi — model çağrı sınırında sahte."""

    def predict(self, x, y, z, organ_id, achieved_B, duty_sum):
        d = {f"D{k}": 0.5 for k in range(1, 8)}
        d.update({f"P{k}": 100.0 for k in range(1, 8)})
        d.update(result_E_healthy=0.1, result_E_cancer=0.1, result_E_avg=0.1)
        return d


def _sd():
    from pemf_ai.cv_ortak import sabit_duzlem

    return sabit_duzlem


def _undistort(kare, K, D):
    from pemf_ai.cv_ortak.coord_transform import CameraIntrinsics, undistort_image

    return undistort_image(kare, CameraIntrinsics(K, D, (kare.shape[1], kare.shape[0]), 0.0))


def _kal(sonuc_ya_da_poz, K, D, boyut, *, duzlem_y, indeks=1, npz_sha=None, fantom=None):
    """Kalibrasyon sözlüğü — `kalibrasyon_coz` sonucundan ya da bilinen (R, t)'den."""
    sd = _sd()
    if isinstance(sonuc_ya_da_poz, dict):
        R, t, izd = sonuc_ya_da_poz["R"], sonuc_ya_da_poz["t_mm"], sonuc_ya_da_poz["izdusum_hatasi_px"]
    else:
        R, t = (np.asarray(v, dtype=np.float64) for v in sonuc_ya_da_poz)
        R, t, izd = R.tolist(), t.ravel().tolist(), 0.0
    kal = {
        "tarih": sd.zaman_damgasi(),
        "kamera": {"indeks": indeks, "genislik": int(boyut[0]), "yukseklik": int(boyut[1])},
        "ic_parametre": {
            "npz": sh.NPZ.name,
            "sha256": npz_sha if npz_sha is not None else sd.dosya_sha256(sh.NPZ),
            "K": np.asarray(K).tolist(),
            "D": np.asarray(D).ravel().tolist(),
        },
        "kabin_ext_cm": list(sh.EXT_CM),
        "duzlem_y_mm": float(duzlem_y),
        "R": R,
        "t_mm": t,
        "izdusum_hatasi_px": float(izd),
        "konumlar": [],
        "plaka": {"tur": 24, "yukseklik_mm": sh.PLAKA_YUK},
    }
    if fantom is not None:
        kal["fantom"] = fantom
    return kal


def _kaydet(kok, kal, ref_und=None, dislanan=()):
    sd = _sd()
    maske = None
    if ref_und is not None:
        maske = sd.cokgen_maskesi((ref_und.shape[1], ref_und.shape[0]), dislanan, genislet_px=40)
        oz = sd.sahne_ozniteligi_say(ref_und, maske)
        kal["referans"] = {"sahne_denetimi": oz >= sd.SAHNE_ASGARI_OZNITELIK, "oznitelik": oz}
    sd.kaydet(kok, kal, referans_bgr=ref_und, referans_maske=maske)
    return sd.yukle(kok)


def _petri(duzlem, tmp_path, *, kamera_indeksi=1, kosulsuz=False):
    from pemf_ai.inference_petri_dish.petri_cv_v2 import PetriCvPipeline, load_cabin_config

    yol = tmp_path / "yolo_ipucu_yok.onnx"
    yol.write_bytes(b"")
    pl = PetriCvPipeline(
        load_cabin_config(None),
        yolo_model_path=yol,
        yolo_device="cpu",
        duzlem=duzlem,
        kamera_indeksi=kamera_indeksi,
        kosulsuz=kosulsuz,
    )
    pl.yolo = None  # plaka kipinde YOLO yalnız ipucu → Hough + ECC
    pl._predictor = _SahteEM()
    return pl


#: KD-2: kalibrasyonun iki konumu (kabinin İKİ YANI — sol halka / sağ halka benzeri) ve doğrulama konumu (mm, plaka merkezi X / Z).
SOL_KONUM, SAG_KONUM, BASKA = (115.0, -32.5), (-110.0, -32.5), (60.0, 20.0)


@pytest.fixture(scope="module")
def sentetik():
    """Bilinen K / D / duruş + plaka iki yanda → `kalibrasyon_coz` (gerçek ürün yolu: kuyu pikselleri izdüşümle, ölçüler cm)."""
    sd = _sd()
    K, D = sh.ic_parametre()
    R, t = sh.poz()
    konumlar = [sh.konum(R, t, K, D, *SOL_KONUM), sh.konum(R, t, K, D, *SAG_KONUM)]
    r = sd.kalibrasyon_coz(konumlar=konumlar, K=K, D=D, boyut=(sh.W, sh.H), ext_cm=sh.EXT_CM, lens_cm=sh.lens_cm())
    px = sh.izdusum(R, t, sh.koseler(*SOL_KONUM), K, D)
    kare1 = sh.ciz(R, t, K, D, plaka=SOL_KONUM)
    return {"K": K, "D": D, "R": R, "t": t, "px": px, "r": r, "kare1": kare1, "konumlar": konumlar}


def _sentetik_kayit(tmp_path, s, *, referans=True, ek=None):
    sd = _sd()
    kal = _kal(s["r"], s["K"], s["D"], (sh.W, sh.H), duzlem_y=s["r"]["duzlem_y_mm"])
    kal.update(ek or {})
    hm = sd.DuzlemHaritasi(kal)
    import cv2

    poly = cv2.undistortPoints(s["px"].reshape(-1, 1, 2), s["K"], s["D"], P=hm.K_yeni).reshape(-1, 2)
    und = _undistort(s["kare1"], s["K"], s["D"])
    return _kaydet(tmp_path, kal, und if referans else None, [poly])

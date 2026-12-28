# -*- coding: utf-8 -*-
"""`test_KK1_kabin_kalibrasyon_PAKETI_ve_KIMLIK` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

import numpy as np

from pemf_testkit import kok
from pemf_testkit import sabit_duzlem_sahne as sh

KOK = kok()
ORNEK_ALAN = KOK / "backend" / "server" / "tests" / "veri" / "odak_kalibrasyon_ornek.json"
KART_A = {"tur": "stlink-sn", "deger": "066DFF565251887067064422", "vidpid": "0483:374B"}


def _pk():
    from pemf_backend.cabin import kabin_kalibrasyon_paketi

    return kabin_kalibrasyon_paketi


def _sd():
    from pemf_ai.cv_ortak import sabit_duzlem

    return sabit_duzlem


def _duzlem_yaz(kok: Path, lens=(26.0, 11.5, 36.5), tohum: int = 7) -> dict:
    """Geçerli düzlem kalibrasyonu + referans kare — ürünün KENDİ yazıcısıyla (`sabit_duzlem.kaydet`)."""
    sd = _sd()
    K, D = sh.ic_parametre()
    R, t = sh.poz()
    kal = {
        "tarih": "2026-11-13T14:45:00",
        "kamera": {
            "indeks": 1,
            "genislik": sh.W,
            "yukseklik": sh.H,
            "kimlik": {"ad": "FHD Camera", "vidpid": "1BCF:2C99"},
        },
        "ic_parametre": {
            "npz": sh.NPZ.name,
            "sha256": sd.dosya_sha256(sh.NPZ),
            "K": np.asarray(K).tolist(),
            "D": np.asarray(D).ravel().tolist(),
        },
        "kabin_ext_cm": list(sh.EXT_CM),
        "duzlem_y_mm": -155.0,
        "R": np.asarray(R).tolist(),
        "t_mm": np.asarray(t).ravel().tolist(),
        "izdusum_hatasi_px": 1.2,
        "konumlar": [],
        "olculen_lens_cm": None if lens is None else {"sol": lens[0], "on": lens[1], "taban": lens[2]},
        "referans": {"sahne_denetimi": True, "oznitelik": 400},
    }
    rng = np.random.default_rng(tohum)
    ref = rng.integers(0, 255, size=(120, 160, 3), dtype=np.uint8)
    return sd.kaydet(kok, kal, referans_bgr=ref)


def _alan_yaz(kok: Path) -> bytes:
    k = kok / "kabin_kalibrasyonu"
    k.mkdir(parents=True, exist_ok=True)
    veri = ORNEK_ALAN.read_bytes()
    (k / "alan_kalibrasyonu.json").write_bytes(veri)
    return veri


def _tam(kok: Path) -> dict[str, bytes]:
    _alan_yaz(kok)
    _duzlem_yaz(kok)
    return _pk().mevcut_dosyalar(kok)


def _zip(girdiler, kunye=None, *, kunye_ham: bytes | None = None) -> bytes:
    """Elle zip: girdiler = [(ad, bayt)] ya da [(ZipInfo, bayt)]; künye verilirse önce o."""
    t = io.BytesIO()
    with zipfile.ZipFile(t, "w", compression=zipfile.ZIP_STORED) as z:
        if kunye_ham is not None:
            z.writestr("kunye.json", kunye_ham)
        elif kunye is not None:
            z.writestr("kunye.json", json.dumps(kunye))
        for ad, v in girdiler:
            z.writestr(ad, v)
    return t.getvalue()


def _kunye(_d: dict[str, bytes], **ek) -> dict:
    pk = _pk()
    k = pk.kunye_olustur(_d, kabin_kimligi=ek.pop("kabin", None), uygulama_surumu="1.9.54", zaman="2026-11-27T01:00:00")
    k.update(ek)
    return k

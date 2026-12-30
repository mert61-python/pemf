# -*- coding: utf-8 -*-
"""`test_R4B3_small_camera_shift_check_markers_opens_lock` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import cv2
import numpy as np
import pytest

from pemf_testkit import ka_fixture_helper as fy

KARE = {
    "indeks": 0,
    "kimlik": {"ad": "Kabin Kamerası", "vidpid": "VID_046D&PID_0825"},
}  # 2.4.5: kimliksiz kamera otomatik yazmaz
#: (eksen, derece) — kameranın kendi merkezi etrafında dönmesi. Bu karede sahne 12,8–20,3 px, poz farkı 5,9–9,4 mm (iki eşiğin ARASI).
KUCUK_KAYMALAR = [((1, 0, 0), 0.7), ((0, 1, 0), 0.7), ((0, 1, 0), -0.7)]


def _kik():
    from pemf_backend.cabin import cabin_marker_pos

    return cabin_marker_pos


def _sd():
    from pemf_ai.cv_common import fixed_plane

    return fixed_plane


def _dondur(bgr, eksen, derece):
    """HAM kare, kamera merkezi etrafında `derece` dönmüş (bozulma dahil)."""
    intr = fy.intr()
    dR, _ = cv2.Rodrigues(np.deg2rad(derece) * np.asarray(eksen, float) / np.linalg.norm(eksen))
    h, w = bgr.shape[:2]
    u, v = np.meshgrid(np.arange(w), np.arange(h))
    n = cv2.undistortPoints(np.stack([u, v], -1).reshape(-1, 1, 2).astype(np.float64), intr.K, intr.D).reshape(-1, 2)
    r = np.c_[n, np.ones(len(n))] @ dR
    p, _ = cv2.projectPoints(r.reshape(-1, 1, 3), np.zeros(3), np.zeros(3), intr.K, intr.D)
    m = p.reshape(h, w, 2).astype(np.float32)
    return cv2.remap(bgr, m[..., 0], m[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


@pytest.fixture(scope="module")
def ham():
    return fy.kare(fy.DOGRU[0])


@pytest.fixture()
def kok(monkeypatch, tmp_path, ham):
    """Kabin konumu ürünün KENDİ yoluyla yazılmış (poz + referans kare) geçici veri kökü."""
    import pemf_backend.ai.ai_pro_target as hedef

    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    izler = []
    monkeypatch.setattr(_kik(), "_denetim_izi", lambda olay, yuk: izler.append(olay) or True)
    _kik()._aday.clear()
    o = _kik().guncelle([ham, ham, ham], dict(KARE), kaynak="ekran")
    assert o["yazildi"] is True and o["kameraOynadi"] is False, o
    kal, hata = _sd().yukle(tmp_path)
    assert hata is None and kal["referans"]["sahne_denetimi"] is True and kal["_referans_gri"] is not None
    izler.clear()
    yield {"yol": tmp_path, "izler": izler}
    _kik()._aday.clear()


def _dosya(kok) -> bytes:
    return (kok["yol"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").read_bytes()


def _kapi(kok, bgr) -> tuple[list[str], float | None]:
    """Hatların kare başına koştuğu GERÇEK sabit sahne denetimi → (engel kodları, kayma px)."""
    sd = _sd()
    h, w = bgr.shape[:2]
    kd = sd.kare_hazirla(sd.yukle(kok["yol"]), kare_boyutu=(w, h), kamera_indeksi=0)
    sd.sahne_denetle(kd, fy.duzelt(bgr))
    return [e.split(":")[0] for e in kd.engeller], (kd.olcum.get("sahne") or {}).get("kayma_px")

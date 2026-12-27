# -*- coding: utf-8 -*-
"""`test_DI3_ikiz_kamera_sunucu` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import threading
import time

import cv2
import numpy as np
import pytest


def _desen(w, h):
    """Düzgün (sıkıştırılabilir) renkli desen — her piksel farklı, kare kimliği renk kanalında."""
    x = np.linspace(0, 255, w, dtype=np.float32)[None, :]
    y = np.linspace(0, 255, h, dtype=np.float32)[:, None]
    k = np.zeros((h, w, 3), np.uint8)
    k[..., 0] = x.astype(np.uint8)
    k[..., 1] = y.astype(np.uint8)
    k[..., 2] = ((x + y) / 2).astype(np.uint8)
    return k


class _SahteKamera:
    """En alt kat: `cv2.VideoCapture` yerine. Açılış sayısı / indeks kaydı; `read` istenen boyutta desen verir (izin gelene dek kare YOK)."""

    def __init__(self, boyut=(1920, 1080)):
        self.boyut = boyut
        self.acilan: list = []
        self.birakilan = 0
        self.izin = threading.Event()
        self.izin.set()

    def __call__(self, indeks, *a):
        self.acilan.append(indeks)
        dis = self

        class _Cap:
            def isOpened(self):  # noqa: N802
                return True

            def set(self, *a):
                return True

            def get(self, *a):
                return 0.0

            def read(self):
                if not dis.izin.is_set():
                    time.sleep(0.005)
                    return False, None
                return True, _desen(*dis.boyut)

            def release(self):
                dis.birakilan += 1

        return _Cap()


@pytest.fixture
def kk(monkeypatch, tmp_path):
    """Gerçek `kabin_kamerasi`, veri kökü testin dizini, seçim conftest'in `PEMF_KABIN_KAMERASI=0`ı; sahte kamera GERÇEK cv2'nin
    `VideoCapture`ı yerine (ürün kodu cv2'yi kendisi içe aktarsa da gerçek kamera AÇILMAZ). Her testten sonra canlı oturum kapanır."""
    from pemf_backend.cabin import kabin_kamerasi as m

    monkeypatch.setenv("PEMF_KABIN_KAMERASI", "0")
    monkeypatch.setattr(m, "_veri_koku", lambda: tmp_path)
    kam = _SahteKamera()
    monkeypatch.setattr(cv2, "VideoCapture", kam)
    monkeypatch.setattr(m, "_paylasilan", None)
    monkeypatch.setattr(m, "_paylasim_istegi", float("-inf"))
    m.kam = kam
    yield m
    m.canli_durdur()
    assert not m.canli_acik()


@pytest.fixture
def ik(monkeypatch):
    from pemf_backend.field import ikiz_kamera

    monkeypatch.setattr(ikiz_kamera, "_harita_onbellek", {})
    monkeypatch.setattr(ikiz_kamera, "_kamera_kalibrasyonu", lambda: None)
    return ikiz_kamera


# ═════════════════════════════════ 3. uçlar ═════════════════════════════════════════════════════════════════════════════════════
@pytest.fixture
def api():
    from pemf_backend.api import api_server

    return api_server

# -*- coding: utf-8 -*-
"""`test_T2D2_kabin_kamerasi_SECIMI_ve_1080p` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import numpy as np
import pytest


class _SahteCv2:
    """En alt kat: `VideoCapture(i)` çağrılarını ve kamera üzerindeki çağrı SIRASINI kaydeder. MSMF gibi: ilk `read()`'den SONRA
    çözünürlük değişimi hata verir. `acik` = açılabilen indeksler.
    KD madde 0 (ölçülen sürücü davranışı, Pusat + dahili HP): istemeden kare 640×480; istenen boyut desteklenen modlardan İSTEĞİ AŞMAYAN
    en büyüğüne iner (9999×9999 → 1920×1080; yükseltme YOK)."""

    MODLAR = ((640, 480), (1280, 720), (1920, 1080))

    CAP_PROP_FRAME_WIDTH = 3
    CAP_PROP_FRAME_HEIGHT = 4
    IMWRITE_JPEG_QUALITY = 1

    def __init__(self, acik=(0, 1)):
        self.acik = set(acik)
        self.acilan: list[int] = []
        self.capler: list = []

    def VideoCapture(self, i):  # noqa: N802 — cv2 API adı
        self.acilan.append(i)
        cv = self

        class _Cap:
            def __init__(self):
                self.indeks, self.sira, self.okundu = i, [], False
                self.boyut = [640, 480]
                self.istek = [10**6, 10**6]  # yalnız bir eksen istenirse diğeri sınırlamaz

            def isOpened(self):  # noqa: N802
                return i in cv.acik

            def set(self, prop, deger):
                if self.okundu:
                    raise RuntimeError("(-215) _step >= minstep — akış başladıktan sonra çözünürlük değişimi")
                self.sira.append(("set", prop, deger))
                if prop not in (3, 4):  # KA KP7: odak / pozlama yazımı çözünürlüğü değiştirmez
                    return True
                self.istek[0 if prop == 3 else 1] = int(deger)
                uygun = [m for m in cv.MODLAR if m[0] <= self.istek[0] and m[1] <= self.istek[1]]
                self.boyut = list(max(uygun) if uygun else cv.MODLAR[0])
                return True

            def get(self, prop):
                return float(self.boyut[0 if prop == 3 else 1]) if prop in (3, 4) else 0.0

            def read(self):
                self.okundu = True
                self.sira.append(("read",))
                return True, np.zeros((self.boyut[1], self.boyut[0], 3), dtype=np.uint8)

            def release(self):
                self.sira.append(("release",))

        c = _Cap()
        self.capler.append(c)
        return c

    @staticmethod
    def resize(kare, boyut):
        return np.zeros((boyut[1], boyut[0], 3), dtype=np.uint8)

    @staticmethod
    def imencode(_uz, _kare, _p=None):
        return True, np.frombuffer(b"\xff\xd8sahte", dtype=np.uint8)


@pytest.fixture
def veri(monkeypatch, tmp_path):
    """Seçim yok (conftest'in süit çapı `PEMF_KABIN_KAMERASI=0` değişkeni SİLİNİR), veri kökü testin geçici dizini."""
    from pemf_backend.cabin import kabin_kamerasi as kk

    monkeypatch.delenv("PEMF_KABIN_KAMERASI", raising=False)
    monkeypatch.setattr(kk, "_veri_koku", lambda: tmp_path)
    return kk, tmp_path

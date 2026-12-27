# -*- coding: utf-8 -*-
"""KA KP7 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — SABİT ODAK (+ POZLAMA SIFIRLAMA).

ÖLÇÜLDÜ (KA1): elle odak taramasında 150 aydınlık 13 sahnenin 13'ünde en net; otomatik odak P sahnelerinde 4–5 kat bulanık (kedi
sahnelerinde otomatik odak kareleri bulanık). Ayarlar sürücüde KALICI → önceki programın bıraktığı elle pozlama da sıfırlanmalı.
SÖZLEŞME: `kamera_ac` (tek giriş noktası: tek kare / canlı / AI Pro) İLK okumadan ÖNCE çözünürlük → AUTOFOCUS 0 → FOCUS 150 →
AUTO_EXPOSURE otomatik (0.75; tutmazsa 1); `kabin_kamerasi.json` `"ayar"` odak / pozlama verirse onlar (pozlama elle 0.25 + EXPOSURE);
odak geri okuması 150 ± 5 değilse günlük + AUTOFOCUS 1 (geri dönüş). Ayar hatası kamerayı DÜŞÜRMEZ. Kamera sahte (kayıt tutar).
"""

from __future__ import annotations

import json
import logging

import numpy as np
import pytest


class _Cv2:
    CAP_PROP_FRAME_WIDTH, CAP_PROP_FRAME_HEIGHT = 3, 4
    CAP_PROP_AUTOFOCUS, CAP_PROP_FOCUS, CAP_PROP_AUTO_EXPOSURE, CAP_PROP_EXPOSURE = 39, 28, 21, 15
    IMWRITE_JPEG_QUALITY = 1

    def __init__(self, *, odak_geri=None, pozlama_geri=0.75, set_hatasi=False):
        self.odak_geri, self.pozlama_geri, self.set_hatasi = odak_geri, pozlama_geri, set_hatasi
        self.capler = []

    def imencode(self, uzanti, k, ayar):
        return True, np.frombuffer(b"\xff\xd8sahte", np.uint8)

    def VideoCapture(self, i):  # noqa: N802
        cv = self

        class _Cap:
            def __init__(self):
                self.sira, self.deger = [], {}

            def isOpened(self):  # noqa: N802
                return True

            def set(self, prop, deger):
                if cv.set_hatasi and prop not in (3, 4):
                    raise RuntimeError("sürücü özelliği desteklemiyor")
                self.sira.append(("set", prop, float(deger)))
                self.deger[prop] = float(deger)
                return True

            def get(self, prop):
                if prop == 28:
                    return self.deger.get(28, 0.0) if cv.odak_geri is None else cv.odak_geri
                if prop == 21:
                    return cv.pozlama_geri
                return 0.0

            def read(self):
                self.sira.append(("read",))
                return True, np.zeros((8, 8, 3), np.uint8)

            def release(self):
                self.sira.append(("release",))

        c = _Cap()
        cv.capler.append(c)
        return c


@pytest.fixture
def kk(monkeypatch, tmp_path):
    from pemf_backend.cabin import kabin_kamerasi

    monkeypatch.delenv("PEMF_KABIN_KAMERASI", raising=False)
    monkeypatch.setattr(kabin_kamerasi, "_veri_koku", lambda: tmp_path)
    kabin_kamerasi.kamera_sec(1)
    return kabin_kamerasi


def _ayar(kk, tmp_path, **ayar):
    yol = tmp_path / kk.KAMERA_DOSYASI
    d = json.loads(yol.read_text(encoding="utf-8"))
    d["ayar"] = ayar
    yol.write_text(json.dumps(d), encoding="utf-8")


def _setler(cap):
    return [a for a in cap.sira if a[0] == "set"]


def test_KRITIK_PINLER():
    from pemf_backend.cabin import kabin_kamerasi as k

    assert (k.SABIT_ODAK, k.ODAK_GERI_OKUMA_PAYI, k.OTOMATIK_POZLAMA, k.ELLE_POZLAMA) == (150, 5, (0.75, 1.0), 0.25)


def test_KRITIK_ILK_okumadan_ONCE_cozunurluk_SONRA_sabit_odak_ve_OTOMATIK_pozlama(kk):
    cv = _Cv2()
    cap, _i = kk.kamera_ac(cv)
    cap.read()
    oku = cap.sira.index(("read",))
    assert cap.sira[:oku] == [
        ("set", 3, 9999.0),
        ("set", 4, 9999.0),
        ("set", 39, 0.0),
        ("set", 28, 150.0),
        ("set", 21, 0.75),
    ], cap.sira


def test_KRITIK_odak_GERI_OKUNMAZSA_otomatik_odaga_DONER_ve_GUNLUK(kk, caplog):
    cv = _Cv2(odak_geri=0.0, pozlama_geri=0.0)
    with caplog.at_level(logging.WARNING, logger="pemf_backend.cabin.kabin_kamerasi"):
        cap, _i = kk.kamera_ac(cv)
    assert ("set", 39, 1.0) in _setler(cap) and ("set", 21, 1.0) in _setler(cap), cap.sira
    assert "OTOMATIK odak (desteklenmiyor)" in caplog.text  # TE-5: yalnız durum değişince tek satır


def test_ayar_dosyasindan_ODAK_ve_ELLE_pozlama(kk, tmp_path):
    _ayar(kk, tmp_path, odak=120, pozlama=-4)
    cap, _i = kk.kamera_ac(_Cv2())
    assert _setler(cap)[2:] == [("set", 39, 0.0), ("set", 28, 120.0), ("set", 21, 0.25), ("set", 15, -4.0)], cap.sira


@pytest.mark.parametrize("ayar", [{"odak": 300, "pozlama": 2}, {"odak": True, "pozlama": "x"}, "bozuk"])
def test_gecersiz_ayar_YOK_sayilir(kk, tmp_path, ayar):
    yol = tmp_path / kk.KAMERA_DOSYASI
    d = json.loads(yol.read_text(encoding="utf-8"))
    d["ayar"] = ayar
    yol.write_text(json.dumps(d), encoding="utf-8")
    assert kk.kamera_ayari() == {}


def test_ayar_dosyasi_YOK_ya_da_BOZUK(kk, tmp_path):
    (tmp_path / kk.KAMERA_DOSYASI).write_text("{bozuk", encoding="utf-8")
    assert kk.kamera_ayari() == {}
    (tmp_path / kk.KAMERA_DOSYASI).write_text("[1]", encoding="utf-8")
    assert kk.kamera_ayari() == {}


def test_ayar_HATASI_kamerayi_DUSURMEZ(kk, caplog):
    cap, _i = kk.kamera_ac(_Cv2(set_hatasi=True))
    assert cap.isOpened() and cap.read()[0] is True
    assert "sabit odak / pozlama uygulanamadi" in caplog.text


def test_tek_kare_yolu_da_AYNI_giristen(kk, monkeypatch):
    monkeypatch.setattr(kk, "KARE_KARARLILIK_SN", 0.0)
    cv = _Cv2()
    assert kk.kare_al(cv) is not None
    assert ("set", 28, 150.0) in _setler(cv.capler[-1])

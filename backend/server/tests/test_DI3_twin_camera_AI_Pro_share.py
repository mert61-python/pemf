# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI3 (istem 98 · Y436 "AI Pro okuyucusunu paylaşır", plan §3 · [ÖNERİLEN UYGULANDI] S-DI.4) — AI Pro hazırlık / seans döngüsü okuduğu
karenin REFERANSINI `cabin_camera` yuvasına yazar (`ai_router._ikize_paylas`, tek satır kanca); dijital ikiz kamera ucu AI Pro sürerken
kamerayı İKİNCİ KEZ AÇMADAN yalnız bu yuvadan okur.

KAPI:
  * AI Pro sürerken ikiz istekleri: `VideoCapture` açılış sayısı 1 (AI Pro'nunki), ikiz AI Pro'nun okuduğu GÜNCEL kareyi alır, AI Pro'nun
    karesi DEĞİŞMEZ, AI Pro her kareyi okur / önizlemesini yayınlar (akış kesilmez; döngünün kendi uykuları dışında bekleme yok).
  * Kanca hata fırlatsa da döngü SÜRER (hazırlık + seans): bütün kareler okunur, kamera bırakılır, bayrak iner.
Döngüler test iş parçacığında eşzamanlı; kamera sahte (`ai_router.cv2.VideoCapture`), `ai_router.time` sahte (uyku kaydı) — aparat
`test_KP_ai_router_ai_pro_loops.py` ile aynı.
"""

from __future__ import annotations

import base64
import time
import types

import cv2
import numpy as np
import pytest
from pemf_backend.api import ai_router as air

from pemf_testkit import ai_pro_rig as ap

_GERCEK_LOKALIZE = air._localize_organ


class _Kamera:
    def __init__(self, kareler, bitir):
        self.kareler = list(kareler)
        self.bitir = bitir
        self.okunan = 0
        self.birakildi = False

    def isOpened(self):  # noqa: N802
        return True

    def set(self, *a):
        return True

    def get(self, *a):
        return 0.0

    def read(self):
        self.okunan += 1
        kare = self.kareler.pop(0) if self.kareler else None
        if not self.kareler:
            self.bitir()
        return (kare is not None), kare

    def release(self):
        self.birakildi = True


def _kamera_kur(monkeypatch, kamera):
    acilan = []

    def _ac(indeks, *a):
        acilan.append(indeks)
        return kamera

    monkeypatch.setattr(air.cv2, "VideoCapture", _ac)
    return acilan


def _sahte_zaman(monkeypatch, uykular, her_uykuda=None):
    def _uyu(s):
        uykular.append(round(float(s), 2))
        if her_uykuda is not None:
            her_uykuda(len(uykular))

    monkeypatch.setattr(air, "time", types.SimpleNamespace(time=time.time, monotonic=time.monotonic, sleep=_uyu))


def _kare(deger):
    return np.full((540, 960, 3), deger, np.uint8)


@pytest.fixture
def yuva(monkeypatch):
    from pemf_backend.cabin import cabin_camera as kk
    from pemf_backend.field import twin_camera

    monkeypatch.setattr(kk, "_paylasilan", None)
    monkeypatch.setattr(kk, "_paylasim_istegi", float("-inf"))
    monkeypatch.setattr(twin_camera, "_kamera_kalibrasyonu", lambda: None)
    yield kk, twin_camera
    kk.canli_durdur()


def _hazirlik_kur(monkeypatch, kareler):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.api import api_server as api

    def _bitir():
        air._ai_hazirlik_active = False

    kamera = _Kamera(kareler, _bitir)
    acilan = _kamera_kur(monkeypatch, kamera)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "localize", lambda self, kare, oid: None)
    yayin = []
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda m: yayin.append(m))
    monkeypatch.setattr(air, "_localize_organ", _GERCEK_LOKALIZE)
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": False, "organ_id": -1, "at": 0.0})
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", True)
    monkeypatch.setattr(air, "_ai_hedef_modeli", "kedi")
    monkeypatch.setattr(air, "_AI_HAZIRLIK_YAYIN_ARALIK_S", 0.0)
    return kamera, acilan, yayin


def test_KRITIK_DI3_AI_Pro_HAZIRLIK_surerken_ikiz_YALNIZ_yuvadan_TEK_VideoCapture_kare_bozulmaz(yuva, monkeypatch):
    kk, ik = yuva
    k1, k2, k3 = _kare(10), _kare(120), _kare(240)
    k2_once = k2.copy()
    kamera, acilan, yayin = _hazirlik_kur(monkeypatch, [k1, k2, k3])
    ikiz = []

    def _her_uykuda(n):  # her AI Pro turunun sonunda ikiz bir kare ister (arayüzün 3 Hz isteği gibi)
        ikiz.append(ik.ikiz_kamera_karesi())

    uykular = []
    _sahte_zaman(monkeypatch, uykular, _her_uykuda)
    air._ai_hazirlik_loop()

    assert [g["durum"] for g in ikiz] == ["aiPro", "tamam", "kapali"], [g["durum"] for g in ikiz]
    # ikinci istek AI Pro'nun o turda okuduğu kareyi (k2) aldı: 960×540 → 640×360, renk korunmuş
    ham = base64.b64decode(ikiz[1]["kare"]["veri"])
    goruntu = cv2.imdecode(np.frombuffer(ham, np.uint8), cv2.IMREAD_COLOR)
    assert goruntu.shape == (360, 640, 3) and abs(float(goruntu.mean()) - 120.0) < 3.0
    assert np.array_equal(k2, k2_once), "ikiz AI Pro'nun karesini değiştirdi"
    assert acilan == [0], f"VideoCapture {len(acilan)} kez açıldı (ikiz kamerayı ikinci kez açtı)"
    assert not kk.canli_acik()
    assert kamera.okunan == 3 and len(yayin) == 3, "AI Pro kare akışı / önizlemesi kesildi"
    assert uykular == [0.05, 0.05, 0.05], f"döngüye bekleme eklendi: {uykular}"
    assert kamera.birakildi and air._ai_hazirlik_active is False


def test_KRITIK_DI3_kanca_HATA_verse_de_HAZIRLIK_dongusu_surer(yuva, monkeypatch):
    kk, _ = yuva
    kamera, acilan, yayin = _hazirlik_kur(monkeypatch, [_kare(1), _kare(2), _kare(3)])
    cagri = []

    def _patla(kare):
        cagri.append(kare)
        raise RuntimeError("yuva bozuk")

    monkeypatch.setattr(kk, "paylasilan_kare_yaz", _patla)
    uykular = []
    _sahte_zaman(monkeypatch, uykular)
    air._ai_hazirlik_loop()
    assert len(cagri) == 3 and kamera.okunan == 3 and len(yayin) == 3
    assert uykular == [0.05, 0.05, 0.05] and kamera.birakildi and air._ai_hazirlik_active is False


@pytest.fixture
def ns(monkeypatch, tmp_path):
    o = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    monkeypatch.setattr(o.air, "_localize_organ", _GERCEK_LOKALIZE)
    try:
        yield o
    finally:
        o.air._ai_loop_active = False
        o.geri()
        o.c.close()


class _Donanim:
    def __init__(self):
        self.cagri = []

    def update_coil(self, cid, *a, start=True, **k):
        self.cagri.append((cid, start))
        return True

    def calisan_bobin_durumu(self):
        return {}

    def stop_all_coils(self):
        return True


def test_KRITIK_DI3_SEANS_dongusu_kareyi_PAYLASIR_kanca_HATA_verse_de_surer(ns, yuva, monkeypatch):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.device import estop_latch

    kk, ik = yuva
    monkeypatch.setattr(ns.api.state, "hardware", _Donanim())
    ap.muhurlu_seans_yaz(ns.api)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)

    def _lokalize(self, kare, oid):
        raise RuntimeError("pose/PnP çözülemedi")

    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "localize", _lokalize)
    yayin = []
    monkeypatch.setattr(ns.api, "_ws_broadcast_sync", lambda m: yayin.append(m))
    k1, k2 = _kare(30), _kare(60)
    kamera = _Kamera([k1, k2], lambda: None)
    acilan = _kamera_kur(monkeypatch, kamera)
    paylasilan = []
    gercek_yaz = kk.paylasilan_kare_yaz

    def _yaz(kare):
        paylasilan.append(kare)
        if len(paylasilan) == 1:
            raise RuntimeError("yuva bozuk")
        gercek_yaz(kare)

    monkeypatch.setattr(kk, "paylasilan_kare_yaz", _yaz)
    kk.paylasilan_kare(1.0)  # ikiz istiyor
    uykular = []

    def _her_uykuda(n):  # iki kare okununca döngü biter (uyku sayısına bağlı değil)
        if kamera.okunan >= 2:
            ns.air._ai_loop_active = False

    _sahte_zaman(monkeypatch, uykular, _her_uykuda)
    monkeypatch.setattr(ns.air, "_ai_organ_id", 2)
    monkeypatch.setattr(ns.air, "_ai_relocalize", True)
    monkeypatch.setattr(ns.air, "_ai_hedef_modeli", "kedi")
    # süre bekçisi: başka testten kalan başlangıç / süre "süre doldu" çıkışı yaptırmasın (kümede ölçüldü — sıra bağımsız)
    monkeypatch.setattr(ns.air, "_ai_duration_min", 5)
    monkeypatch.setattr(ns.air, "_ai_started_at", time.monotonic())
    monkeypatch.setattr(ns.air, "_ai_dongu_no", 44)
    monkeypatch.setattr(ns.air, "_ai_loop_active", True)
    muhur = {"nesil": estop_latch.nesil(), "onay": "test-onay", "dongu": 44, "hedef": 0}
    ns.air._ai_pro_loop(muhur)

    assert len(paylasilan) == 2 and paylasilan[0] is k1 and paylasilan[1] is k2, (
        "seans döngüsü kareyi paylaşmadı / durdu"
    )
    assert kk._paylasilan[0] is k2, "yuvada AI Pro'nun son karesi yok"
    assert kamera.okunan == 2 and len(yayin) == 2 and acilan == [0]
    assert kamera.birakildi and ns.air._ai_loop_active is False

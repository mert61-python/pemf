# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI3 (istem 98 · Y436 "ayarla açılan") — dijital ikize CANLI KABİN KAMERASI: sunucu (`servers/ikiz_kamera.py` + `utils/kabin_kamerasi.py`).

SÖZLEŞME (sözleşme v2 §9 `pemf.ikiz.kamera`, plan §3):
  * Uçlar KİMLİKLİ: `/api/ikiz/kamera/{baslat,kare,durdur}` — uzak anahtarsız / eşleştirilmemiş LAN 401, kimlik katmanı yüklenemezken 503
    (FAIL-CLOSED; `/ikiz/` önek muafiyeti bunları AÇMAZ).
  * Canlı oturumun TÜKETİCİLERİ: ikiz `durdur` oturumu YALNIZ ikiz tutuyorsa kapatır; petri / fantom önizlemesininkine dokunmaz; ikiz
    katılınca kamera ikinci kez AÇILMAZ (tek `VideoCapture`).
  * AI Pro kamerayı tutarken `baslat` kamera AÇMAZ (`aiPro`), `kare` YALNIZ AI Pro'nun paylaştığı yuvadan okur (taze değilse `aiPro`).
    Yuva yalnız ikiz son `PAYLASIM_ISTEK_SN` içinde istediyse dolar — istenmiyorsa eski kare bellekte tutulmaz.
  * Kare ≤ 640×480 (oran korunur, büyütülmez), JPEG base64 ≤ ileti sınırı (kalite düşürülür; sığmazsa `hata`); kaynak kare DEĞİŞMEZ.
    Kabin kalibrasyonu varsa lens bozulması giderilir (tam çözünürlükte `cv2.undistort` + küçültmeyle aynı görüntü) ve `poz` (R, kamera
    merkezi, bu kare boyutunda iç parametreler) gelir; kenar oranı farklıysa / kalibrasyon yoksa `duzeltilmis` false + `poz` null.
  * KAYIT YOK: akış boyunca veri kökünde / TEMP'te yeni dosya 0, dosya yazma çağrısı 0, `cv2.imwrite` 0, günlükte base64 / JPEG imzası 0.
Sahte YALNIZ en alt katta: `cv2.VideoCapture` (kare üreten sayaçlı sahte kamera) — küçültme / düzeltme / JPEG gerçek OpenCV.
"""

from __future__ import annotations

import base64
import builtins
import logging
import os
import sys
import tempfile
import threading
import time
import types
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

KOK = Path(__file__).resolve().parents[1]
KAHIN = KOK / "tests" / "kahin" / "fk0_2026_12_03"
DOGRU = "DI3-dogru-anahtar-0123456789abcdef"
TUNEL = {"cf-connecting-ip": "203.0.113.47"}


def _bekle(kosul, sn=3.0):
    son = time.monotonic() + sn
    while time.monotonic() < son:
        if kosul():
            return True
        time.sleep(0.01)
    return kosul()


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
    from utils import kabin_kamerasi as m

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
    from servers import ikiz_kamera

    monkeypatch.setattr(ikiz_kamera, "_harita_onbellek", {})
    monkeypatch.setattr(ikiz_kamera, "_kamera_kalibrasyonu", lambda: None)
    return ikiz_kamera


@pytest.fixture
def kal():
    from ai_hub.cv_ortak import sabit_duzlem as sd

    k, hata = sd.yukle(KAHIN)
    assert k is not None and hata is None, hata
    return k


# ═════════════════════════════════ 1. canlı oturum tüketicileri + paylaşım yuvası (utils.kabin_kamerasi) ═════════════════════════
def test_KRITIK_DI3_ikiz_YALNIZ_kendi_actigi_oturumu_kapatir_ONIZLEMEninkine_dokunmaz(kk):
    kam = kk.kam
    kk.canli_birak("ikiz")  # oturum yok → sessiz
    # (a) oturumu yalnız ikiz açtı → ikiz ayrılınca kamera bırakılır
    assert kk.canli_baslat(sahip="ikiz") == {"indeks": 0, "acik": True}
    kk.canli_birak("ikiz")
    assert not kk.canli_acik() and _bekle(lambda: kam.birakilan == 1)
    # (b) önizleme açtı, ikiz katıldı → kamera ikinci kez AÇILMAZ; ikiz ayrılınca oturum SÜRER
    kk.canli_baslat()
    kk.canli_baslat(sahip="ikiz")
    assert kam.acilan == [0, 0], kam.acilan
    kk.canli_birak("ikiz")
    kk.canli_birak("ikiz")  # ikinci ayrılış etkisiz
    assert kk.canli_acik() and kam.birakilan == 1
    # (c) ikiz açtı, önizleme katıldı → ikiz ayrılınca önizleme için SÜRER; önizleme durdurunca kapanır
    kk.canli_durdur()
    kk.canli_baslat(sahip="ikiz")
    kk.canli_baslat()
    kk.canli_birak("ikiz")
    assert kk.canli_acik()
    kk.canli_durdur()
    assert not kk.canli_acik() and kam.acilan == [0, 0, 0]


def test_DI3_canli_son_kare_KAPALIYKEN_None_ILK_kare_yokken_bos_HAM_referans_ve_oturumu_canli_tutar(kk, monkeypatch):
    kam = kk.kam
    assert kk.canli_son_kare() is None
    kam.izin.clear()
    kk.canli_baslat(sahip="ikiz")
    assert kk.canli_son_kare() == (None, 0.0)
    kam.izin.set()
    assert _bekle(lambda: kk.canli_son_kare()[0] is not None)
    kare, zaman = kk.canli_son_kare()
    assert kare.shape == (1080, 1920, 3) and zaman > 0
    assert kk.canli_son_kare()[0] is kk._canli["kare"], "kopya değil, okuyucunun son karesi"
    # her çağrı oturumu canlı tutar; çağrı kesilince zaman aşımıyla kapanır ve kamera bırakılır
    monkeypatch.setattr(kk, "CANLI_ZAMAN_ASIMI_SN", 0.3)
    son = time.monotonic() + 0.8
    while time.monotonic() < son:
        assert kk.canli_son_kare() is not None, "istenirken oturum kapandı"
        time.sleep(0.05)
    assert _bekle(lambda: not kk.canli_acik(), 3.0) and _bekle(lambda: kam.birakilan == 1)


def test_KRITIK_DI3_paylasim_yuvasi_YALNIZ_ikiz_isterken_dolar_bayatlar_ve_bosalir(kk, monkeypatch):
    saat = {"t": 1000.0}
    monkeypatch.setattr(kk, "time", types.SimpleNamespace(monotonic=lambda: saat["t"]))
    kare = np.zeros((4, 4, 3), np.uint8)
    kk.paylasilan_kare_yaz(kare)
    assert kk._paylasilan is None, "ikiz istemeden kare saklandı"
    assert kk.paylasilan_kare(1.0) is None  # ilk istek: henüz yok, damga atılır
    kk.paylasilan_kare_yaz(kare)
    p = kk.paylasilan_kare(1.0)
    assert p is not None and p[0] is kare and p[1] == 1000.0, "referans (kopya değil) + zaman"
    saat["t"] += 1.5
    assert kk.paylasilan_kare(1.0) is None, "AI Pro kare almıyorken bayat kare verildi"
    saat["t"] += kk.PAYLASIM_ISTEK_SN - 0.1
    kk.paylasilan_kare_yaz(kare)
    assert kk._paylasilan is not None, "istek süresi içinde yazılmalı"
    saat["t"] += kk.PAYLASIM_ISTEK_SN + 1
    kk.paylasilan_kare_yaz(kare)
    assert kk._paylasilan is None, "ikiz artık istemiyor — eski kare bellekte kaldı"


# ═════════════════════════════════ 2. kare kodlama + düzeltme + poz (servers.ikiz_kamera.ikiz_karesi) ═══════════════════════════
def _coz(govde):
    ham = base64.b64decode(govde["kare"]["veri"])
    assert ham[:2] == b"\xff\xd8", "JPEG değil"
    return cv2.imdecode(np.frombuffer(ham, np.uint8), cv2.IMREAD_COLOR)


def test_KRITIK_DI3_kare_640x480_icine_KUCULUR_kaynak_DEGISMEZ_kalibrasyonsuz_POZ_null(ik):
    kaynak = _desen(1920, 1080)
    once = kaynak.copy()
    g = ik.ikiz_karesi(kaynak, time.monotonic() - 0.25, None)
    assert np.array_equal(kaynak, once), "AI Pro / canlı oturumun karesi değiştirildi"
    assert g["durum"] == "tamam" and g["duzeltilmis"] is False and g["poz"] is None
    k = g["kare"]
    assert (k["bicim"], k["genislik"], k["yukseklik"]) == ("jpeg", 640, 360)
    assert 200 <= k["yasMs"] < 5000
    assert _coz(g).shape == (360, 640, 3)
    assert len(k["veri"]) <= ik.AZAMI_BASE64
    # küçük kare BÜYÜTÜLMEZ; dikey kare yükseklikten sınırlanır
    assert ik.ikiz_karesi(_desen(320, 240), time.monotonic(), None)["kare"]["genislik"] == 320
    d = ik.ikiz_karesi(_desen(600, 1200), time.monotonic(), None)["kare"]
    assert (d["genislik"], d["yukseklik"]) == (240, 480)


def test_KRITIK_DI3_kalibrasyonla_DUZELTILIR_tam_cozunurluk_undistort_ile_AYNI_ve_POZ_kabin_cercevesinde(ik, kal):
    from ai_hub.cv_ortak import sabit_duzlem as sd

    hm = sd.DuzlemHaritasi(kal)
    kaynak = _desen(1920, 1080)
    g = ik.ikiz_karesi(kaynak, time.monotonic(), kal)
    assert g["duzeltilmis"] is True and (g["kare"]["genislik"], g["kare"]["yukseklik"]) == (640, 360)
    # tam çözünürlükte ürünün kendi düzeltmesi (`undistort_image` ile aynı K_yeni) + küçültme ≈ bizim küçük karede düzeltmemiz
    beklenen = cv2.resize(cv2.undistort(kaynak, hm.K, hm.D, None, hm.K_yeni), (640, 360), interpolation=cv2.INTER_AREA)
    fark = np.abs(_coz(g).astype(np.int16) - beklenen.astype(np.int16))[20:-20, 20:-20]
    assert float(fark.mean()) < 4.0, f"düzeltme tam çözünürlüktekinden farklı (ort. {fark.mean():.2f})"
    p = g["poz"]
    assert p["kalibrasyon"] == kal["butunluk"][:16]
    assert np.allclose(p["konumMm"], hm.C, atol=0.06) and np.allclose(p["konumMm"], kal["kamera_konumu_mm"], atol=1.0)
    assert np.allclose(p["R"], hm.R, atol=1e-6)
    s = 640 / 1920
    ic = p["ic"]
    assert np.allclose(
        [ic["fx"], ic["fy"], ic["cx"], ic["cy"]],
        [hm.K_yeni[0, 0] * s, hm.K_yeni[1, 1] * s, hm.K_yeni[0, 2] * s, hm.K_yeni[1, 2] * 360 / 1080],
        atol=0.01,
    )
    # sözleşmedeki izdüşüm formülü ürünün tam çözünürlük izdüşümüyle aynı noktayı verir (kabin tabanı merkezi)
    P = np.array([0.0, hm.duzlem_y_mm, 0.0])
    c = np.array(p["R"]) @ (P - np.array(p["konumMm"]))
    u, v = ic["fx"] * c[0] / c[2] + ic["cx"], ic["fy"] * c[1] / c[2] + ic["cy"]
    ct = hm.R @ P + hm.t
    ut, vt = hm.K_yeni[0, 0] * ct[0] / ct[2] + hm.K_yeni[0, 2], hm.K_yeni[1, 1] * ct[1] / ct[2] + hm.K_yeni[1, 2]
    assert abs(u - ut * s) < 0.5 and abs(v - vt * 360 / 1080) < 0.5


def test_DI3_duzeltme_haritasi_BIR_KEZ_kurulur_kalibrasyon_degisince_YENIDEN_oran_farkliysa_YOK(ik, kal, monkeypatch):
    kurulan = []
    gercek = cv2.initUndistortRectifyMap
    monkeypatch.setattr(cv2, "initUndistortRectifyMap", lambda *a: kurulan.append(a[4]) or gercek(*a))
    for _ in range(3):
        ik.ikiz_karesi(_desen(1920, 1080), time.monotonic(), kal)
    assert kurulan == [(640, 360)]
    ik.ikiz_karesi(_desen(1920, 1080), time.monotonic(), {**kal, "butunluk": "baska"})
    assert len(kurulan) == 2
    # 4:3 kare + 16:9 kalibrasyon → başka görüş alanı: düzeltme / poz YOK (ölçeklenmiş K yanlış olurdu)
    g = ik.ikiz_karesi(_desen(640, 480), time.monotonic(), kal)
    assert g["durum"] == "tamam" and g["duzeltilmis"] is False and g["poz"] is None and len(kurulan) == 2


def test_DI3_ileti_SINIRI_kalite_dusurulur_sigmazsa_HATA_kodlama_hatasi_HATA(ik, monkeypatch):
    rng = np.random.default_rng(7)
    gurultu = rng.integers(0, 256, (480, 640, 3), dtype=np.uint8)
    boy = {
        q: len(base64.b64encode(cv2.imencode(".jpg", gurultu, [cv2.IMWRITE_JPEG_QUALITY, q])[1].tobytes()))
        for q in (70, 55)
    }
    monkeypatch.setattr(ik, "AZAMI_BASE64", (boy[70] + boy[55]) // 2)
    g = ik.ikiz_karesi(gurultu, time.monotonic(), None)
    assert g["durum"] == "tamam" and len(g["kare"]["veri"]) == boy[55], "kalite 70 sığmadı → 55"
    monkeypatch.setattr(ik, "AZAMI_BASE64", 10)
    assert ik.ikiz_karesi(gurultu, time.monotonic(), None)["durum"] == "hata"
    monkeypatch.setattr(ik, "AZAMI_BASE64", 118_000)
    monkeypatch.setattr(cv2, "imencode", lambda *a: (False, None))
    h = ik.ikiz_karesi(_desen(64, 48), time.monotonic(), None)
    assert h["durum"] == "hata" and "kare" not in h and h["poz"] is None


def test_DI3_kamera_kalibrasyonu_VERI_KOKUNDEN_yoksa_None(monkeypatch, tmp_path):
    import shutil

    from servers import ai_pro_hedef, ikiz_kamera

    monkeypatch.setattr(ai_pro_hedef, "duzlem_veri_koku", lambda: tmp_path)
    assert ikiz_kamera._kamera_kalibrasyonu() is None
    shutil.copytree(KAHIN / "kabin_kalibrasyonu", tmp_path / "kabin_kalibrasyonu")
    k = ikiz_kamera._kamera_kalibrasyonu()
    assert k is not None and k["kamera"]["genislik"] == 1920


# ═════════════════════════════════ 3. uçlar ═════════════════════════════════════════════════════════════════════════════════════
@pytest.fixture
def api():
    from servers import api_server

    return api_server


@pytest.fixture
def kimlikli(monkeypatch, api):
    import servers.auth as auth

    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(auth, "_token", DOGRU)
    api._rl_hits.clear()
    yield auth
    api._rl_hits.clear()


UCLAR = (("post", "/api/ikiz/kamera/baslat"), ("get", "/api/ikiz/kamera/kare"), ("post", "/api/ikiz/kamera/durdur"))


def test_KRITIK_DI3_kamera_uclari_KIMLIK_ister_FAIL_CLOSED_503(api, kimlikli, kk, ik, monkeypatch):
    uzak = TestClient(api.app, client=("127.0.0.1", 51447), raise_server_exceptions=False)
    lan = TestClient(api.app, client=("192.168.1.20", 51448), raise_server_exceptions=False)
    for yontem, yol in UCLAR:
        assert getattr(uzak, yontem)(yol, headers=TUNEL).status_code == 401, yol
        assert getattr(lan, yontem)(yol).status_code == 401, yol
        govde = {"json": {}} if yontem == "post" else {}
        assert getattr(uzak, yontem)(yol, headers=dict(TUNEL, **{"X-API-Key": DOGRU}), **govde).status_code == 200, yol
    assert kk.kam.acilan == [0], "kimliksiz istek kamera açtı"
    monkeypatch.setattr(api, "_RL_REMOTE_MAX", 0)
    monkeypatch.setitem(sys.modules, "servers.auth", None)  # kimlik katmanı yüklenemiyor
    for yontem, yol in UCLAR:
        assert getattr(lan, yontem)(yol).status_code == 503, yol


def test_KRITIK_DI3_uc_akisi_baslat_kare_durdur_TEK_VideoCapture_ve_durum_kodlari(api, kk, ik):
    c = TestClient(api.app, client=("127.0.0.1", 51449))
    kk.kam.izin.clear()
    assert c.get("/api/ikiz/kamera/kare").json()["durum"] == "kapali"
    b = c.post("/api/ikiz/kamera/baslat", json={}).json()
    assert b["durum"] == "tamam" and b["poz"] is None and kk.canli_acik()
    assert c.get("/api/ikiz/kamera/kare").json()["durum"] == "bekliyor"
    kk.kam.izin.set()
    assert _bekle(lambda: c.get("/api/ikiz/kamera/kare").json()["durum"] == "tamam")
    g = c.get("/api/ikiz/kamera/kare").json()
    assert (g["kare"]["genislik"], g["kare"]["yukseklik"]) == (640, 360) and g["duzeltilmis"] is False
    assert c.post("/api/ikiz/kamera/baslat", json={}).json()["durum"] == "tamam"
    assert kk.kam.acilan == [0], "ikinci başlatma kamerayı yeniden açtı"
    assert c.post("/api/ikiz/kamera/durdur", json={}).json()["durum"] == "kapali"
    assert not kk.canli_acik() and _bekle(lambda: kk.kam.birakilan == 1)
    # petri / fantom önizlemesi açıkken ikiz katılıp ayrılınca önizlemenin oturumu SÜRER (kamera açık kalır)
    kk.canli_baslat()
    assert c.post("/api/ikiz/kamera/baslat", json={}).json()["durum"] == "tamam"
    assert c.post("/api/ikiz/kamera/durdur", json={}).json()["durum"] == "kapali"
    assert kk.canli_acik() and kk.kam.acilan == [0, 0] and kk.kam.birakilan == 1


def test_DI3_baslat_SECIMSIZ_MESGUL_ACILAMAZ_ve_beklenmeyen_hata_durumlari(api, kk, ik, monkeypatch, caplog):
    c = TestClient(api.app, client=("127.0.0.1", 51450))
    monkeypatch.delenv("PEMF_KABIN_KAMERASI")
    assert c.post("/api/ikiz/kamera/baslat", json={}).json()["durum"] == "secilmedi"
    monkeypatch.setenv("PEMF_KABIN_KAMERASI", "0")

    def _mesgul(*a, **k):
        raise kk.KameraMesgul()

    monkeypatch.setattr(kk, "canli_baslat", _mesgul)
    assert c.post("/api/ikiz/kamera/baslat", json={}).json()["durum"] == "aiPro"
    monkeypatch.setattr(kk, "canli_baslat", lambda *a, **k: None)
    assert c.post("/api/ikiz/kamera/baslat", json={}).json()["durum"] == "hata"

    def _patla(*a, **k):
        raise OSError("sürücü gizli-ayrinti")

    monkeypatch.setattr(kk, "canli_baslat", _patla)
    with caplog.at_level(logging.WARNING):
        assert c.post("/api/ikiz/kamera/baslat", json={}).json()["durum"] == "hata"
    assert "OSError" in caplog.text and "gizli-ayrinti" not in caplog.text
    assert kk.kam.acilan == []


def test_KRITIK_DI3_AI_Pro_SURERKEN_kamera_ACILMAZ_kare_YALNIZ_paylasilan_yuvadan(api, kk, ik, monkeypatch):
    from servers import ai_router as air

    c = TestClient(api.app, client=("127.0.0.1", 51451))
    monkeypatch.setattr(air, "_ai_loop_active", True)
    assert c.post("/api/ikiz/kamera/baslat", json={}).json()["durum"] == "aiPro"
    assert c.get("/api/ikiz/kamera/kare").json()["durum"] == "aiPro"  # yuva boş (ikiz şimdi istedi)
    ai_karesi = _desen(1920, 1080)
    once = ai_karesi.copy()
    kk.paylasilan_kare_yaz(ai_karesi)  # AI Pro döngüsünün kancası
    g = c.get("/api/ikiz/kamera/kare").json()
    assert g["durum"] == "tamam" and g["kare"]["genislik"] == 640
    assert np.array_equal(ai_karesi, once), "ikiz AI Pro'nun karesini değiştirdi"
    assert kk.kam.acilan == [] and not kk.canli_acik(), "AI Pro sürerken ikiz kamerayı açtı"
    monkeypatch.setattr(ik, "PAYLASIM_TAZELIK_SN", -1.0)  # AI Pro kare almıyor
    assert c.get("/api/ikiz/kamera/kare").json()["durum"] == "aiPro"
    # AI Pro bitti → normal yol (oturum yok → kapali; arayüz yeniden başlatır)
    monkeypatch.setattr(air, "_ai_loop_active", False)
    assert c.get("/api/ikiz/kamera/kare").json()["durum"] == "kapali"


def test_DI3_kare_hazirlanamazsa_HATA_gunlukte_yalniz_TUR(api, kk, ik, monkeypatch, caplog):
    c = TestClient(api.app, client=("127.0.0.1", 51452))
    kk.canli_baslat(sahip="ikiz")
    assert _bekle(lambda: (kk.canli_son_kare() or (None,))[0] is not None)

    def _patla(*a, **k):
        raise ValueError("kare-ayrintisi /9j/4AAQ")

    monkeypatch.setattr(ik, "ikiz_karesi", _patla)
    with caplog.at_level(logging.WARNING):
        g = c.get("/api/ikiz/kamera/kare").json()
    assert g["durum"] == "hata" and "ValueError" in caplog.text and "/9j/" not in caplog.text


def test_KRITIK_DI3_KAYIT_YOK_dosya_yazilmaz_TEMPte_veri_kokunde_yeni_dosya_yok_gunlukte_kare_yok(
    api, kk, ik, kal, monkeypatch, tmp_path, caplog
):
    gecici = tmp_path / "gecici"
    gecici.mkdir()
    monkeypatch.setenv("TEMP", str(gecici))
    monkeypatch.setenv("TMP", str(gecici))
    monkeypatch.setattr(tempfile, "tempdir", str(gecici))
    monkeypatch.setattr(ik, "_kamera_kalibrasyonu", lambda: kal)
    c = TestClient(api.app, client=("127.0.0.1", 51453))
    once = sorted(str(p) for p in tmp_path.rglob("*"))
    yazilan = []
    gercek_open = builtins.open

    def _izle(dosya, mod="r", *a, **k):
        if any(x in str(mod) for x in "wax+"):
            yazilan.append(str(dosya))
        return gercek_open(dosya, mod, *a, **k)

    monkeypatch.setattr(builtins, "open", _izle)
    monkeypatch.setattr(cv2, "imwrite", lambda *a, **k: yazilan.append(("imwrite", a[0])) or True)
    with caplog.at_level(logging.DEBUG):
        c.post("/api/ikiz/kamera/baslat", json={})
        assert _bekle(lambda: c.get("/api/ikiz/kamera/kare").json()["durum"] == "tamam")
        g = c.get("/api/ikiz/kamera/kare").json()
        c.post("/api/ikiz/kamera/durdur", json={})
    assert g["duzeltilmis"] is True and len(g["kare"]["veri"]) > 1000
    assert yazilan == [], f"kare akışı dosyaya yazdı: {yazilan}"
    assert sorted(str(p) for p in tmp_path.rglob("*")) == once, "veri kökünde / TEMP'te yeni dosya"
    assert "/9j/" not in caplog.text and g["kare"]["veri"][:40] not in caplog.text, "günlükte kare"
    assert os.listdir(gecici) == []


def test_KRITIK_DI3_D5_basit_POST_REDDEDILIR_kamera_ACILMAZ_akis_KESILMEZ(api, kk, ik):
    """D5 (CSRF benzeri basit POST): loopback / LAN jetonsuz yetkili → başka bir sayfanın ön-uçuşsuz POST'u (gövdesiz, text/plain, form)
    kamerayı AÇAMAZ ve ikizin akışını KESEMEZ (415 `jsonGerekli`); arayüzün JSON isteği çalışır."""
    c = TestClient(api.app, client=("127.0.0.1", 51454))
    for govde in ({}, {"content": b"{}", "headers": {"Content-Type": "text/plain"}}, {"data": {"a": "1"}}):
        r = c.post("/api/ikiz/kamera/baslat", **govde)
        assert r.status_code == 415 and r.json()["detail"] == {"kod": "jsonGerekli", "alan": ""}, govde
    assert kk.kam.acilan == [] and not kk.canli_acik(), "basit POST kamerayı açtı"
    assert c.post("/api/ikiz/kamera/baslat", json={}).json()["durum"] == "tamam"
    r = c.post("/api/ikiz/kamera/durdur", content=b"", headers={"Content-Type": "text/plain"})
    assert r.status_code == 415 and kk.canli_acik(), "basit POST ikiz akışını kesti"
    assert c.post("/api/ikiz/kamera/durdur", json={}).json()["durum"] == "kapali" and not kk.canli_acik()

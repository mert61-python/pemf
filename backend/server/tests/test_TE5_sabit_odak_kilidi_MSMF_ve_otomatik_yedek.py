# -*- coding: utf-8 -*-
"""TE-5 (istem 120 R1c · tezgâh 15-12 NOTLAR 85: kameranın 19 / 19 açılışında "kamera sabit odagi desteklemiyor (istenen 150.0, geri
okunan 0.0) — otomatik odaga donuldu").

KÖK (OpenCV 4.11 MSMF, `CvCapture_MSMF::readComplexPropery` makine kodundan): `get(CAP_PROP_FOCUS)` güncel değeri okusa da ardından
`GetRange` aynı değişkene VARSAYILANI yazıyor → her zaman varsayılan (0) döner; KP7'nin geri okuma denetimi MSMF'de hiç geçemiyordu ve
TUTAN kilidi her açılışta kendisi geri alıyordu (aynı kamera DirectShow'da 150'yi uygulayıp geri okuyor — KA1 09-12).
SÖZLEŞME: MSMF'de kanıt `set`in kabulüdür (reddedilirse otomatik); öteki arka uçlarda geri okuma denetimi AYNEN. Sabit odak kabul edilip
görüntü kararlılık süresi sonunda BULANIK kalırsa o süreçte otomatik odağa dönülür (kamera yeniden seçilince yeniden denenir); otomatik
odakta tek kare daha uzun bekler. Günlükte her açılışta aynı uyarı yerine değişince TEK satır; durum `GET /settings/kabin-kamerasi` →
`odak`. Kamera SAHTE (kayıt tutar); görüntü kalitesi kapısı GERÇEK.
"""

from __future__ import annotations

import logging
import types

import cv2
import numpy as np
import pytest

_RNG = np.random.default_rng(5)
NET = cv2.GaussianBlur(_RNG.integers(60, 200, (540, 960, 3), dtype=np.uint8), (3, 3), 0)
BULANIK = cv2.GaussianBlur(NET, (0, 0), 9)


class _MsmfCv2:
    """OpenCV 4.11 MSMF gibi: `set` kabulü döndürür, odak `get`i HER ZAMAN varsayılan 0.0. `odakta_net(deger, af)` → kare net mi."""

    CAP_PROP_FRAME_WIDTH, CAP_PROP_FRAME_HEIGHT = 3, 4
    CAP_PROP_AUTOFOCUS, CAP_PROP_FOCUS, CAP_PROP_AUTO_EXPOSURE, CAP_PROP_EXPOSURE = 39, 28, 21, 15
    IMWRITE_JPEG_QUALITY = 1

    def __init__(self, *, kabul=True, arka_uc="MSMF", odakta_net=lambda odak, af: True, af_hatasi=False):
        self.kabul, self.arka_uc, self.odakta_net, self.af_hatasi, self.capler = (
            kabul,
            arka_uc,
            odakta_net,
            af_hatasi,
            [],
        )

    @staticmethod
    def imencode(*a):
        return cv2.imencode(*a)

    def VideoCapture(self, i):  # noqa: N802
        cv = self

        class _Cap:
            def __init__(self):
                self.sira, self.af, self.odak = [], 1.0, 0.0

            def isOpened(self):  # noqa: N802
                return True

            def getBackendName(self):  # noqa: N802
                if cv.arka_uc is None:
                    raise RuntimeError("arka uç adı yok")
                return cv.arka_uc

            def set(self, prop, deger):
                self.sira.append((prop, float(deger)))
                if prop == 39:
                    if cv.af_hatasi and deger == 1.0:
                        raise RuntimeError("sürücü")
                    self.af = float(deger)
                    return True
                if prop == 28:
                    if not cv.kabul:
                        return False
                    self.odak = float(deger)
                return True

            def get(self, prop):
                return 0.75 if prop == 21 else 0.0

            def read(self):
                return True, (NET if cv.odakta_net(self.odak, self.af) else BULANIK).copy()

            def release(self):
                return None

        c = _Cap()
        cv.capler.append(c)
        return c


@pytest.fixture()
def kk(monkeypatch, tmp_path):
    from pemf_backend.cabin import kabin_kamerasi

    monkeypatch.delenv("PEMF_KABIN_KAMERASI", raising=False)
    monkeypatch.setattr(kabin_kamerasi, "_veri_koku", lambda: tmp_path)
    kabin_kamerasi.kamera_sec(1)  # odak durumunu da sıfırlar
    return kabin_kamerasi


@pytest.fixture()
def saat(kk, monkeypatch):
    """Her okumada 0,5 sn ilerleyen sahte saat (bekleme gerçek zaman harcamaz)."""
    s = {"t": 0.0}

    def _mono():
        s["t"] += 0.5
        return s["t"]

    monkeypatch.setattr(kk, "time", types.SimpleNamespace(monotonic=_mono, time=lambda: 0.0, sleep=lambda x: None))
    return s


def test_on_dogrulama_aparat_kareleri_GERCEK_kalite_kapisinda():
    from pemf_ai.cv_ortak import goruntu_kalitesi as gk

    assert gk.kare_karari(NET) is None and gk.kare_karari(BULANIK) == "bulanik", (gk.olc(NET), gk.olc(BULANIK))


def test_KRITIK_MSMF_geri_okuma_VARSAYILANI_verse_de_KABUL_edilen_kilit_GERI_ALINMAZ(kk, caplog):
    cv = _MsmfCv2()
    with caplog.at_level(logging.INFO, logger="pemf_backend.cabin.kabin_kamerasi"):
        for _ in range(3):
            kk.kamera_ac(cv)
    for c in cv.capler:
        assert (c.af, c.odak) == (0.0, 150.0), f"kilit geri alındı: {c.sira}"
    assert kk.odak_durumu() == {"kip": "sabit", "deger": 150.0, "neden": None}, "durum ekranı kilidi görmüyor"
    assert caplog.text.count("sabit odak 150.0") == 1, f"her açılışta aynı satır: {caplog.text}"


def test_KRITIK_surucu_REDDEDERSE_otomatik_odak_ve_TEK_tani_satiri(kk, caplog):
    cv = _MsmfCv2(kabul=False)
    with caplog.at_level(logging.WARNING, logger="pemf_backend.cabin.kabin_kamerasi"):
        for _ in range(4):
            kk.kamera_ac(cv)
    assert all(c.af == 1.0 for c in cv.capler), "otomatik odağa dönülmedi"
    assert kk.odak_durumu() == {"kip": "otomatik", "deger": None, "neden": "desteklenmiyor"}, "durum yanlış"
    assert caplog.text.count("OTOMATIK odak") == 1, f"her açılışta aynı uyarı: {caplog.text}"


@pytest.mark.parametrize("arka_uc", ["DSHOW", None])
def test_KARSIT_MSMF_DISINDA_geri_okuma_denetimi_AYNEN(kk, arka_uc):
    cv = _MsmfCv2(arka_uc=arka_uc)
    cap, _i = kk.kamera_ac(cv)
    assert cap.af == 1.0 and kk.odak_durumu()["kip"] == "otomatik", "geri okunmayan odak sabit sayıldı"


def test_KRITIK_sabit_odakta_NETLESMEYEN_goruntu_OTOMATIGE_doner_ve_NET_kare_alinir(kk, saat, caplog):
    cv = _MsmfCv2(odakta_net=lambda odak, af: af == 1.0)  # bu kurulumda 150 net değil (kamera yüksekliği farklı)
    with caplog.at_level(logging.WARNING, logger="pemf_backend.cabin.kabin_kamerasi"):
        k = kk.kare_al(cv)
    assert k["kalite"] is None, "bulanık kare döndü"
    assert cv.capler[0].af == 1.0 and kk.odak_durumu() == {"kip": "otomatik", "deger": None, "neden": "net_degil"}, (
        "sabit odakta takıldı"
    )
    kk.kare_al(
        cv
    )  # aynı süreçte sonraki açılış sabit odağı yeniden DENEMEZ (her açılışta 4 sn bulanık bekleme olmasın)
    assert (28, 150.0) not in cv.capler[1].sira, "netleşmeyen sabit odak yeniden denendi"
    assert caplog.text.count("OTOMATIK odak") == 1, f"tek tanı satırı değil: {caplog.text}"
    kk.kamera_sec(0)  # kamera yeniden seçildi → sabit odak yeniden denenir
    assert kk.odak_durumu()["kip"] is None, "yeni seçimde eski kameranın odak durumu kaldı"
    kk.kamera_ac(cv)
    assert (28, 150.0) in cv.capler[2].sira, "yeni kamerada sabit odak denenmedi"


def test_KARSIT_sabit_odak_NETSE_otomatige_donulmez(kk, saat):
    cv = _MsmfCv2(odakta_net=lambda odak, af: odak == 150.0)
    assert kk.kare_al(cv)["kalite"] is None, "net kare alınamadı"
    assert cv.capler[0].af == 0.0 and kk.odak_durumu()["kip"] == "sabit", "gereksiz dönüş"


def test_otomatik_odakta_TEK_KARE_daha_uzun_bekler(kk, saat):
    cv = _MsmfCv2(kabul=False, odakta_net=lambda odak, af: saat["t"] > 8.0)  # odak 8 sn'de oturuyor (KA1: 6–20 sn)
    assert kk.kare_al(cv)["kalite"] is None, "otomatik odak beklenmeden bulanık kare alındı"
    assert (kk.KARE_KARARLILIK_SN, kk.OTOMATIK_ODAK_KARARLILIK_SN) == (4.0, 10.0), "süreler değişti"


def test_izci_yalniz_BULANIKTA_ve_kamera_verilince_odagi_birakir(kk, saat):
    cap, _i = kk.kamera_ac(_MsmfCv2())
    kapsiz = kk.KararlilikIzci(0.0)
    assert kapsiz.kare(BULANIK) is True and not kapsiz.odak_dondu and cap.af == 0.0, "kamerasız izci odağa dokundu"
    karanlik = kk.KararlilikIzci(0.0, cap)
    assert karanlik.kare((NET * 0.2).astype(np.uint8)) is True and karanlik.kalite == "karanlik", karanlik.kalite
    assert cap.af == 0.0, "karanlıkta odak bırakıldı (neden ışık, odak değil)"
    bulanik = kk.KararlilikIzci(0.0, cap)
    assert bulanik.kare(BULANIK) is True and bulanik.odak_dondu and cap.af == 1.0, "bulanıkta odak bırakılmadı"
    assert kk.odagi_otomatige_al(cap) is False, "zaten otomatikken yeniden dönüldü"


def test_otomatige_donus_HATASI_kamerayi_DUSURMEZ(kk, saat, caplog):
    cap, _i = kk.kamera_ac(_MsmfCv2(af_hatasi=True))
    izci = kk.KararlilikIzci(0.0, cap)
    assert izci.kare(BULANIK) is True and not izci.odak_dondu, "dönüş hatası izciyi düşürdü"
    assert kk.odak_durumu()["kip"] == "sabit" and "otomatik odaga donulemedi" in caplog.text, caplog.text


def test_ayar_HATASINDA_odak_durumu_BILINMIYOR(kk, monkeypatch):
    kk.kamera_ac(_MsmfCv2())
    cv = _MsmfCv2(kabul=False, af_hatasi=True)
    cap, _i = kk.kamera_ac(cv)
    assert cap.isOpened() and kk.odak_durumu()["kip"] is None, "ayar hatasında eski durum kaldı"


def test_CANLI_oturumda_da_bulanik_sabit_odak_BIRAKILIR(kk, monkeypatch):
    import time as _t

    monkeypatch.setattr(kk, "KARE_KARARLILIK_SN", 0.0)
    cv = _MsmfCv2(odakta_net=lambda odak, af: af == 1.0)
    try:
        assert kk.canli_baslat(cv)["acik"] is True
        son = _t.monotonic() + 5.0
        while kk.odak_durumu()["kip"] != "otomatik" and _t.monotonic() < son:
            _t.sleep(0.02)
        assert kk.odak_durumu()["neden"] == "net_degil" and cv.capler[0].af == 1.0, "canlı önizleme bulanık kaldı"
    finally:
        kk.canli_durdur()


def test_AI_Pro_yeniden_acma_izcisi_YENI_kameraya_bagli(monkeypatch):
    from pemf_backend.api import ai_router as air

    yeni = object()
    monkeypatch.setattr(air, "_kamera_yeniden_ac", lambda cap, acma: yeni)
    cap, izci = air._yeniden_ac_izle(object(), {"son": 0.0}, None)
    assert cap is yeni and izci.cap is yeni, "izci eski kameranın odağına bağlı kaldı"


def test_KAYNAK_AI_Pro_donguleri_izciye_kamerayi_VERIR():
    import inspect

    from pemf_backend.api import ai_router as air

    kaynak = inspect.getsource(air)
    assert "KararlilikIzci()" not in kaynak, "kamerasız izci: sabit odakta bulanık kalan AI Pro otomatiğe dönemez"
    assert kaynak.count("KararlilikIzci(cap=") == 3, "hazırlık + seans + yeniden açma"


def test_durum_ucu_odagi_TASIR(kk):
    from pemf_backend.api import settings_router as sr

    bos = {"kip": None, "deger": None, "neden": None}
    assert sr.kabin_kamerasi_al().get("odak") == bos, "durum ucu odağı taşımıyor / kamera açılmadan durum uydurdu"
    kk.kamera_ac(_MsmfCv2(kabul=False))
    assert sr.kabin_kamerasi_al().get("odak") == {**bos, "kip": "otomatik", "neden": "desteklenmiyor"}, (
        "durum ekranı otomatik odağı görmüyor"
    )

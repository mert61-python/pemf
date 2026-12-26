# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""TY2b (istem 85 · Y404) — TY2'nin açık kalan iki maddesi.

a. CANLI ALAN (Kontrol "Alan haritası" + dijital ikiz) Kontrol ⚡ Sürüş Kipi'ni hesaba katar: ana sunucu ÇALIŞAN ve donanımı çift yönlü
   sürebilen (1–5) bobinlerin tek yönlü bitini alt sürece `kip` olarak yollar; hesapçı o bobinleri TEK YÖNLÜ alan modeliyle
   (`AlanModeli(bipolar=…)`, karışık maske dahil) çizer. Kip yok / 0 → istek ve hesap ESKİSİYLE BİREBİR (çift yönlü). Tek yönlü eğri yok /
   bozuk → eylem söyleyen durum kodu (`tekYonluEgriYok` / `tekYonluEgriBozuk`) — yanlış (çift yönlü) harita ÇİZİLMEZ; kip okunamazsa `hata`.
b. `/api/coil/surus_kipi` seans SÜRERKEN (Kontrol ya da AI Pro) kip değişikliğini 409 + iki dilli eylem metniyle REDDEDER (kip değişmez,
   karta gitmez); eskiden kabul edip AI Pro döngüsünü bir sonraki adımda durduruyordu. Seans yokken davranış AYNEN.
Sentetik birim alan tablosu + izlenen örnek kalibrasyon (+ TY2 tek yönlü eğri eki) — CI'da da koşar."""

from __future__ import annotations

import asyncio
import base64
import copy
import io
import json
import os
import types

import canli_alan_aparati as ap
import numpy as np
import pytest

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEK_EK = os.path.join(KOK, "tests", "veri", "odak_kalibrasyon_tek_ek.json")
#: Çalışan bobinler: 1 ve 3 çift yönlü sürülebilir, 6 donanımda zaten tek yönlü.
BOBIN = [(1, 100.0, 0.4, 0.0), (3, 100.0, 0.3, 90.0), (6, 100.0, 0.25, 180.0)]
DURUM = {b: {"freq": f, "duty": d, "phase": p} for b, f, d, p in BOBIN}
KARISIK = (False, True, False, True, True, False, False)  # bobin 1 ve 3 tek yönlü
SEANS_TR = "Seans sürerken sürüş kipi değiştirilemez — yeni kip için seansı durdurup yeniden başlatın."
SEANS_EN = "The drive mode cannot be changed during a session — stop and restart the session to apply a new mode."


@pytest.fixture(scope="module")
def T():
    return ap.tablo()


@pytest.fixture(scope="module")
def Kt():
    K = ap.kalibrasyon()
    with open(TEK_EK, encoding="utf-8") as fh:
        K["duty_egrisi_olcum_tek"] = json.load(fh)["duty_egrisi_olcum_tek"]
    return K


def _saglayici(K, T, cagri=None):
    """Hesapçının model sağlayıcısı (`varsayilan_model` sözleşmesi): (f) → çift yönlü, (f, bipolar=…) → bobin başına kip."""
    from ai_hub.odak.alan import AlanModeli

    onb = {}

    def sag(f, **k):
        if cagri is not None:
            cagri.append((f, k))
        anahtar = (f, k.get("bipolar"))
        if anahtar not in onb:
            onb[anahtar] = AlanModeli(K, tablo=T, f_hz=f, **k)
        return onb[anahtar]

    return sag


def _istek(bobinler, **ek):
    return {"bobinler": [list(b) for b in bobinler], **ek}


def _coz(v):
    return np.frombuffer(base64.b64decode(v["deger"]), dtype=np.uint8)


def _beklenen(A, bobinler):
    """Ürün alan modelinin kendi zaman domeni tepe |B|'si (ızgaranın tablo içi noktaları)."""
    from servers.canli_alan_hesapci import izgara, tablo_icinde

    _, _, P = izgara(A.cam)
    ic = tablo_icinde(A, P)
    duty, faz = np.zeros(7), np.zeros(7)
    for b, _f, d, p in bobinler:
        duty[b - 1], faz[b - 1] = d, p
    return ic, A.td_tepe_faz(A.alan(P[ic]), duty, faz)


def _sade(v):
    return {k: x for k, x in v.items() if k not in ("zaman", "hesapMs")}


# ── a. hesapçı (alt süreç tarafı) ────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("kip, bip", [(0b101, KARISIK), (0x1F, (False,) * 7), (0x7F, (False,) * 7)])
def test_KRITIK_TY2b_hesapci_KIP_bitli_bobinleri_TEK_YONLU_modelle_cizer(Kt, T, kip, bip):
    from servers.canli_alan_hesapci import Hesapci

    cagri = []
    sag = _saglayici(Kt, T, cagri)
    v = Hesapci(sag).isle(_istek(BOBIN, kip=kip))
    assert v["durum"] == "tamam", v
    assert cagri == [(100.0, {"bipolar": bip})], cagri
    A = sag(100.0, bipolar=bip)
    assert A.kip_maskesi == (kip | 0x60) and A.tek_yonlu and v["kalibrasyon"] == str(A.kimlik).split("@", 1)[0]
    ic, bek = _beklenen(A, BOBIN)
    kod = _coz(v)
    assert np.all(kod[~ic] == 255)
    assert np.max(np.abs(kod[ic] * v["olcek"] - bek)) <= v["olcek"] / 2 + 1e-6
    i = int(np.argmax(bek))
    assert np.isclose(v["enYuksek"]["mT"], bek[i], atol=1e-4)
    _, cift = _beklenen(sag(100.0), BOBIN)
    assert np.max(np.abs(cift - bek)) > 5 * v["olcek"], "tek yönlü harita çift yönlüyle aynı — kip hesaba katılmadı"


def test_KRITIK_TY2b_hesapci_kip_YOK_0_ya_da_yalniz_6_7_CIFT_YONLU_BIREBIR(Kt, T):
    from servers.canli_alan_hesapci import Hesapci

    cagri = []
    sag = _saglayici(Kt, T, cagri)
    v0 = Hesapci(sag).isle(_istek(BOBIN))
    v1 = Hesapci(sag).isle(_istek(BOBIN, kip=0))
    v2 = Hesapci(sag).isle(_istek(BOBIN, kip=0x60))  # yalnız donanımda zaten tek yönlü bobinler → çift yönlü kip
    assert cagri == [(100.0, {})] * 3, "çift yönlüde sağlayıcı ESKİ imzayla çağrılmalı"
    assert _sade(v1) == _sade(v0) and _sade(v2) == _sade(v0)
    A = sag(100.0)
    assert A.kip_maskesi == 0x60 and not A.tek_yonlu and v0["kalibrasyon"] == str(A.kimlik).split("@", 1)[0]
    ic, bek = _beklenen(A, BOBIN)
    assert np.max(np.abs(_coz(v0)[ic] * v0["olcek"] - bek)) <= v0["olcek"] / 2 + 1e-6


def test_KRITIK_TY2b_hesapci_kip_DEGISINCE_yeniden_hesaplar_ayni_kipte_ONBELLEK(Kt, T):
    from servers.canli_alan_hesapci import Hesapci

    h = Hesapci(_saglayici(Kt, T))
    c1 = h.isle(_istek(BOBIN))
    t1 = h.isle(_istek(BOBIN, kip=0b101))
    t2 = h.isle(_istek(BOBIN, kip=0b101))
    c2 = h.isle(_istek(BOBIN))
    assert t1 is t2 and t1["deger"] != c1["deger"] and t1["kalibrasyon"] != c1["kalibrasyon"]
    assert _sade(c2) == _sade(c1)


def test_KRITIK_TY2b_hesapci_tek_yonlu_EGRI_YOK_ya_da_BOZUK_eylem_kodu_cift_yonlu_CIZMEZ(Kt, T):
    from servers.canli_alan_hesapci import Hesapci

    K0 = copy.deepcopy(Kt)
    del K0["duty_egrisi_olcum_tek"]
    assert Hesapci(_saglayici(K0, T)).isle(_istek(BOBIN, kip=1))["durum"] == "tekYonluEgriYok"
    assert Hesapci(_saglayici(K0, T)).isle(_istek(BOBIN))["durum"] == "tamam"  # çift yönlü etkilenmez
    Kb = copy.deepcopy(Kt)
    Kb["duty_egrisi_olcum_tek"]["olcek"] = "bozuk"
    assert Hesapci(_saglayici(Kb, T)).isle(_istek(BOBIN, kip=1))["durum"] == "tekYonluEgriBozuk"


@pytest.mark.parametrize("kip", [-1, 0x80, "abc"])
def test_TY2b_hesapci_GECERSIZ_kip_HATA_doner_harita_YOK(Kt, T, kip):
    from servers.alt_surec import json_satir_dongusu
    from servers.canli_alan_hesapci import Hesapci

    cikti = io.StringIO()
    json_satir_dongusu(Hesapci(_saglayici(Kt, T)).isle, io.StringIO(json.dumps(_istek(BOBIN, kip=kip)) + "\n"), cikti)
    assert json.loads(cikti.getvalue()) == {"hata": "ValueError"}


def test_KRITIK_TY2b_hesapci_SENSOR_noktasi_da_AYNI_kiple(Kt, T):
    from servers import sensor_konumu as sk
    from servers.canli_alan_hesapci import Hesapci

    sag = _saglayici(Kt, T)
    P = [10.0, -150.0, 20.0]
    v = Hesapci(sag).isle(_istek(BOBIN, kip=0b101, nokta=P))
    tek = sk.nokta_tahmini(P, BOBIN, lambda f: sag(f, bipolar=KARISIK))
    cift = sk.nokta_tahmini(P, BOBIN, sag)
    assert tek is not None and cift is not None and abs(tek - cift) > 1e-3
    assert v["nokta"] == {"konum": P, "mT": tek}


def test_TY2b_varsayilan_model_KIP_yalniz_verilince_iletir(monkeypatch):
    from servers import canli_alan_hesapci as h

    from ai_hub.odak import oneri

    cagri = []
    monkeypatch.setattr(oneri, "alan_modeli", lambda kok, f=None, **k: cagri.append((f, k)) or "A")
    assert h.varsayilan_model(100.0) == "A" and h.varsayilan_model(107.0, (False,) * 7) == "A"
    assert cagri == [(100.0, {}), (107.0, {"bipolar": (False,) * 7})]


def test_KRITIK_TY2b_oneri_alan_modeli_BOBIN_BASINA_kip_onbellekli_ve_kimlik_ayri(tmp_path, monkeypatch, Kt, T):
    from ai_hub.odak import alan, oneri

    monkeypatch.setattr(oneri, "_SON", {})  # gerçek tablolu önbellek kirlenmesin / kirletmesin
    monkeypatch.setattr(alan, "alan_tablosu", lambda: T)
    d = tmp_path / "kabin_kalibrasyonu"
    d.mkdir()
    (d / "alan_kalibrasyonu.json").write_text(json.dumps(Kt), encoding="utf-8")
    kok = str(tmp_path)
    c = oneri.alan_modeli(kok)
    k1, k2 = oneri.alan_modeli(kok, bipolar=KARISIK), oneri.alan_modeli(kok, bipolar=list(KARISIK))
    t = oneri.alan_modeli(kok, tek=True)
    assert k1 is k2 and k1.bip == KARISIK and k1.kip_maskesi == 0x65 and k1.tek_yonlu
    assert t.kip_maskesi == 0x7F and t is oneri.alan_modeli(kok, tek=True) and not c.tek_yonlu
    assert len({c.kimlik, k1.kimlik, t.kimlik}) == 3
    b = oneri.alan_modeli(kok, bipolar=alan.BIPOLAR)
    assert b.kip_maskesi == 0x60 and not b.tek_yonlu and b.kimlik == c.kimlik


# ── a. ana sunucu tarafı ──────────────────────────────────────────────────────────────────────────────────────────────────────
class _Hesap:
    def __init__(self):
        self.cagri = []

    def __call__(self, *a, **k):
        self.cagri.append((a, k))
        return {"surum": 1, "durum": "tamam"}


@pytest.mark.parametrize(
    "istek, kip",
    [
        (None, None),  # eski yapıcı (sürüş kipi kaynağı yok)
        (0, None),
        (0x60, None),  # "Hepsi Bipolar": 6–7 donanımda zaten tek yönlü → kip YOK, istek BİREBİR
        (0b10, None),  # tek yönlü istenen bobin 2 ÇALIŞMIYOR → kip yok
        (0x7F, 0b101),  # "Hepsi Unipolar": çalışan 1 ve 3 (6 donanımda zaten tek yönlü, bit gitmez)
        (0b1, 0b1),
    ],
)
def test_KRITIK_TY2b_ana_sunucu_CALISAN_cift_yonlu_bobinlerin_tek_yonlu_bitini_yollar(istek, kip):
    from servers.canli_alan import CanliAlan

    h = _Hesap()
    ek = {} if istek is None else {"surus_kipi": lambda: istek}
    c = CanliAlan(lambda: DURUM, lambda *a: None, hesap=h, **ek)
    assert c.tur()["durum"] == "tamam"
    assert h.cagri == [((BOBIN,), {} if kip is None else {"kip": kip})]


def test_TY2b_ana_sunucu_kip_SENSOR_noktasiyla_birlikte():
    from servers.canli_alan import CanliAlan

    h = _Hesap()
    c = CanliAlan(
        lambda: DURUM,
        lambda *a: None,
        hesap=h,
        sensor_noktasi=lambda: {"konumCm": [1, 2, 3], "konumMm": [4.0, 5.0, 6.0]},
        surus_kipi=lambda: 0x7F,
    )
    assert c.tur()["sensor"]["konumMm"] == [4.0, 5.0, 6.0]
    assert h.cagri == [((BOBIN, [4.0, 5.0, 6.0]), {"kip": 0b101})]


def test_KRITIK_TY2b_surus_kipi_OKUNAMAZSA_harita_CIZILMEZ_hata():
    from servers.canli_alan import CanliAlan

    def bozuk():
        raise RuntimeError("kip okunamadı")

    h = _Hesap()
    c = CanliAlan(lambda: DURUM, lambda *a: None, hesap=h, surus_kipi=bozuk)
    assert c.tur()["durum"] == "hata" and h.cagri == []
    assert CanliAlan(lambda: {}, lambda *a: None, hesap=h, surus_kipi=bozuk).tur()["durum"] == "sifir"


def test_KRITIK_TY2b_alt_surec_istegi_KIP_yalniz_sifir_degilken():
    from servers.canli_alan import AltSurecHesap

    istekler = []
    surec = types.SimpleNamespace(istek=lambda i, z: istekler.append(i) or {"durum": "tamam"}, kapat=lambda: None)
    h = AltSurecHesap(surec)
    h([(1, 100.0, 0.5, 0.0)])
    h([(1, 100.0, 0.5, 0.0)], kip=0)
    h([(1, 100.0, 0.5, 0.0)], np.array([1, 2, 3]), kip=5)
    b = [[1, 100.0, 0.5, 0.0]]
    assert istekler == [{"bobinler": b}, {"bobinler": b}, {"bobinler": b, "nokta": [1.0, 2.0, 3.0], "kip": 5}]


def test_KRITIK_TY2b_UCTAN_UCA_ana_sunucu_JSON_hesapci_kip_degisince_harita_degisir(Kt, T):
    from servers.canli_alan import AltSurecHesap, CanliAlan
    from servers.canli_alan_hesapci import Hesapci

    hc = Hesapci(_saglayici(Kt, T))
    surec = types.SimpleNamespace(istek=lambda i, z: hc.isle(json.loads(json.dumps(i))), kapat=lambda: None)
    m = {"kip": 0x60}
    c = CanliAlan(lambda: DURUM, lambda *a: None, hesap=AltSurecHesap(surec), surus_kipi=lambda: m["kip"])
    cift = c.tur()
    m["kip"] = 0x7F
    tek = c.tur()
    m["kip"] = 0
    geri = c.tur()
    assert cift["durum"] == tek["durum"] == geri["durum"] == "tamam"
    assert tek["kalibrasyon"] != cift["kalibrasyon"] and tek["deger"] != cift["deger"]
    assert _sade(geri) == _sade(cift)


def test_TY2b_api_canli_alan_SURUS_KIPI_tek_kaynak_donanim_istegi(monkeypatch):
    from servers import api_server as api

    assert api._canli_alan._surus_kipi is api._canli_alan_surus_kipi
    monkeypatch.setattr(api.state, "hardware", None)
    assert api._canli_alan_surus_kipi() == 0
    monkeypatch.setattr(api.state, "hardware", types.SimpleNamespace(surus_kipi_istegi=lambda: 0x1F))
    assert api._canli_alan_surus_kipi() == 0x1F


# ── b. seans sürerken kip değişikliği REDDİ ──────────────────────────────────────────────────────────────────────────────────
class _HC:
    """`HardwareController.surus_kipi_ayarla` sözleşmesi: istek maskesini kaydeder ve döner."""

    def __init__(self):
        self.maskeler: list[int] = []

    def surus_kipi_ayarla(self, maske: int) -> int:
        self.maskeler.append(int(maske))
        return int(maske) & 0xFF


@pytest.fixture
def uc(monkeypatch):
    from servers import api_server as api
    from servers import live_state as ls

    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m: None)
    hc = _HC()
    monkeypatch.setattr(api.state, "hardware", hc)
    with ls._live_state_lock:
        eski = copy.deepcopy(ls._live_state["coils"])
    with api._session_lock:
        eski_s = dict(api._active_session)
    try:
        yield api, ls, hc
    finally:
        with ls._live_state_lock:
            ls._live_state["coils"].clear()
            ls._live_state["coils"].update(eski)
        with api._session_lock:
            api._active_session.clear()
            api._active_session.update(eski_s)


def _seans(api, s: dict) -> None:
    with api._session_lock:
        api._active_session.clear()
        api._active_session.update(s)


def _gonder(api, unipolar, dil=None):
    from utils import ceviri

    async def _k():
        if dil:
            ceviri.istek_dili_var.set(dil)
        return await api.set_surus_kipi(api.SurusKipiPayload(unipolar=unipolar))

    return asyncio.run(_k())


@pytest.mark.parametrize("tur", ["kontrol", "ai_pro"])
@pytest.mark.parametrize("dil, metin", [("tr", SEANS_TR), ("en", SEANS_EN)])
def test_KRITIK_TY2b_SEANS_SURERKEN_kip_degisikligi_409_ile_REDDEDILIR(uc, tur, dil, metin):
    from fastapi import HTTPException

    api, ls, hc = uc
    with ls._live_state_lock:
        once = [ls._live_state["coils"][i].get("unipolarIstek") for i in range(7)]
    _seans(api, {"is_active": True, "tur": tur, "session_id": "s-ty2b"})
    with pytest.raises(HTTPException) as e:
        _gonder(api, [True] * 7, dil)
    assert e.value.status_code == 409 and e.value.detail == metin
    assert hc.maskeler == [], "seans sürerken kip DEĞİŞMEMELİ (karta gitmemeli)"
    with ls._live_state_lock:
        assert [ls._live_state["coils"][i].get("unipolarIstek") for i in range(7)] == once


def test_KRITIK_TY2b_seans_YOKKEN_ya_da_BITMISKEN_kip_AYNEN_uygulanir(uc):
    api, _ls, hc = uc
    for s in ({}, {"is_active": False, "session_id": "eski"}):
        _seans(api, s)
        assert _gonder(api, [True] * 7)["status"] == "success"
    assert hc.maskeler == [0x7F, 0x7F]


def test_TY2b_seans_kip_metni_KRITIK_listede_iki_dilde():
    from utils import ceviri

    assert ceviri.t("donanim.hata.surusKipiSeansta", dil="tr") == SEANS_TR
    assert ceviri.t("donanim.hata.surusKipiSeansta", dil="en") == SEANS_EN
    with open(os.path.join(KOK, "tools", "i18n", "kritik-anahtarlar.json"), encoding="utf-8") as fh:
        kritik = json.load(fh)["anahtarlar"]
    assert any(
        k["yuzey"] == "sunucu"
        and k["anahtar"] == "donanim.hata.surusKipiSeansta"
        and k["kaynak"] == "apps/backend/servers/api_server.py"
        for k in kritik
    )

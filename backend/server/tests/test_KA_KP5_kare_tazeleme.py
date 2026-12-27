# -*- coding: utf-8 -*-
"""KA KP5 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — KARE / POZ KENDİLİĞİNDEN TAZELEME + AÇILIŞ KARARLILIĞI.

KÖK NEDEN (KA1): Doğrula / İşaretleri denetle her basışta kamerayı yeniden açıp yalnız 5 kare (~0,2 sn) atıyordu; ışık değişiminden /
otomatiğe dönüşten sonra parlaklık 3–5 sn, otomatik odak 6–20 sn toparlanıyor → art arda basışlar "bir sonrakinde düzelir" etkisi.
Doğrula pozu tazelemiyordu; AI Pro ısınmasız ilk kareyi lokalize ediyordu.
SÖZLEŞME: kare alınmadan önce son 3 karenin orta parlaklığı %3 içinde VE kalite (KP2) geçmeli (en çok 4 sn; dolunca kalite bilgisiyle);
Doğrula ızgaradan ÖNCE işaret pozunu tazeler; AI Pro açılış / yeniden açılışta aynı bekleme; kalite engeli kalkınca hemen yeniden ölçer
(seansta işaret pozu aralık beklemeden). Kareler GERÇEK tezgâh kareleri (`backend/ai/tests/fikstur/ka/`); kamera sahte.
"""

from __future__ import annotations

import base64
import types

import cv2
import numpy as np
import pytest
from pemf_backend.api import ai_router as air

from pemf_testkit import ka_fikstur_yardimci as fy
from pemf_testkit.ortak.KP_ai_router_ai_pro_donguleri import _Kamera, _kamera_kur, _sahte_zaman


def _kk():
    from pemf_backend.cabin import kabin_kamerasi

    return kabin_kamerasi


def _boy(ad):
    b = fy.kare(ad)
    return b if b.shape[1] == 1920 else cv2.resize(b, (1920, 1080), interpolation=cv2.INTER_LINEAR)


IYI = None
PARLAK = None


@pytest.fixture(scope="module", autouse=True)
def _kareler():
    global IYI, PARLAK
    IYI, PARLAK = _boy(fy.DOGRU[0]), _boy(fy.PARLAK)


class _Cv2:
    CAP_PROP_FRAME_WIDTH = 3
    CAP_PROP_FRAME_HEIGHT = 4
    IMWRITE_JPEG_QUALITY = cv2.IMWRITE_JPEG_QUALITY

    def __init__(self, kareler):
        self.kareler, self.okunan = list(kareler), 0

    def imencode(self, *a, **k):
        return cv2.imencode(*a, **k)

    def VideoCapture(self, i):  # noqa: N802
        cv = self

        class _Cap:
            def isOpened(self):  # noqa: N802
                return True

            def getBackendName(self):  # noqa: N802
                return "MSMF"  # ürünün arka ucu (TE-5: `set` kabulü = sabit odak → bekleme KARE_KARARLILIK_SN)

            def set(self, *a):
                return True

            def get(self, *a):
                return 0.0

            def read(self):
                cv.okunan += 1
                k = cv.kareler.pop(0) if len(cv.kareler) > 1 else cv.kareler[0]
                return True, k

            def release(self):
                return None

        return _Cap()


@pytest.fixture()
def kk(monkeypatch, tmp_path):
    k = _kk()
    monkeypatch.setattr(k, "secili_kamera", lambda: {"indeks": 0, "kimlik": None, "kaynak": "ayar"})
    monkeypatch.setattr(k, "canli_acik", lambda: False)
    return k


def _cozulmus(k):
    return cv2.imdecode(np.frombuffer(base64.b64decode(k["image_base64"]), np.uint8), cv2.IMREAD_COLOR)


# ── tek kare yolu (Doğrula / İşaretleri denetle) ──────────────────────────────────────────────────────────────────────────
def test_KRITIK_kare_al_PATLAK_kareyi_DONDURMEZ_kararli_iyi_kareyi_dondurur(kk):
    cv = _Cv2([PARLAK] * 6 + [IYI] * 10)
    k = kk.kare_al(cv)
    assert k["kalite"] is None and cv.okunan == 6 + 3, cv.okunan  # 6 patlak + kararlılık için 3 iyi kare
    assert abs(float(_cozulmus(k).mean()) - float(IYI.mean())) < 3.0, "patlak kare döndü"


def test_KRITIK_hep_patlak_kamerada_SURE_dolunca_KALITE_bilgisiyle_doner(kk, monkeypatch):
    saat = {"t": 0.0}

    def _mono():
        saat["t"] += 0.5
        return saat["t"]

    monkeypatch.setattr(kk, "time", types.SimpleNamespace(monotonic=_mono, time=__import__("time").time))
    cv = _Cv2([PARLAK])
    k = kk.kare_al(cv)
    assert k["kalite"] == "parlak" and cv.okunan == int(kk.KARE_KARARLILIK_SN / 0.5), cv.okunan


def test_izci_OLCULEMEYEN_karede_beklemez_KARARLI_ucuncu_karede_tamam():
    kk = _kk()
    assert (kk.KARE_KARARLILIK_SN, kk.KARARLILIK_KARE, kk.KARARLILIK_ORANI) == (4.0, 3, 0.03)
    assert kk.KararlilikIzci().kare(np.zeros((48, 64, 3), np.uint8)) is True
    iz = kk.KararlilikIzci(sure=60.0)
    assert [iz.kare(IYI), iz.kare(IYI), iz.kare(IYI)] == [False, False, True] and iz.kalite is None
    assert iz.kare(PARLAK) is True, "tamam olduktan sonra yeniden değerlendirmez"
    iz2 = kk.KararlilikIzci(sure=60.0)
    koyu = (IYI.astype(np.float32) * 0.9).astype(np.uint8)  # ~%10 parlaklık farkı → kararlı değil
    assert [iz2.kare(IYI), iz2.kare(koyu), iz2.kare(IYI)] == [False, False, False]


# ── Doğrula: ızgaradan ÖNCE işaret pozu ───────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_dogrula_karesi_IZGARADAN_ONCE_isaret_pozunu_tazeler_ozeti_doner(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_hedef as hedef
    import pemf_backend.api.settings_router as sr
    from fastapi.testclient import TestClient
    from pemf_ai.inference_petri_dish.petri_cv_v2 import plate_grid
    from pemf_backend.api import api_server as apis
    from pemf_backend.cabin import kabin_isaret_konumu as kik

    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    monkeypatch.setattr(sr, "_ai_kamerasi_mesgul", lambda: False)
    kk = _kk()
    monkeypatch.setattr(kk, "secili_kamera", lambda: {"indeks": 0, "kimlik": None, "kaynak": "ayar"})
    ok, t = cv2.imencode(".jpg", IYI)
    b64 = base64.b64encode(t.tobytes()).decode()
    monkeypatch.setattr(
        kk,
        "kare_al",
        lambda *a, **k: {"indeks": 0, "kimlik": None, "genislik": 1920, "yukseklik": 1080, "image_base64": b64},
    )
    sira = []
    gercek_g, gercek_i = kik.guncelle, plate_grid.detect_plate_wells
    monkeypatch.setattr(
        kik, "guncelle", lambda b, k, **kw: sira.append(("isaret", kw.get("kaynak"))) or gercek_g(b, k, **kw)
    )
    monkeypatch.setattr(plate_grid, "detect_plate_wells", lambda *a, **k: sira.append(("izgara",)) or gercek_i(*a, **k))
    r = TestClient(apis.app).post("/api/ai/pro/kalibrasyon/kare", json={})
    assert r.status_code == 200, r.text
    assert sira[:2] == [("isaret", "dogrula"), ("izgara",)], sira
    isr = r.json()["isaret"]
    assert isr["kaynak"] == "dogrula" and isr["gecerli"] is True and isr["neden"] == "aday", (
        isr
    )  # dosya yok → ilk çözüm aday
    assert not any(str(k).startswith("_") for k in isr)


# ── AI Pro: açılış kararlılığı + kalite dönünce hemen ölçüm ─────────────────────────────────────────────────────────────────
def _hazirlik(monkeypatch, kareler, *, onbellek=None, relocalize=True, aralik=0.0):
    from pemf_backend.ai import ai_pro_hedef

    def _bitir():
        air._ai_hazirlik_active = False

    kamera = _Kamera(kareler, _bitir)
    _kamera_kur(monkeypatch, kamera)
    _sahte_zaman(monkeypatch, [])
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    lokal = []

    def _lokalize(kare, oid):
        lokal.append(float(kare.mean()))
        return True, 1.0, 2.0, 3.0, 0.9, None, True, None

    monkeypatch.setattr(air, "_localize_organ", _lokalize)
    monkeypatch.setattr(air, "_ORGAN_LOCALIZE_INTERVAL_S", aralik)
    monkeypatch.setattr(
        air,
        "_ai_organ_cache",
        {**air._ai_organ_cache, "localized": False, "organ_id": -1, "at": 0.0, **(onbellek or {})},
    )
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", relocalize)
    monkeypatch.setattr(air, "_ai_hedef_modeli", "kedi")
    air._ai_hazirlik_loop()
    return lokal


def test_KRITIK_hazirlik_ACILISTA_kararsiz_kareyi_LOKALIZE_ETMEZ(monkeypatch):
    lokal = _hazirlik(monkeypatch, [PARLAK, PARLAK, IYI, IYI, IYI])
    assert len(lokal) == 1 and abs(lokal[0] - float(IYI.mean())) < 1.0, lokal


def test_KRITIK_hazirlikta_kalite_engeli_KALKINCA_aralik_beklemeden_yeniden_olcer(monkeypatch):
    import time

    monkeypatch.setattr(air.kabin_kamerasi, "KARE_KARARLILIK_SN", 0.0)
    lokal = _hazirlik(
        monkeypatch,
        [IYI],
        onbellek={"kalite_engeli": "karanlik", "at": time.time(), "organ_id": air._ai_organ_id},
        relocalize=False,
        aralik=10.0,  # ürün aralığı: engel kalkmasa 10 sn ölçülmezdi
    )
    assert lokal == [pytest.approx(float(IYI.mean()))]


def test_kalite_donmedi_ya_da_engel_yoksa_YENIDEN_OLCUM_tetiklenmez(monkeypatch):
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "kalite_engeli": None})
    assert air._kalite_dondu_mu(IYI) is False
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "kalite_engeli": "parlak"})
    assert air._kalite_dondu_mu(PARLAK) is False and air._kalite_dondu_mu(IYI) is True


def test_KRITIK_seansta_kalite_donunce_isaret_pozu_ARALIKSIZ_denenir_hata_YUTULUR(monkeypatch, caplog):
    from pemf_backend.cabin import kabin_isaret_konumu as kik

    cagri = []
    monkeypatch.setattr(kik, "surus_karesi", lambda f, k, **kw: cagri.append(kw))
    air._isaret_zorla(IYI)
    assert cagri == [{"zorla": True}]

    def _patla(*a, **k):
        raise RuntimeError("çözücü")

    monkeypatch.setattr(kik, "surus_karesi", _patla)
    air._isaret_zorla(IYI)
    assert "işaret pozu tazelenemedi" in caplog.text


def test_surus_karesi_ZORLA_araligi_atlar(monkeypatch):
    from pemf_backend.cabin import kabin_isaret_konumu as kik

    cagri = []
    monkeypatch.setattr(kik, "guncelle", lambda b, k, kaynak="": cagri.append(kaynak) or {})
    kik._son_deneme["zaman"] = kik.time.monotonic()
    kik.surus_karesi(IYI, {"indeks": 0, "kimlik": None})
    assert cagri == []
    kik.surus_karesi(IYI, {"indeks": 0, "kimlik": None}, zorla=True)
    assert cagri == ["surus"]


def test_yeniden_acilan_kamerada_izci_BASTAN(monkeypatch):
    eski, yeni, izci = object(), object(), object()
    monkeypatch.setattr(air, "_kamera_yeniden_ac", lambda cap, acma: cap)
    assert air._yeniden_ac_izle(eski, {}, izci) == (eski, izci)
    monkeypatch.setattr(air, "_kamera_yeniden_ac", lambda cap, acma: yeni)
    cap, iz = air._yeniden_ac_izle(eski, {}, izci)
    assert cap is yeni and iz is not izci and isinstance(iz, air.kabin_kamerasi.KararlilikIzci)

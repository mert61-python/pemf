# -*- coding: utf-8 -*-
"""FK1 b (istem 58 · Y416) — FANTOM ODAK modelleri GERÇEK fantomla: 128,3 × 73,4 × 30 mm kubbe (FK0 03-12), tümörler üst yüzde,
derinlik bilinmiyor → tümör yüksekliği tabandan 10–32 mm öznitelik (`tumor_y`, ölçüm çerçevesi mutlak).

SÖZLEŞME:
  - Yükseklik öznitelikli FANTOM modelinde yerel alan noktası hedefin KENDİ yüksekliği (eğitimle aynı); özniteliği olmayan model (ODM /
    tek yönlü TY1) eğitildiği sabit yükseklikte (taban + 15 mm) — BİREBİR eskisi.
  - `kip_girdisi("FANTOM")` hedefin ölçüm çerçevesi yüksekliğini `tumor_y` olarak verir.
  - Çevre ızgarası gerçek fantom ölçüsüyle (`numune.json`).
  - Dört frekansın çift yönlü FANTOM modeli yükseklik öznitelikli + 5a248f7d kalibrasyon kimliği; tek yönlü modeller DEĞİŞMEDİ.
ÖLÇÜ (DENETIM\\odak\\fk1_model\\fk1_degerlendir.py, gerçek fantom test kümesi 600 konum, 100 Hz): ODM modeli doz hatası medyanı %6,8 /
sürme engeli %32,8 (üst yüz bandı 20–30 mm: %9,5 / %45,4) → FK1 %3,7 / %12,7 (%4,1 / %13,7); 76 / 107 / 147 Hz aynı yönde.
Test kendi sayılarını taşır (mutasyon hedefinden OKUMAZ).
"""

from __future__ import annotations

import json
import os

import numpy as np
import pytest

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORNEK = os.path.join(KOK, "tests", "veri", "odak_kalibrasyon_ornek.json")
FANTOM_BOYUT = [128.3, 73.4, 30.0]
YUKSEKLIK_ARALIGI = [10.0, 32.0]
ESKI_YEREL_Y = 15.0
KIMLIK = "5a248f7d6cc34afb"
FREKANSLAR = (100.0, 76.0, 107.0, 147.0)


@pytest.fixture(scope="module")
def A():
    from ai_hub.odak.alan import AlanModeli

    with open(ORNEK, encoding="utf-8") as fh:
        return AlanModeli(json.load(fh))


class _KayitModel:
    """Model çağrı sınırında sahte: `ozellik`e verilen YEREL ALANI kaydeder (tahmin sıfır → plan engelli olabilir; kayıt önce)."""

    def __init__(self, A, ozellik_ad):
        self.ozellik_ad = list(ozellik_ad)
        self.kalibrasyon_kimligi = A.kimlik
        self.M = None

    def ozellik(self, oz, M, doz_mT):
        self.M = np.asarray(M, dtype=float).copy()
        return np.zeros((1, 1), np.float32)

    def tahmin(self, X):
        return np.full((1, 7), 0.1)


def test_KRITIK_FK1_yerel_nokta_YUKSEKLIK_oznitelikli_modelde_HEDEFIN_kendi_yuksekligi():
    from ai_hub.odak.model import yerel_nokta

    ty = -175.0
    oz = {"tumor_x": 5.0, "tumor_y": ty + 27.0, "tumor_z": 6.0}
    ad = ["tumor_x", "tumor_y", "tumor_z", "fantom_x", "fantom_z", "sin2t", "cos2t", "doz_mT"]
    assert list(yerel_nokta("FANTOM", oz, ty, ad)) == [5.0, ty + 27.0, 6.0]


@pytest.mark.parametrize("ad", [None, ["tumor_x", "tumor_z", "fantom_x", "fantom_z", "sin2t", "cos2t", "doz_mT"]])
def test_KARSIT_FK1_yerel_nokta_ozelliksiz_modelde_SABIT_15mm_BIREBIR(ad):
    from ai_hub.odak.model import yerel_nokta

    ty = -175.0
    oz = {"tumor_x": 5.0, "tumor_y": ty + 27.0, "tumor_z": 6.0}
    assert list(yerel_nokta("FANTOM", oz, ty, ad)) == [5.0, ty + ESKI_YEREL_Y, 6.0]


def test_KRITIK_FK1_kip_girdisi_FANTOM_tumor_y_HEDEFIN_olcum_yuksekligi(A):
    from ai_hub.odak import oneri
    from ai_hub.odak.alan import backend_to_olcum

    T = [20.0, A.taban_y + 27.0, 10.0]
    g = oneri.kip_girdisi("FANTOM", A, hedef_P=T, fantom={"merkez_P": [0.0, A.taban_y + 30.0, 0.0], "theta": 0.3})
    Tm = backend_to_olcum(np.asarray(T, float).reshape(1, 3))[0]
    assert g["oz"]["tumor_y"] == pytest.approx(Tm[1]) and g["oz"]["tumor_x"] == pytest.approx(Tm[0])


@pytest.mark.parametrize(
    ("ad", "yukseklik"),
    [(["tumor_x", "tumor_y", "tumor_z", "doz_mT"], 27.0), (["tumor_x", "tumor_z", "doz_mT"], ESKI_YEREL_Y)],
)
def test_KRITIK_FK1_oner_YEREL_ALAN_modelin_ozniteligine_gore(A, ad, yukseklik):
    """Ürün `_model_ve_tavan` modelin öznitelik adlarını `yerel_nokta`ya verir: yükseklik öznitelikli modele hedefin yüksekliğindeki
    alan, eski modele sabit 15 mm'deki alan gider (eğitimle aynı)."""
    from ai_hub.odak import oneri
    from ai_hub.odak.alan import backend_to_olcum

    T = [20.0, A.taban_y + 27.0, 10.0]
    m = _KayitModel(A, ad)
    oneri.oner("FANTOM", A, 0.4, model=m, hedef_P=T, fantom={"merkez_P": [0.0, A.taban_y + 30.0, 0.0], "theta": 0.3})
    Tm = backend_to_olcum(np.asarray(T, float).reshape(1, 3))[0]
    beklenen = A.alan_olcum(np.array([[Tm[0], A.taban_y + yukseklik, Tm[2]]]))[0]
    assert m.M is not None and np.allclose(m.M, beklenen), (m.M, beklenen)


def test_KRITIK_FK1_numune_FANTOM_GERCEK_olculer():
    from ai_hub.odak.oneri import numune

    f = numune()["fantom"]
    assert [float(v) for v in f["boyut_mm"]] == FANTOM_BOYUT
    assert [float(v) for v in f["tumor_yukseklik_aralik_mm"]] == YUKSEKLIK_ARALIGI


@pytest.mark.parametrize("f", FREKANSLAR)
def test_KRITIK_FK1_FANTOM_modelleri_YUKSEKLIK_oznitelikli_tek_yonlu_DEGISMEDI(f):
    from ai_hub.odak.alan import VERI_DIZINI
    from ai_hub.odak.model import model_koku

    with open(os.path.join(VERI_DIZINI, f"{model_koku('FANTOM', f)}.json"), encoding="utf-8") as fh:
        meta = json.load(fh)
    assert meta["ozellik_ad"][:3] == ["tumor_x", "tumor_y", "tumor_z"] and meta["ozellik_ad"][-1] == "doz_mT", meta
    assert meta["kalibrasyon_kimligi"].split("@")[0] == KIMLIK and meta["n_egitim"] >= 15000, meta
    assert "fk1_model" in meta["kaynak"], meta["kaynak"]
    with open(os.path.join(VERI_DIZINI, f"{model_koku('FANTOM', f, tek=True)}.json"), encoding="utf-8") as fh:
        tek = json.load(fh)
    assert "tumor_y" not in tek["ozellik_ad"] and tek["kip_maskesi"] == 0x7F


@pytest.mark.parametrize("f", FREKANSLAR)
def test_KRITIK_FK1_GERCEK_model_GERCEK_fantom_tumorlerinde_PLAN_engelsiz_ve_DOZ_tutar(A, f):
    """Gerçek ONNX (AI model katmanı) + 12 Kasım kalibrasyonunun özü: FK0 P2 yerleşiminin üç tümörü (kamera ölçümü, mm) üst yüzün 3 mm
    altında — plan engelsiz, beklenen doz istenene ±%10 (ürünün fizik denetimi)."""
    from ai_hub.odak import oneri
    from ai_hub.odak.alan import AlanModeli
    from ai_hub.odak.model import model_al

    with open(ORNEK, encoding="utf-8") as fh:
        Af = AlanModeli(json.load(fh), f_hz=f)
    m = model_al("FANTOM", f_hz=f)
    assert "tumor_y" in m.ozellik_ad
    merkez = [0.0, Af.taban_y + 30.0, -6.7]
    for x, z in ((28.5, 2.3), (-29.8, 1.1), (0.3, -23.5)):
        T = [x, Af.taban_y + 27.0, z]
        tv = oneri.hedef_tavani("FANTOM", Af, hedef_P=T, fantom={"merkez_P": merkez, "theta": 0.0})["tavan_mT"]
        p = oneri.oner("FANTOM", Af, round(0.6 * tv, 3), model=m, hedef_P=T, fantom={"merkez_P": merkez, "theta": 0.0})
        assert p["engel"] is None, (f, x, z, p["engel"], p.get("engel_ek"))
        assert abs(p["beklenen_mT"] / p["doz_mT"] - 1.0) <= 0.10, (f, x, z, p["beklenen_mT"], p["doz_mT"])

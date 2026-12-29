# -*- coding: utf-8 -*-
"""TY2c (istem 85 · Y421) — tek yönlü (kip maskesi 0x7F) FANTOM ODAK modelleri GERÇEK fantomla, FK1 ile AYNI varsayım: 128,3 × 73,4 × 30 mm
kubbe, tümör yüksekliği tabandan 10–32 mm öznitelik (`tumor_y`, ölçüm çerçevesi mutlak). TY1'in tek yönlü FANTOM modelleri eski kutuyla
(150 × 100, tümör taban + 15 mm, yükseklik özniteliği yok) eğitilmişti; FK1 çift yönlüyü düzeltti, TY2c tek yönlüyü aynı geometriye getirir.

SÖZLEŞME:
  - Dört frekansın tek yönlü FANTOM modeli yükseklik öznitelikli · kip maskesi 0x7F · kalibrasyon kimliği = ürünün TEK YÖNLÜ kimliği
    (örnek kalibrasyon + tek yönlü eğri) · ONNX AI model katmanında (Y282) ve bütünlük listesinde TY2c özetiyle.
  - Tek yönlü planda yerel alan hedefin KENDİ yüksekliğinde (FK1 `yerel_nokta(…, ozellik_ad)` yolu — ürün kodu değişmedi).
  - Gerçek tek yönlü model + gerçek fantom tümörleri (FK0 P2) → plan engelsiz, beklenen doz istenene ±%10, duty ≤ 0,5.
  - KARŞIT: çift yönlü FANTOM modelleri (FK1) DEĞİŞMEDİ.
ÖLÇÜ: DENETIM\\odak\\tek_yonlu\\ty2c\\ty2c_degerlendir.py (gerçek fantom tek yönlü test kümesi) — sayılar DENETIM\\TEK-YONLU.md TY2c.
Test kendi sayılarını taşır.
"""

from __future__ import annotations

import copy
import hashlib
import json
import os

import numpy as np
import pytest

from pemf_testkit import kok

KOK = str(kok())
ORNEK = os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_example.json")
TEK_EK = os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_one_add.json")
FREKANSLAR = (100.0, 76.0, 107.0, 147.0)
# TY2c tek yönlü FANTOM ONNX özetleri (DENETIM\odak\tek_yonlu\ty2c\paket\sha_satirlari.json)
TEK_SHA = {
    100.0: "5235b8ff5e98282e470531f48379da8f482e1a1ddcc88db2bc57b3000ce7b0bc",
    76.0: "192b57a663109d3f2c99d366f34a7ecb5581dc31178ec3130f5049cc7f018b02",
    107.0: "d2b257940ece59ca0676a64d6c8a6dd981747e21db2f374389d36d35b80e9e7d",
    147.0: "a2e9a30971c184a78b829f3b11dd7a4573aea1e276fc1e80c08f8914105982e3",
}
# FK1 çift yönlü FANTOM ONNX özetleri (DENETIM\odak\fk1_model\PAKET-TARIFI.md) — TY2c DOKUNMAZ
CIFT_SHA = {
    100.0: "921667ecd5a9cef56ca8341cd4a29787fd16716a9791d934eb31db85eead0706",
    76.0: "b20671e554199783119c343b82d8451e3dde0902688d97b08fd821961a52a2f5",
    107.0: "48f0a8b1f4c5371ebb9d92d485a65893a545c4eecc31bd348bff222eee74861e",
    147.0: "35090280509ae457ebdafec76ed5f0f05fd072670519371dfbdba0ca7c5792dc",
}


@pytest.fixture(scope="module")
def Kt():
    with open(ORNEK, encoding="utf-8") as fh:
        K = json.load(fh)
    with open(TEK_EK, encoding="utf-8") as fh:
        return {**copy.deepcopy(K), "duty_egrisi_olcum_tek": json.load(fh)["duty_egrisi_olcum_tek"]}


@pytest.fixture(scope="module")
def At(Kt):
    from pemf_ai.focus.field import TEK_YONLU, AlanModeli

    return AlanModeli(Kt, bipolar=TEK_YONLU)


def _manifest():
    with open(os.path.join(KOK, "assets", "models", "ai_models_sha256.json"), encoding="utf-8") as fh:
        return json.load(fh)["dosyalar"]


class _KayitModel:
    """Model çağrı sınırında sahte (tek yönlü): `ozellik`e verilen YEREL ALANI kaydeder."""

    def __init__(self, A, ozellik_ad):
        self.ozellik_ad = list(ozellik_ad)
        self.kalibrasyon_kimligi = A.kimlik
        self.kip_maskesi = 0x7F
        self.M = None

    def ozellik(self, oz, M, doz_mT):
        self.M = np.asarray(M, dtype=float).copy()
        return np.zeros((1, 1), np.float32)

    def tahmin(self, X):
        return np.full((1, 7), 0.1)


@pytest.mark.parametrize("f", FREKANSLAR)
def test_KRITIK_TY2c_tek_yonlu_FANTOM_modelleri_YUKSEKLIK_oznitelikli_ve_TEK_YONLU_kimlikli(Kt, f):
    from pemf_ai.focus.field import TEK_YONLU, AlanModeli
    from pemf_ai.focus.model import model_al

    m = model_al("FANTOM", f_hz=f, tek=True)
    assert m.ozellik_ad[:3] == ["tumor_x", "tumor_y", "tumor_z"] and m.ozellik_ad[-1] == "doz_mT", m.ozellik_ad
    assert m.kip_maskesi == 0x7F and m.meta["surus_kipi"] == "tek_yonlu"
    assert m.kalibrasyon_kimligi == AlanModeli(Kt, tablo={}, f_hz=f, bipolar=TEK_YONLU).kimlik
    assert m.meta["n_egitim"] >= 25000 and "ty2c" in m.meta["kaynak"], m.meta


@pytest.mark.parametrize("f", FREKANSLAR)
def test_KRITIK_TY2c_tek_yonlu_ONNX_BUTUNLUK_listesinde_ve_MODEL_KATMANINDA_ayni_ozet(f):
    from pemf_ai.focus.field import model_katmani_yolu
    from pemf_ai.focus.model import model_koku

    kok = model_koku("FANTOM", f, tek=True)
    assert _manifest()[f"ai_hub/odak/veri/{kok}.onnx"]["sha256"] == TEK_SHA[f]
    with open(model_katmani_yolu(f"{kok}.onnx"), "rb") as fh:
        assert hashlib.sha256(fh.read()).hexdigest() == TEK_SHA[f]


@pytest.mark.parametrize("f", FREKANSLAR)
def test_KARSIT_TY2c_cift_yonlu_FANTOM_modelleri_FK1_ile_AYNI(f):
    from pemf_ai.focus.model import model_koku

    assert _manifest()[f"ai_hub/odak/veri/{model_koku('FANTOM', f)}.onnx"]["sha256"] == CIFT_SHA[f]


def test_KRITIK_TY2c_tek_yonlu_planda_YEREL_ALAN_hedefin_kendi_yuksekliginde(At):
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import backend_to_olcum

    T = [20.0, At.taban_y + 27.0, 10.0]
    m = _KayitModel(At, ["tumor_x", "tumor_y", "tumor_z", "doz_mT"])
    oneri.oner("FANTOM", At, 0.4, model=m, hedef_P=T, fantom={"merkez_P": [0.0, At.taban_y + 30.0, 0.0], "theta": 0.3})
    Tm = backend_to_olcum(np.asarray(T, float).reshape(1, 3))[0]
    beklenen = At.alan_olcum(np.array([[Tm[0], At.taban_y + 27.0, Tm[2]]]))[0]
    assert m.M is not None and np.allclose(m.M, beklenen), (m.M, beklenen)


@pytest.mark.parametrize("f", FREKANSLAR)
def test_KRITIK_TY2c_GERCEK_tek_yonlu_model_GERCEK_fantom_tumorlerinde_PLAN_engelsiz_ve_DOZ_tutar(Kt, f):
    """Gerçek tek yönlü ONNX (AI model katmanı) + örnek kalibrasyon + tek yönlü eğri: FK0 P2 yerleşiminin üç tümörü üst yüzün 3 mm altında —
    plan engelsiz, tek yönlü, beklenen doz istenene ±%10, duty ≤ 0,5."""
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import TEK_YONLU, AlanModeli
    from pemf_ai.focus.model import model_al

    Af = AlanModeli(Kt, f_hz=f, bipolar=TEK_YONLU)
    m = model_al("FANTOM", f_hz=f, tek=True)
    assert "tumor_y" in m.ozellik_ad
    merkez = [0.0, Af.taban_y + 30.0, -6.7]
    for x, z in ((28.5, 2.3), (-29.8, 1.1), (0.3, -23.5)):
        T = [x, Af.taban_y + 27.0, z]
        tv = oneri.hedef_tavani("FANTOM", Af, hedef_P=T, fantom={"merkez_P": merkez, "theta": 0.0})["tavan_mT"]
        p = oneri.oner("FANTOM", Af, round(0.6 * tv, 3), model=m, hedef_P=T, fantom={"merkez_P": merkez, "theta": 0.0})
        assert p["engel"] is None, (f, x, z, p["engel"], p.get("engel_ek"))
        assert p["surus"] == "tek" and max(p["duty"]) <= 0.5, p
        assert abs(p["beklenen_mT"] / p["doz_mT"] - 1.0) <= 0.10, (f, x, z, p["beklenen_mT"], p["doz_mT"])

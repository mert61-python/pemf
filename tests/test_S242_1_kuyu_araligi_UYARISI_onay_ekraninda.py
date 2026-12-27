# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""S-242.1 (Y499 · 2.4.1 R4-B.3) — AI Pro onay ekranında %3–%8 bandındaki "kuyu aralığı sapması" KAPI UYARISI; eşik %8 (KP6) DEĞİŞMEZ.

ÖLÇÜLEN (istem 120 R1, sonda): KA KP6 (`84bdca17`) bandı hatta UYARI yaptı (`kd.uyarilar`, `kalibrasyon.engeller` boş, `pemf_valid` True)
ama aynı commit `kuyu_araligi_sapti`yi `pemf_kapisi.FIZIKSEL`e ekledi → uyarı da `warnings`'te aynı kodla geldiği için tüketim kapısı
onu ENGEL saydı: bant karesi lokalize SAYILMIYOR, öneri hiç oluşmuyor, onay ekranına uyarı ulaşamıyordu (R4-B.3 "yalnız uyarı, görünmez"
varsayımı kapıda tutmuyordu; OTB T-7 sabit numune referansındaki uyarı da aynı yoldan kesiliyordu — 15-12 TE-16 günlüğü "karelerin çoğu
tüketim kapısında `kuyu_araligi_sapti`").
SÖZLEŞME: `kuyu_araligi_sapti` YALNIZ hattın kalibrasyon özetindeki `engeller`de varsa (> %8; eski kalibrasyonda %10) keser; yalnız
uyarıysa kapıdan geçer ve `uyarilar`da sapmasıyla taşınır → önbellek (`kapi_uyarilari`) → `/ai/pro/propose` yanıtının `meta`sı (mühür
meta'sına da girer) → onay penceresi (arayüz testi `AiSpecApprovalModal.S242_1.kuyuAraligiUyari.test.tsx`). Özet yoksa / bozuksa / sapma
sayı değilse / hata kodu ise FAIL-CLOSED (engel). Öteki fiziksel kodlar AYNEN keser.
"""

from __future__ import annotations

import time
import types
import unittest.mock as um

import numpy as np
import pytest

from pemf_testkit.ortak.KA_KP6_kuyu_araligi_engeli import _isle, _sahte_aralik
from pemf_testkit.ortak.KD_sabit_duzlem_kalibrasyonu import sentetik  # noqa: F401  sentetik kabin fikstürü

BANT = "kuyu_araligi_sapti: eslenen kuyu araligi 20.30 / 20.30 mm, beklenen 19.3 mm (sapma %5.2 > %3)"
KA = {"sutun_mm": 20.3, "satir_mm": 20.3, "beklenen_mm": 19.3, "sapma": 0.052, "tolerans": 0.03, "gecti": False}
KARE = np.zeros((8, 8, 3), dtype=np.uint8)


def _sonuc(*, uyari=BANT, engeller=(), olcum=None, kal=True, hata=""):
    s = {"success": True, "pemf_valid": True, "warnings": [uyari], "error": hata}
    if kal:
        s["kalibrasyon"] = {
            "kip": "sabit_duzlem",
            "gecerli": not engeller,
            "engeller": list(engeller),
            "olcum": {"kuyu_araligi": dict(KA)} if olcum is None else olcum,
        }
    return s


def _kapi():
    from pemf_ai.cv_ortak import pemf_kapisi

    return pemf_kapisi


@pytest.mark.parametrize("kosulsuz", [False, True])
def test_KRITIK_S242_1_bant_UYARISI_kapidan_GECER_sapmasiyla_TASINIR(kosulsuz):
    k = _kapi().degerlendir(_sonuc(), model="petri", kosulsuz=kosulsuz)
    assert k["surulebilir"] is True and "kuyu_araligi_sapti" not in k["nedenler"], k
    assert k["uyarilar"] == [{"kod": "kuyu_araligi_sapti", "sapma": 0.052}], k


@pytest.mark.parametrize(
    "ad, sonuc",
    [
        ("> %8 ENGEL (özetteki engeller)", _sonuc(engeller=["kuyu_araligi_sapti"])),
        ("kalibrasyon özeti YOK", _sonuc(kal=False)),
        ("özet bozuk (engeller liste değil)", {**_sonuc(), "kalibrasyon": {"engeller": "kuyu_araligi_sapti"}}),
        ("sapma ölçümü YOK", _sonuc(olcum={})),
        ("sapma sayı değil", _sonuc(olcum={"kuyu_araligi": {"sapma": "?"}})),
        ("sapma NaN", _sonuc(olcum={"kuyu_araligi": {"sapma": float("nan")}})),
        ("sapma bool", _sonuc(olcum={"kuyu_araligi": {"sapma": True}})),
        ("ölçüm sözlük değil", _sonuc(olcum=[0.05])),
        ("hata kodu (uyarıda da aynı kod)", _sonuc(hata="kuyu_araligi_sapti: hat hedef uretmeden durdu")),
    ],
)
def test_KRITIK_S242_1_ENGEL_ve_FAIL_CLOSED_kollar_KESER(ad, sonuc):
    for kosulsuz in (False, True):  # FİZİKSEL: koşulsuzda da keser
        k = _kapi().degerlendir(sonuc, model="petri", kosulsuz=kosulsuz)
        assert k["surulebilir"] is False and "kuyu_araligi_sapti" in k["nedenler"], (ad, k)
        assert k["uyarilar"] == [], (ad, k)


def test_KRITIK_S242_1_bant_uyarisi_OTEKI_fiziksel_engeli_GIZLEMEZ():
    s = _sonuc()
    s["warnings"].append("kamera_oynamis: sabit sahne kalibrasyon karesiyle eslesmedi")
    s["kalibrasyon"]["engeller"] = ["kamera_oynamis"]
    k = _kapi().degerlendir(s, model="petri")
    assert k["surulebilir"] is False and k["nedenler"] == ["kamera_oynamis"], k


def test_KRITIK_S242_1_GERCEK_hat_bant_karesi_SURULEBILIR_8_ustu_KESER(sentetik, tmp_path, monkeypatch):  # noqa: F811
    """Gerçek petri hattı (sentetik kabin, KP6 düzeneği): %5 → kapı GEÇER + uyarı; %9 → ENGEL (eşik %8 DEĞİŞMEDİ)."""
    _sahte_aralik(monkeypatch, 0.05)
    k = _kapi().degerlendir(_isle(sentetik, tmp_path).to_dict(), model="petri")
    assert k["surulebilir"] is True and k["uyarilar"] == [{"kod": "kuyu_araligi_sapti", "sapma": 0.05}], k
    _sahte_aralik(monkeypatch, 0.09)
    k = _kapi().degerlendir(_isle(sentetik, tmp_path).to_dict(), model="petri")
    assert k["surulebilir"] is False and "kuyu_araligi_sapti" in k["nedenler"] and k["uyarilar"] == [], k


def _saglayici(uyari: str, engeller=()):
    from pemf_backend.ai import ai_pro_hedef as hedef

    class _Hat:
        def process_image(self, frame, **k):
            return types.SimpleNamespace(
                success=True,
                error="",
                method="sabit_duzlem",
                mm_per_px=0.5,
                warnings=[uyari],
                pemf_valid=not engeller,
                coord_frame="cabin_plane",
                layout={},
                plate={},
                kalibrasyon={
                    "kip": "sabit_duzlem",
                    "gecerli": not engeller,
                    "engeller": list(engeller),
                    "olcum": {"kuyu_araligi": dict(KA)},
                },
            ), {}

    class _S(hedef.PetriSaglayici):
        def _onbellek(self):
            return {"cfg": None}

        def _pipeline_kur(self, cache):
            return _Hat()

        def _overlay(self, pl, ctx, result):
            return None

        def _adaylar(self, result):
            return [
                {
                    "px": (4.0, 4.0),
                    "x": 10.0,
                    "y": -150.0,
                    "z": 20.0,
                    "organ_id": 1,
                    "reliability": 0.95,
                    "oncelik": 1.0,
                    "label": "Kuyu C2",
                    "cv_label": "Kuyu C2",
                    "id": 0,
                }
            ]

    s = _S()
    s.kosulsuz = False
    return s


@pytest.fixture()
def oneri(monkeypatch):
    import pemf_backend.ai.ai_pro_hedef as hedef
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis
    from fastapi.testclient import TestClient

    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")
    monkeypatch.setattr(hedef, "duzlem_surus_engeli", lambda _s: None)
    monkeypatch.setattr(
        hedef,
        "odak_plani",
        lambda *a, **k: {"kip": "KUYUCUK", "doz_mT": 0.6, "tavan_mT": 1.2, "duty": [0.2] * 7, "faz": [0.0] * 7},
    )
    snap = dict(air._ai_organ_cache)

    def _oner(s):
        r = s.localize(KARE, 0)
        meta = s.son_lokalizasyon_meta()
        with (
            um.patch.object(air, "_saglayici_meta", return_value=meta),
            um.patch.object(air, "_aktif_saglayici", return_value=s),
        ):
            alanlar = air._saglayici_cache_alanlari()
        air._ai_organ_cache.update(
            {
                "localized": bool(r[0]),
                "organ_id": 0,
                "model": "petri",
                "at": time.time(),
                "x_mm": r[1],
                "y_mm": r[2],
                "z_mm": r[3],
                "reliability": r[4],
                **alanlar,
            }
        )
        cevap = TestClient(apis.app).post(
            "/api/ai/pro/propose", json={"organ_id": 0, "model": "petri", "duration_minutes": 5}
        )
        return r, meta, alanlar, cevap

    yield _oner
    air._ai_organ_cache.clear()
    air._ai_organ_cache.update(snap)


def test_KRITIK_S242_1_UCTAN_UCA_bant_karesi_ONERI_meta_sinda_kapi_uyarisi(oneri):
    """Sağlayıcının GERÇEK `localize`i + kapı + önbellek alanları + GERÇEK `/ai/pro/propose` (TestClient): bant karesi lokalize olur,
    öneri oluşur ve yanıt `meta.kapi_uyarilari` sapmayı taşır (onay penceresi bunu gösterir)."""
    r, meta, alanlar, cevap = oneri(_saglayici(BANT))
    assert r[0] is True, f"bant karesi kapıda kesildi (KP6 gerilemesi): {meta.get('pemf_kapisi')}"
    assert alanlar["kapi_uyarilari"] == [{"kod": "kuyu_araligi_sapti", "sapma": 0.052}], alanlar
    assert alanlar["kapi_eylem"] == "" and alanlar["kapi_uyari"] == "", alanlar  # hazırlık şeridinde ENGEL iletisi YOK
    assert cevap.status_code == 200, cevap.text
    assert cevap.json()["meta"].get("kapi_uyarilari") == [{"kod": "kuyu_araligi_sapti", "sapma": 0.052}], cevap.json()


def test_KARSIT_S242_1_UCTAN_UCA_uyarisiz_karede_meta_ALANSIZ_engelde_ONERI_YOK(oneri):
    r, _, alanlar, cevap = oneri(_saglayici("sahne_denetimi_yok: kalibrasyon karesinde sabit sahne yeterli degil"))
    assert r[0] is True and alanlar["kapi_uyarilari"] == [] and cevap.status_code == 200, cevap.text
    assert "kapi_uyarilari" not in cevap.json()["meta"], cevap.json()["meta"]
    r, meta, alanlar, cevap = oneri(_saglayici(BANT.replace("%5.2", "%9.0"), engeller=["kuyu_araligi_sapti"]))
    assert r[0] is False and "kuyu_araligi_sapti" in meta["pemf_kapisi"]["nedenler"], meta
    assert cevap.status_code == 409, cevap.text  # lokalize değil → öneri YOK (eşik %8 AYNEN)


def test_S242_1_onbellek_alani_YALNIZ_sozluk_uyarilari_tasir():
    from pemf_backend.api import ai_router as air

    assert air._kapi_uyarilari(None) == [] and air._kapi_uyarilari({"surulebilir": True}) == []
    assert air._kapi_uyarilari({"uyarilar": ["x", {"kod": "kuyu_araligi_sapti", "sapma": 0.05}]}) == [
        {"kod": "kuyu_araligi_sapti", "sapma": 0.05}
    ]

# -*- coding: utf-8 -*-
"""UX-080 (istem 136B G5b-3a, B1 AZ + LISTE-243 karar 4 "her Hazırla'da kabin işareti denetimi kendiliğinden"; mercek B) — backend kolu.

ÖNCE: "kamera oynamış" kilidinde hazırlık önizlemesi işaret pozunu HİÇ tazelemiyordu (`isaret_tazele` yalnız sürüş döngüsünde) → kilit
operatör "İşaretleri denetle"ye basana dek sürüyor, ekran nedeni söylemiyordu; 120 sn sonra "konumlandırılamadı".
SÖZLEŞME: hazırlık önizlemesi kamera KARARLI olunca BİR KEZ (`_isaret_denendi`) kabin işaretlerinden pozu denetler —
`kabin_isaret_konumu.guncelle(<3 kare>, <seçili kamera>, kaynak="hazirlik")`; yazıldıysa hemen yeniden ölçer (`_ai_relocalize`). Kaynak
"hazirlik" OTOMATİK yoldur (INC-B-5): ölçülemeyen sahne referans YAZDIRMAZ (örtülü kare operatörsüz referans olmaz). Kedi hattı atlanır;
hata önizlemeyi DURDURMAZ. Kapı GEVŞEMEZ: kare başı sabit sahne denetimi değişmedi, bobin sürülmez.
"""

from __future__ import annotations

import types

import numpy as np
import pytest
from pemf_backend.ai import ai_pro_hedef
from pemf_backend.api import ai_router as air

from pemf_testkit.ortak.KP_ai_router_ai_pro_donguleri import _Kamera, _kamera_kur


class _Cap:
    def __init__(self, n=2, bos=False):
        self.okunan = 0
        self.n = n
        self.bos = bos

    def read(self):
        self.okunan += 1
        if self.bos:
            return False, None
        return True, np.full((4, 4, 3), self.okunan, np.uint8)


@pytest.fixture()
def guncelle(monkeypatch):
    from pemf_backend.cabin import kabin_isaret_konumu as kik

    cagri = []
    yanit = {"yazildi": True, "farkMm": 12.0}

    def _g(bgrler, kare, *, kaynak="ekran", gosterim=None):
        cagri.append({"adet": len(bgrler), "kare": kare, "kaynak": kaynak})
        return dict(yanit)

    monkeypatch.setattr(kik, "guncelle", _g)
    monkeypatch.setattr(ai_pro_hedef, "secili_kamera_indeksi", lambda: 2)
    monkeypatch.setattr(ai_pro_hedef, "secili_kamera_kimligi", lambda: {"ad": "FHD"})
    return cagri, yanit


def _sag(ad):
    return types.SimpleNamespace(ad=ad)


def test_KRITIK_arastirmada_3_kareyle_OTOMATIK_kaynakla_denetler_yazildiysa_hemen_yeniden_olcer(monkeypatch, guncelle):
    cagri, _ = guncelle
    monkeypatch.setattr(air, "_ai_relocalize", False)
    cap = _Cap()
    air._hazirlik_isaret_denetimi(cap, np.zeros((4, 4, 3), np.uint8), _sag("petri"))
    assert cagri == [
        {"adet": air._HAZIRLIK_ISARET_KARE, "kare": {"indeks": 2, "kimlik": {"ad": "FHD"}}, "kaynak": "hazirlik"}
    ]
    assert cap.okunan == air._HAZIRLIK_ISARET_KARE - 1
    assert air._ai_relocalize is True


def test_KARSIT_yazilmadiysa_yeniden_olcum_ZORLANMAZ_okunamayan_kare_atlanir(monkeypatch, guncelle):
    cagri, yanit = guncelle
    yanit["yazildi"] = False
    monkeypatch.setattr(air, "_ai_relocalize", False)
    air._hazirlik_isaret_denetimi(_Cap(bos=True), np.zeros((4, 4, 3), np.uint8), _sag("fantom"))
    assert cagri[0]["adet"] == 1 and cagri[0]["kaynak"] == "hazirlik"
    assert air._ai_relocalize is False


def test_KARSIT_kedi_hattinda_DENETIM_YOK(monkeypatch, guncelle):
    cagri, _ = guncelle
    air._hazirlik_isaret_denetimi(_Cap(), np.zeros((4, 4, 3), np.uint8), _sag("kedi"))
    assert cagri == []


def test_hata_onizlemeyi_DURDURMAZ(monkeypatch, caplog):
    from pemf_backend.cabin import kabin_isaret_konumu as kik

    def _patla(*a, **k):
        raise RuntimeError("kamera meşgul")

    monkeypatch.setattr(kik, "guncelle", _patla)
    monkeypatch.setattr(air, "_ai_relocalize", False)
    air._hazirlik_isaret_denetimi(_Cap(), np.zeros((4, 4, 3), np.uint8), _sag("petri"))
    assert air._ai_relocalize is False
    assert any("kendiliğinden kabin işareti denetimi yapılamadı" in r.getMessage() for r in caplog.records)


def test_KRITIK_hazirlik_dongusu_kamera_KARARLI_olunca_BIR_KEZ_denetler(monkeypatch):
    """Döngü: 4 kare; kararlılık ilk karede sağlanır → denetim tek kez, ilk kararlı kareyle."""
    kareler = [np.full((8, 8, 3), i, np.uint8) for i in range(4)]

    def _bitir():
        air._ai_hazirlik_active = False

    kamera = _Kamera(kareler, _bitir)
    _kamera_kur(monkeypatch, kamera)
    monkeypatch.setattr(air.kabin_kamerasi, "KARE_KARARLILIK_SN", 0.0)
    sag = types.SimpleNamespace(ad="petri", yukle=lambda: None)
    monkeypatch.setattr(air, "_aktif_saglayici", lambda: sag)
    denetim = []
    monkeypatch.setattr(
        air, "_hazirlik_isaret_denetimi", lambda cap, kare, s: denetim.append((int(kare[0, 0, 0]), s.ad))
    )
    monkeypatch.setattr(air, "_localize_organ", lambda kare, oid: (False, 0.0, 0.0, 0.0, 0.0, None, True, None))
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": False, "organ_id": -1, "at": 0.0})
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", True)
    air._ai_hazirlik_loop()
    assert len(denetim) == 1 and denetim[0][1] == "petri", denetim


def test_isaret_tazele_kapisi_AYNEN_kare_basi_tazeleme_YALNIZ_suruste():
    """Kare başı işaret tazeleme (`isaret_tazele`) hâlâ yalnız sürüş döngüsünde — UX-080 hazırlık BAŞINDA tek denetim ekler."""
    import inspect

    assert 'getattr(air, "_ai_loop_active", False)' in inspect.getsource(ai_pro_hedef.isaret_tazele)


def test_KRITIK_UCTAN_UCA_arastirma_hazirligi_ISARET_pozunu_kendiliginden_DENETLER(monkeypatch, guncelle):
    """Döngü + gerçek `_hazirlik_isaret_denetimi`: araştırma hazırlığı (petri) başında kabin işaret denetimi KENDİLİĞİNDEN, tek kez,
    otomatik kaynakla (önce: hazırlık işaret pozunu hiç denetlemiyordu — kilit operatör eylemine dek sürüyordu)."""
    cagri, _ = guncelle
    kareler = [np.full((8, 8, 3), i, np.uint8) for i in range(8)]

    def _bitir():
        air._ai_hazirlik_active = False

    kamera = _Kamera(kareler, _bitir)
    _kamera_kur(monkeypatch, kamera)
    monkeypatch.setattr(air.kabin_kamerasi, "KARE_KARARLILIK_SN", 0.0)
    monkeypatch.setattr(air, "_aktif_saglayici", lambda: types.SimpleNamespace(ad="petri", yukle=lambda: None))
    monkeypatch.setattr(air, "_localize_organ", lambda kare, oid: (False, 0.0, 0.0, 0.0, 0.0, None, True, None))
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": False, "organ_id": -1, "at": 0.0})
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", False)
    air._ai_hazirlik_loop()
    assert [c["kaynak"] for c in cagri] == ["hazirlik"], cagri


def test_KRITIK_kamera_KARARLI_olmadan_denetim_YOK_ilk_kararli_kareyle(monkeypatch):
    """KA KP5: ısınmamış (kararsız) kare lokalize edilmediği gibi işaret denetimine de verilmez — ilk KARARLI kare (3.) kullanılır."""
    kareler = [np.full((8, 8, 3), i, np.uint8) for i in range(5)]

    def _bitir():
        air._ai_hazirlik_active = False

    class _Izci:
        def __init__(self, cap=None):
            self.n = 0

        def kare(self, frame):
            self.n += 1
            return self.n >= 3

    kamera = _Kamera(kareler, _bitir)
    _kamera_kur(monkeypatch, kamera)
    monkeypatch.setattr(air.kabin_kamerasi, "KararlilikIzci", _Izci)
    monkeypatch.setattr(air, "_aktif_saglayici", lambda: types.SimpleNamespace(ad="petri", yukle=lambda: None))
    denetim = []
    monkeypatch.setattr(air, "_hazirlik_isaret_denetimi", lambda cap, kare, s: denetim.append(int(kare[0, 0, 0])))
    monkeypatch.setattr(air, "_localize_organ", lambda kare, oid: (False, 0.0, 0.0, 0.0, 0.0, None, True, None))
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": False, "organ_id": -1, "at": 0.0})
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", True)
    air._ai_hazirlik_loop()
    assert denetim == [2], denetim

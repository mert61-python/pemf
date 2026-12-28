# -*- coding: utf-8 -*-
"""INC-B-20 (R4 artımlı R4a-6 VG-1, Y652, istem 136B G5b-3b) — hazırlık başındaki kendiliğinden kabin işareti denetimi (UX-080) TEK ATIŞTI:
`_isaret_denendi` sonuca bakmadan True oluyordu → görüntü kalitesi (ışık henüz açılmadı), tek uyumlu poz ("aday" — ikinci uyumlu çözüm onu
doğrular), uç meşgul ya da beklenmeyen hata sonucunda o hazırlıkta bir daha DENENMİYORDU; kamera koparılıp yeniden açılınca da.
SÖZLEŞME: `_hazirlik_isaret_denetimi` kesin olmayan sonuçta True döner ("yeniden dene"); döngü sonraki kararlı karede yeniden dener (en çok
`_HAZIRLIK_ISARET_AZAMI_DENEME`); yazıldı / kesin red (yetersiz, kamera yeri …) / kedi → bir daha denenmez; yeni açılan kamerada sayaç sıfırlanır.
Kapı GEVŞEMEZ (yazım kararı AYNEN `cabin_marker_pos.guncelle`'de; bobin sürülmez).
"""

from __future__ import annotations

import types

import numpy as np
import pytest
from pemf_backend.ai import ai_pro_target as ai_pro_hedef
from pemf_backend.api import ai_router as air

from pemf_testkit.shared.KP_ai_router_ai_pro_loops import _Kamera, _kamera_kur


class _Cap:
    def read(self):
        return True, np.zeros((4, 4, 3), np.uint8)


def _sag(ad):
    return types.SimpleNamespace(ad=ad, yukle=lambda: None)


@pytest.fixture()
def guncelle_yaniti(monkeypatch):
    from pemf_backend.cabin import cabin_marker_pos as kik

    yanit: dict = {}
    monkeypatch.setattr(kik, "guncelle", lambda bgrler, kare, *, kaynak="ekran", gosterim=None: dict(yanit))
    monkeypatch.setattr(ai_pro_hedef, "secili_kamera_indeksi", lambda: 0)
    monkeypatch.setattr(ai_pro_hedef, "secili_kamera_kimligi", lambda: {"ad": "FHD"})
    return yanit


@pytest.mark.parametrize(
    "yanit, yeniden",
    [
        ({"gecerli": False, "neden": "kalite"}, True),
        ({"gecerli": True, "neden": "aday"}, True),
        ({"gecerli": False, "neden": "mesgul"}, True),
        ({"gecerli": True, "yazildi": True}, False),
        ({"gecerli": True, "neden": None}, False),  # güncel poz — kesin
        ({"gecerli": False, "neden": "yetersiz"}, False),  # kesin red: operatör eylemi gerekir (panel nedeni söyler)
        ({"gecerli": False, "neden": "kamera_yeri"}, False),
    ],
)
def test_KRITIK_sonuc_kesin_degilse_YENIDEN_DENE_der(guncelle_yaniti, yanit, yeniden):
    guncelle_yaniti.clear()
    guncelle_yaniti.update(yanit)
    assert air._hazirlik_isaret_denetimi(_Cap(), np.zeros((4, 4, 3), np.uint8), _sag("petri")) is yeniden


def test_hata_ve_kedi(monkeypatch):
    from pemf_backend.cabin import cabin_marker_pos as kik

    def _patla(*a, **k):
        raise RuntimeError("x")

    monkeypatch.setattr(kik, "guncelle", _patla)
    assert air._hazirlik_isaret_denetimi(_Cap(), np.zeros((4, 4, 3), np.uint8), _sag("petri")) is True
    assert air._hazirlik_isaret_denetimi(_Cap(), np.zeros((4, 4, 3), np.uint8), _sag("kedi")) is False


def _dongu(monkeypatch, kameralar, yanitlar, aralik=0.0):
    """Hazırlık döngüsü; `yanitlar` sırayla `_hazirlik_isaret_denetimi` dönüşü (yeniden dene?), çağrılan kare değerleri döner.
    `aralik`: INC-B-25 yeniden deneme aralığı (sn) — sayım / sıfırlama testlerinde 0 (her kararlı kare aday), aralık testinde gerçek değer."""
    denetim: list[int] = []
    monkeypatch.setattr(air, "_HAZIRLIK_ISARET_YENIDEN_ARALIK_SN", aralik, raising=False)

    def _bitir():
        air._ai_hazirlik_active = False

    sira = list(kameralar)
    ilk = sira.pop(0)
    _kamera_kur(monkeypatch, ilk)
    monkeypatch.setattr(air, "_kamera_yeniden_ac", lambda cap, acma: sira.pop(0) if sira else cap)
    monkeypatch.setattr(air, "_kamera_koptu_isaretle", lambda: None)
    monkeypatch.setattr(air.time, "sleep", lambda s: None)
    monkeypatch.setattr(air.cabin_camera, "KARE_KARARLILIK_SN", 0.0)
    monkeypatch.setattr(air, "_aktif_saglayici", lambda: _sag("petri"))

    def _denetle(cap, kare, s):
        denetim.append(int(kare[0, 0, 0]))
        return yanitlar.pop(0) if yanitlar else False

    monkeypatch.setattr(air, "_hazirlik_isaret_denetimi", _denetle)
    monkeypatch.setattr(air, "_localize_organ", lambda kare, oid: (False, 0.0, 0.0, 0.0, 0.0, None, True, None))
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": False, "organ_id": -1, "at": 0.0})
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", True)
    for k in kameralar:
        k.bitir = _bitir if k is kameralar[-1] else (lambda: None)
    air._ai_hazirlik_loop()
    return denetim


def _kareler(*degerler):
    return [None if d is None else np.full((8, 8, 3), d, np.uint8) for d in degerler]


def test_KRITIK_dongu_kesin_olmayan_sonucta_sonraki_karede_YENIDEN_dener_ve_kesinde_DURUR(monkeypatch):
    kamera = _Kamera(_kareler(1, 2, 3, 4, 5), lambda: None)
    assert _dongu(monkeypatch, [kamera], [True, False]) == [1, 2]


def test_KRITIK_dongu_en_cok_AZAMI_deneme(monkeypatch):
    kamera = _Kamera(_kareler(*range(1, 9)), lambda: None)
    denetim = _dongu(monkeypatch, [kamera], [True] * 10)
    assert denetim == list(range(1, air._HAZIRLIK_ISARET_AZAMI_DENEME + 1))


def test_KRITIK_yeni_acilan_kamerada_denetim_YENIDEN(monkeypatch):
    """Kesin sonuçtan sonra kamera koptu (3 okunamayan kare) ve YENİ kamera açıldı → yeni kamerada da bir kez denetlenir."""
    ilk = _Kamera(_kareler(1, 2, None, None, None), lambda: None)
    yeni = _Kamera(_kareler(7, 8, 9), lambda: None)
    assert _dongu(monkeypatch, [ilk, yeni], [False, False]) == [1, 7]


def test_KARSIT_ayni_kamera_yeniden_acilamadiysa_sayac_SIFIRLANMAZ(monkeypatch):
    kamera = _Kamera(_kareler(1, None, None, None, 2, 3), lambda: None)
    assert _dongu(monkeypatch, [kamera], [False]) == [1]


class _SaatliKamera(_Kamera):
    """Her kare okunuşu sahte saati 1 sn ilerletir (gerçek kamera ~kare / sn değil; aralık ölçüsü için yeterli)."""

    def __init__(self, kareler, saat):
        super().__init__(kareler, lambda: None)
        self.saat = saat

    def read(self):
        self.saat["t"] += 1.0
        return super().read()


def test_KRITIK_INCB25_yeniden_deneme_bitisik_karede_degil_ARALIKLI(monkeypatch):
    """INC-B-25 (erken inceleme B:G5b-3b DG-4 · B-G5b-3b-4 · B-G5b-3b-02, Y660): kesin olmayan sonuçtan sonraki denemeler aralıksızdı —
    KararlilikIzci bir kez tamam olunca her karede True döner, 3 deneme ~1 sn'de tükeniyordu; geçici neden (ışık henüz açılmadı · uç meşgul)
    bu sürede geçmez. SÖZLEŞME: denemeler arasında en az `_HAZIRLIK_ISARET_YENIDEN_ARALIK_SN`; ilk deneme beklemez; sayı tavanı AYNEN."""
    saat = {"t": 100.0}
    monkeypatch.setattr(air.time, "monotonic", lambda: saat["t"])
    kamera = _SaatliKamera(_kareler(*range(1, 13)), saat)
    # INC-B-31 T3 (erken inceleme B:G5b-3c, Y670): beklenen değer denetlenen sabitten TÜRETİLMEZ — sözleşme "en az 3 sn" sabitlenir
    # (2,0 / 4,0 mutantları ve `>=` → `>` yaşıyordu; tamsayı olmayan değerde int() kesmesi testin anlamını bozuyordu). Önce-KIRMIZI: eski
    # kodda sabit yok → None.
    assert getattr(air, "_HAZIRLIK_ISARET_YENIDEN_ARALIK_SN", None) == 3.0
    denetim = _dongu(monkeypatch, [kamera], [True] * 10, aralik=air._HAZIRLIK_ISARET_YENIDEN_ARALIK_SN)
    assert denetim == [1, 4, 7]  # her okunuş 1 sn: kare 1'de ilk deneme, sonra ancak 3 sn GEÇİNCE (kare 4, kare 7)

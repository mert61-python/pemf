# -*- coding: utf-8 -*-
"""INC-B-4 (erken inceleme B:G2b, B-G2b-R4B4-1 / G2b-R4B4-1 — istem 136B G5b-3a) — seansta gevşek kademe YAPIŞKAN kalmaz.

ÖLÇÜLEN (R4-B.4 sonrası): seansta sıra `surus_kademe_sirasi(son)` = (son, 0); gevşek kademe (k > 0) bir kez kabul edilince k kapıdan
geçtikçe varsayılan maske (kademe 0) BİR DAHA denenmez — ışık normale dönse de seans sonuna dek normal ışıkta doğruluğu ölçülmemiş
gevşek maskeli ızgara kullanılır; `_son_kademe` seanslar boyunca da taşınır (`odak_ayarla` dokunmaz).
NEDEN `_son_kademe = None` DEĞİL: seans, ≤ 120 sn taze hazırlığın kabul ettiği kademeyle başlar (hazırlık TAM sıra) — sıfırlamak parlak
ışıkta (yalnız k ≥ 2 geçerken) seans sırasını (0, 1) yapar, plaka hiç doğrulanmaz → kayıp STOP'u (gerileme).
SÖZLEŞME: seansın İLK turunda ve sonra her `SURUS_SIFIR_YOKLAMA_TUR` turda bir sıra (0, son) — varsayılan önce; geçerse son kabul 0'a
döner (sonraki turlar (0, 1)); geçmezse son kabul edilen kademe aynı turda denenir (tur yine en çok 2 ızgara — R4-B.4 AYNEN). Öteki
turlar (son, 0) AYNEN; hazırlıkta TAM sıra AYNEN; kapı GEVŞEMEZ (her kademe aynı `kabul`).
"""

from __future__ import annotations

from pemf_testkit import ka_fikstur_yardimci as fy
from pemf_testkit.ortak import TE16_TE6_izgara_DOGRULANMADI_gercek_neden_ve_surus_BASLAMADI as T
from pemf_testkit.ortak.R4B4_SURUSTE_kademe_siniri_son_kabulden import _izgara_sayaci
from pemf_testkit.ortak.R242_TE6b_fazla_isik_plaka_kademesi import _hat
from pemf_testkit.petri_plaka_aparati import plaka_adaylari


def _pg():
    from pemf_ai.inference_petri_dish.petri_cv_v2 import plate_grid

    return plate_grid


class _Pl:
    def __init__(self, cfg, **k):
        self.cfg = cfg


_CACHE = {"cls": _Pl, "cfg": None, "yolo_path": None, "yolo": None}


def test_KRITIK_surus_sirasi_SIFIR_ONCE_yoklamasi_varsayilani_once_dener():
    pg = _pg()
    assert pg.SURUS_SIFIR_YOKLAMA_TUR == 5
    assert pg.surus_kademe_sirasi(2, sifir_once=True) == (0, 2)
    assert pg.surus_kademe_sirasi(len(pg.PEMBE_KADEMESI) - 1, sifir_once=True) == (0, len(pg.PEMBE_KADEMESI) - 1)
    # son kabul 0 / bilinmiyor / bozuk → AYNEN (0, 1)
    for son in (0, None, -1, "2", True):
        assert pg.surus_kademe_sirasi(son, sifir_once=True) == (0, 1), son
    assert pg.surus_kademe_sirasi(2) == (2, 0), "yoklamasız tur R4-B.4 AYNEN"


def test_KRITIK_saglayici_SEANSIN_ilk_turunda_ve_her_5_turda_VARSAYILAN_once():
    from pemf_backend.ai import ai_pro_hedef as hedef

    s = hedef.PetriSaglayici()
    s._son_kademe = 2  # önceki hazırlık / seans parlak ışıkta kademe 2 kabul etti
    hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": "KUYUCUK"}, "Kuyu C3")
    siralar = [s._pipeline_kur(_CACHE).kademe_sirasi for _ in range(11)]
    assert siralar == [(0, 2)] + [(2, 0)] * 4 + [(0, 2)] + [(2, 0)] * 4 + [(0, 2)], siralar
    # yeni seans (yeni mühür) sayacı sıfırlar: ilk tur yine varsayılan önce
    hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": "KUYUCUK"}, "Kuyu C3")
    assert s._pipeline_kur(_CACHE).kademe_sirasi == (0, 2)
    assert s._pipeline_kur(_CACHE).kademe_sirasi == (2, 0)


def test_KARSIT_HAZIRLIKTA_sira_TAM_yoklama_sayaci_ILERLEMEZ():
    from pemf_backend.ai import ai_pro_hedef as hedef

    s = hedef.PetriSaglayici()
    s._son_kademe = 2
    for _ in range(7):
        assert s._pipeline_kur(_CACHE).kademe_sirasi is None
    hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": "KUYUCUK"}, "Kuyu C3")
    assert s._pipeline_kur(_CACHE).kademe_sirasi == (0, 2), "hazırlık turları seans yoklamasını kaydırmamalı"


def test_KRITIK_isik_DUZELINCE_yoklama_turunda_kabul_0_a_doner_sonra_0_1():
    """Sağlayıcı: yoklama turunda varsayılan kabul edilir → son kabul 0 → sonraki turlar (0, 1) (gevşek kademe yapışmaz)."""
    from pemf_backend.ai import ai_pro_hedef as hedef

    s = T._saglayici([(plaka_adaylari(), [], T._plaus(True, 22))] * 3)
    hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": "KUYUCUK"}, "Kuyu C3")
    s._son_kademe = 2
    asil_kur = s._pipeline_kur  # düzeneğin sahte hattı (kare tüketir)
    siralar = []

    def _kur(cache):
        pl = asil_kur(cache)
        # sıra GERÇEK `PetriSaglayici._pipeline_kur`'dan (sayaç + son kabul); normal ışık: sıranın ilki geçer
        sira = hedef.PetriSaglayici._pipeline_kur(s, _CACHE).kademe_sirasi
        siralar.append(sira)
        pl.kabul_kademesi = sira[0]
        return pl

    s._pipeline_kur = _kur
    for _ in range(3):
        s.localize(T.KARE, 0)
    assert siralar == [(0, 2), (0, 1), (0, 1)], siralar
    assert s._son_kademe == 0


def test_KRITIK_GERCEK_hat_normal_isikta_sira_0_2_VARSAYILAN_kabul_TEK_izgara(tmp_path, monkeypatch):
    """Gerçek kare + gerçek ızgara: yoklama sırası normal ışıkta ilk denemede varsayılanı kabul eder (2. ızgara kurulmaz)."""
    pg = _pg()
    hat = _hat(tmp_path)
    hat.kademe_sirasi = pg.surus_kademe_sirasi(2, sifir_once=True)
    cagri = _izgara_sayaci(monkeypatch)
    res, _ = hat.process_image(fy.kare(fy.DOGRU[0]))
    assert cagri == [pg.PEMBE_KADEMESI[0]] and hat.kabul_kademesi == 0, (cagri, res.error)

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KT1b (istem 89 · Y402) — `pemf_backend.session.coil_settings`: seansın bobin başına ayar kaydı (geçmiş + PDF tek kaynak).

Eski / Otomatik / AI Pro kaydı ve BOZUK kayıt okunurken satır UYDURULMAZ (None) — tıbbi raporda yarım değer gösterilmez.
"""

from __future__ import annotations

import json

import pytest
from pemf_backend.common import translate as ceviri
from pemf_backend.session import coil_settings as ba


def _prm(**kv):
    return {k: {"value": v, "unit": ""} for k, v in kv.items()}


_SATIRLAR = [
    {"coil_id": 1, "frequency": 63.0, "duty": 20.0, "phase": 0.0, "duration_minutes": 1},
    {"coil_id": 2, "frequency": 147.0, "duty": 50.0, "phase": 300.0, "duration_minutes": 5, "fazla": "atılır"},
]


def test_yaz_oku_gidis_donus_yalniz_bilinen_alanlar():
    ham = ba.json_yaz(_SATIRLAR)
    assert "fazla" not in ham
    oku = ba.oku(_prm(bobin_ayarlari=ham))
    assert oku == [
        {"coil_id": 1, "frequency": 63.0, "duty": 20.0, "phase": 0.0, "duration_minutes": 1.0},
        {"coil_id": 2, "frequency": 147.0, "duty": 50.0, "phase": 300.0, "duration_minutes": 5.0},
    ]
    assert ba.araliklar(oku) == {
        "frequency": [63.0, 147.0], "duty": [20.0, 50.0], "phase": [0.0, 300.0], "duration_minutes": [1.0, 5.0],
    }  # fmt: skip


@pytest.mark.parametrize(
    "parametreler",
    [
        None,
        {},
        _prm(baska="x"),
        {"bobin_ayarlari": "düz metin (sözlük değil)"},
        _prm(bobin_ayarlari=""),
        _prm(bobin_ayarlari="{bozuk"),
        _prm(bobin_ayarlari="[]"),
        _prm(bobin_ayarlari=json.dumps({"coil_id": 1})),
        _prm(bobin_ayarlari="7"),
        _prm(bobin_ayarlari=json.dumps([{"coil_id": 1, "frequency": 1}])),
        _prm(bobin_ayarlari=json.dumps([{**_SATIRLAR[0], "duty": "yüzde"}])),
        _prm(bobin_ayarlari='[{"coil_id": 1, "frequency": Infinity, "duty": 1, "phase": 0, "duration_minutes": 1}]'),
    ],
)
def test_KARSIT_eski_yok_ya_da_BOZUK_kayit_None_satir_uydurulmaz(parametreler):
    assert ba.oku(parametreler) is None
    assert ba.araliklar(ba.oku(parametreler)) is None


def test_baslatma_turu_yalniz_bilinen_degerler():
    assert ba.baslatma_turu(_prm(baslatma_turu="toplu")) == "toplu"
    assert ba.baslatma_turu(_prm(baslatma_turu="bobin")) == "bobin"
    assert ba.baslatma_turu(_prm(baslatma_turu="hepsi")) is None
    assert ba.baslatma_turu(None) is None


def test_ozet_metni_tr_en_ve_ondalik():
    a = {"frequency": [63.0, 147.0], "duty": [20.0, 50.0], "phase": [0.0, 300.0], "duration_minutes": [1.0, 5.0]}
    assert ba.ozet_metni(a, dil="tr") == "63–147 Hz · Duty %20–50 · 0–300° · 1–5 dk"
    assert ba.ozet_metni(a, dil="en") == "63–147 Hz · Duty 20–50% · 0–300° · 1–5 min"
    tek = {"frequency": [76.5, 76.5], "duty": [25.0, 25.0], "phase": [0.0, 0.0], "duration_minutes": [3.0, 3.0]}
    assert ba.ozet_metni(tek, dil="tr") == ceviri.t(
        "pdf.seans.bobinAyarAraligi", dil="tr", frekans="76,5", duty="25", faz="0", sure="3"
    )
    assert ba.ozet_metni(tek, dil="en") == "76.5 Hz · Duty 25% · 0° · 3 min"

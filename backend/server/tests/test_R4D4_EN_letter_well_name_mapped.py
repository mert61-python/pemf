# -*- coding: utf-8 -*-
"""R4-D.4 (istem 120 R2 · 2.4.1 R4 mercek D) — EN seçiliyken AI Pro petri seansının modu "AI Pro · Well Plate · Kuyu D3" çıkıyordu.

KÖK: mod etiketinin hedef parçası `_NUMARALI = ^(.+) (\\d+)$` yalnız RAKAMLI numarayı tanıyordu; kuyu adları HARFLİ ("Kuyu D3", "Kuyu C6"
— `ai_pro_hedef` kuyu `ad`ı) → parça AYNEN kalıyor, PDF "Mode" hücresi ve geçmiş kartı EN'de Türkçe "Kuyu". (`target_condition` yolu —
`_AI_PRO_KAYIT_HEDEF_DESENI` — harfi zaten kapsıyordu; yalnız MOD satırı kaçıyordu.) Arayüz eşi `sessionValueTag.ts` aynı kısıt (jest
`sessionValueTag.R4D4.wellLetter`).
SÖZLEŞME: "<Kuyu|Tümör> <[A-Z]?rakam>" parçası istek dilinde; TR çıktı ham değerle BAYT BAYT aynı; tanınmayan parça AYNEN.
"""

from __future__ import annotations

import pytest

from pemf_testkit import i18n_helper as iy


def _mod(dil: str, mod: str):
    from pemf_backend.common import translate as ceviri
    from pemf_backend.session import session_status as seans_durum

    j = ceviri.istek_dili_var.set(dil)
    try:
        return seans_durum.mod_etiketi(mod)
    finally:
        ceviri.istek_dili_var.reset(j)


@pytest.mark.parametrize(
    ("mod", "hedef"),
    [
        ("AI Pro · Petri Kuyu · Kuyu D3", "D3"),
        ("AI Pro · Petri Kuyu · Kuyu C6", "C6"),
        ("AI Pro · Petri Kuyu · Kuyu 3", "3"),
        ("AI Pro · Fantom Tümör · Tümör T1", "T1"),
    ],
)
def test_KRITIK_EN_mod_etiketinde_harfli_numarali_hedef_CEVRILIR(mod, hedef):
    en = iy.katalog("sunucu", "en")
    cikti = _mod("en", mod)
    tur = "seans.aiProMod.kuyu" if "Kuyu" in mod else "seans.aiProMod.tumor"
    assert cikti.endswith(f" · {en[tur]} {hedef}"), f"EN'de Türkçe kaldı: {cikti!r}"
    assert "Kuyu" not in cikti and "Tümör" not in cikti, cikti


@pytest.mark.parametrize(
    "mod", ["AI Pro · Petri Kuyu · Kuyu D3", "AI Pro · Petri Kuyu · Kuyu 12", "AI Pro · Fantom Tümör · Tümör T1"]
)
def test_KARSIT_TR_cikti_ham_deger_ile_BAYT_BAYT_ayni(mod):
    assert _mod("tr", mod) == mod


@pytest.mark.parametrize("parca", ["Kuyu d3", "Kuyu DD3", "Kuyu D", "Odak-B3", "Kuyu 3a"])
def test_KARSIT_desene_uymayan_parca_AYNEN(parca):
    mod = f"AI Pro · Petri Kuyu · {parca}"
    assert _mod("en", mod).endswith(f" · {parca}")

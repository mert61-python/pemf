# -*- coding: utf-8 -*-
"""INC-B-26 (A:G5b-1b DG-3, Y663) — analiz zaman aşımındaki "kayıt sürüyor" iletisi menüdeki GERÇEK Geçmiş yolunu söyler (TR + EN).

ÖLÇÜLEN (0693d1b5): B4-KABUK seans + yapay zekâ geçmişini tek "Geçmiş" sayfasında sekmeli topladı ("Geçmiş › Yapay zekâ";
araştırmacıda sekme "Analizler"); `ai.hata.kayitSuruyor` hâlâ olmayan "AI Geçmişi"ni yenileyin diyordu. Yol ARAYÜZ kataloğundan okunur
(`kabuk.menu.gecmis` › `kabuk.gecmis.yapayZeka` / `analizler`) — sekme yeniden adlandırılırsa kapı kırmızı olur.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
OLU = {"tr": ("AI Geçmişi",), "en": ("AI History",)}


def _oku(dil: str, ad: str) -> dict:
    return json.loads((KOK / "frontend" / "ui" / "src" / "i18n" / dil / f"{ad}.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCB26_kayit_suruyor_iletisi_GERCEK_gecmis_yolunu_soyler(dil):
    kabuk = _oku(dil, "kabuk")
    metin = _oku(dil, "ai")["hata"]["kayitSuruyor"]
    yol = f"{kabuk['menu']['gecmis']} › {kabuk['gecmis']['yapayZeka']}"
    assert yol in metin, f"{dil}: gerçek yol {yol!r} söylenmiyor: {metin!r}"
    assert kabuk["gecmis"]["analizler"] in metin, f"{dil}: araştırmacının sekme adı söylenmiyor: {metin!r}"
    assert not [o for o in OLU[dil] if o in metin], f"{dil}: olmayan menü adı söyleniyor: {metin!r}"

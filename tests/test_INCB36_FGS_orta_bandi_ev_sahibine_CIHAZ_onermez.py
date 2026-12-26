# -*- coding: utf-8 -*-
"""INC-B-36 MET-2 (K-b52, Y691) — yüz ağrısı "orta" bandının yorumu EV SAHİBİNE de gösterilir: cihaz tedavisi önermez, bekletmez.

ÖLÇÜLEN: `ai.fgs.orta.metin` "Otonom PEMF terapisi uygulanabilir; belirti 1-2 günden uzun sürerse veteriner hekime danışın." diyordu.
Ev sahibi profilinde cihaz sürme yoktur ve orta düzey ağrıda 1-2 gün beklemek yanlış öğüttür → hekime VAKİT KAYBETMEDEN yönlendirilir.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
CIHAZ = {"tr": r"otonom|terapi|tedavi|PEMF|seans", "en": r"autonomous|therap|treatment|PEMF|session"}
HEKIM = {"tr": r"vakit kaybetmeden veteriner hekim", "en": r"veterinarian without delay"}
BEKLET = {"tr": r"\d+\s*-\s*\d+\s*gün|uzun sürerse", "en": r"\d+\s*-\s*\d+\s*day|lasts longer|persist"}


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCB36_orta_band_metni_cihaz_onermez_hekime_BEKLETMEDEN_yollar(dil):
    fgs = json.loads((KOK / f"frontend/ui/src/i18n/{dil}/ai.json").read_text(encoding="utf-8"))["fgs"]
    metin = fgs["orta"]["metin"]
    assert not re.search(CIHAZ[dil], metin, re.I), f"{dil}: ev sahibi ekranında cihaz / tedavi önerisi: {metin!r}"
    assert not re.search(BEKLET[dil], metin, re.I), f"{dil}: ağrı bulgusunda beklemeyi öğütlüyor: {metin!r}"
    assert re.search(HEKIM[dil], metin, re.I), f"{dil}: hekime yönlendirme yok: {metin!r}"

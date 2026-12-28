# -*- coding: utf-8 -*-
"""INC-B-36 MET-2 (K-b52, Y691) — yüz ağrısı "orta" bandının yorumu EV SAHİBİNE de gösterilir: cihaz tedavisi önermez, bekletmez.

ÖLÇÜLEN: `ai.fgs.orta.metin` "Otonom PEMF terapisi uygulanabilir; belirti 1-2 günden uzun sürerse veteriner hekime danışın." diyordu.
Ev sahibi profilinde cihaz sürme yoktur ve orta düzey ağrıda 1-2 gün beklemek yanlış öğüttür → hekime BEKLETMEDEN yönlendirilir.
2.4.4 TG2c: iki okuyucunun metni ayrıldı — ev sahibi `ai.hayvanSahibi.oneri.orta`yı (hekimi arayın), hekim `ai.fgs.orta.metin`i (muayene) okur;
ev sahibinin sonuç kartı hekim metnini çizmez. Yasaklar (cihaz, bekletme) ikisinde de aranır.
"""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import kok

KOK = kok()
CIHAZ = {"tr": r"otonom|terapi|tedavi|PEMF|seans", "en": r"autonomous|therap|treatment|PEMF|session"}
#: okuyucu → (anahtar yolu, ne yapacağı)
YONLENDIRME = {
    "ev sahibi": (
        ("hayvanSahibi", "oneri", "orta"),
        {"tr": r"veteriner hekiminizi arayın", "en": r"call your veterinarian"},
    ),
    "hekim": (
        ("fgs", "orta", "metin"),
        {"tr": r"kaynağını muayeneyle araştırın", "en": r"source of the pain in the examination"},
    ),
}
BEKLET = {"tr": r"\d+\s*-\s*\d+\s*gün|uzun sürerse", "en": r"\d+\s*-\s*\d+\s*day|lasts longer|persist"}


@pytest.mark.parametrize("okuyucu", list(YONLENDIRME))
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCB36_orta_band_metni_cihaz_onermez_hekime_BEKLETMEDEN_yollar(dil, okuyucu):
    yol, eylem = YONLENDIRME[okuyucu]
    metin = json.loads((KOK / f"frontend/ui/src/i18n/{dil}/ai.json").read_text(encoding="utf-8"))
    for ad in yol:
        metin = metin[ad]
    assert not re.search(CIHAZ[dil], metin, re.I), f"{dil} {okuyucu}: ağrı bulgusunda cihaz / tedavi önerisi: {metin!r}"
    assert not re.search(BEKLET[dil], metin, re.I), f"{dil}: ağrı bulgusunda beklemeyi öğütlüyor: {metin!r}"
    assert re.search(eylem[dil], metin, re.I), f"{dil} {okuyucu}: ne yapacağı söylenmiyor: {metin!r}"


def test_INCB36_ev_sahibinin_sonuc_karti_KENDI_metnini_cizer():
    ekran = (KOK / "frontend/ui/src/screens/AiHubScreen.tsx").read_text(encoding="utf-8")
    kart = ekran.split("\nfunction EvAgriSonucu(", 1)[1].split("\nfunction ", 1)[0]
    assert 'orta: t("ai.hayvanSahibi.oneri.orta")' in kart
    assert "ai.fgs.orta" not in kart, "ev sahibi kartı hekime yazılmış metni çiziyor"

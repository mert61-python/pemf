# -*- coding: utf-8 -*-
"""K-b37 (R4a8-MET-5 TR kolu, istem 136B G5b-4a) — kurulum sihirbazının 4. adımı ("Örnek altlığı") açıklaması, adımın GÖVDESİ olan
"Örnek tabanı" bölümünün cümlesini TEKRARLAMAZ ve onunla çatışmaz.

ÖLÇÜLEN (0693d1b5): `ai.kalibrasyon.kurulum.altlik.aciklama` ("Petri / fantom bir altlığın üstündeyse lensten örnek tabanına uzaklığı
girin; altlık kullanmıyorsanız İleri'ye basın …") hemen altındaki `ai.kalibrasyon.taban.aciklama` ("Petri / fantom bir altlığın üstündeyse
lensten örnek tabanına uzaklığı ölçüp girin … altlık yoksa bu değer") ile aynı cümleyi iki kez söylüyordu (EN de aynı). Adım açıklaması
YALNIZ gövdenin söylemediğini söyler: altlık yoksa değeri değiştirmeden İleri; değer sonra Örnek ayarları'ndan da değişir.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
GOVDE_BASI = {"tr": "Petri / fantom bir altlığın üstündeyse", "en": "If the dish / phantom stands on a riser"}
ADIM_BASI = {"tr": "Petri / fantom bir altlığın üstündeyse", "en": "If the petri dish / phantom sits on a riser"}


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_Kb37_altlik_adimi_govde_cumlesini_tekrarlamaz(dil):
    k = json.loads((KOK / "frontend" / "ui" / "src" / "i18n" / dil / "ai.json").read_text(encoding="utf-8"))[
        "kalibrasyon"
    ]
    adim, govde = k["kurulum"]["altlik"]["aciklama"], k["taban"]["aciklama"]
    assert govde.startswith(GOVDE_BASI[dil]), "kapı körleşmesin: gövde cümlesi değişti — kapıyı güncelleyin"
    assert ADIM_BASI[dil] not in adim and GOVDE_BASI[dil] not in adim, (
        f"{dil}: adım açıklaması gövdeyi tekrarlıyor: {adim!r}"
    )
    assert ("İleri" if dil == "tr" else "Next") in adim, (
        f"{dil}: altlık yoksa ne yapılacağı (İleri) söylenmeli: {adim!r}"
    )

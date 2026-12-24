# -*- coding: utf-8 -*-
"""INC-B-27 (Y665) + INC-B-36 X2 (Y691) — Alan haritası ve ODAK iletileri düğmenin GERÇEK yerini söyler.

ÖLÇÜLEN: UX-094 dışa / içe aktarmayı ve kalibrasyonu "Servis ›" penceresine taşıdı; Alan haritası kartının dört iletisi hâlâ kartın
üstünde arattırıyordu. ⚡ Sürüş Kipi yalnız Manuel sekmesinde çizilir; ODAK "sürülmedi" iletileri sekmeyi söylemiyordu (AI Pro
sekmesindeki kullanıcı düğmeyi göremez). Adlar arayüz kataloğundan okunur → düğme / sekme yeniden adlandırılırsa kapı kırmızı olur.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]


def _ui(dil: str, ad: str) -> dict:
    return json.loads((KOK / f"apps/ui/src/i18n/{dil}/{ad}.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCB27_alan_haritasi_iletileri_SERVIS_basamagini_soyler(dil):
    kal = _ui(dil, "ai")["kalibrasyon"]
    yol = f"{kal['baslik']} › {kal['servis']['ac'].rstrip(' ›')}"
    harita = _ui(dil, "kontrol")["alanHaritasi"]
    iletiler = {
        "kalibrasyonBozuk": (
            harita["durum"]["kalibrasyonBozuk"],
            [kal["paket"]["disaAktar"], kal["paket"]["iceAktar"]],
        ),
        "kalibrasyonYok": (harita["durum"]["kalibrasyonYok"], [kal["paket"]["disaAktar"], kal["paket"]["iceAktar"]]),
        "tekYonluEgriYok": (harita["durum"]["tekYonluEgriYok"], [kal["paket"]["iceAktar"]]),
        "yerlesemedi": (harita["sensor"]["yerlesemedi"], [kal["kalibreEt"], kal["paket"]["iceAktar"]]),
    }
    for ad, (metin, dugmeler) in iletiler.items():
        assert yol in metin, f"{dil} {ad}: '{yol}' yolu yok: {metin!r}"
        for d in dugmeler:
            assert d in metin, f"{dil} {ad}: düğme adı '{d}' yok: {metin!r}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCB36_ODAK_iletileri_MANUEL_sekmesini_soyler(dil):
    engel = json.loads((KOK / f"apps/backend/i18n/{dil}.json").read_text(encoding="utf-8"))["ai"]["pro"]["odak"][
        "engel"
    ]
    sekme = _ui(dil, "kontrol")["sekme"]["manuel"]
    kip = [a for a, m in engel.items() if "⚡" in m]
    assert len(kip) >= 5, kip
    for a in kip:
        assert sekme in engel[a], f"{dil} {a}: ⚡ Sürüş Kipi'nin sekmesi ({sekme!r}) söylenmiyor: {engel[a]!r}"


def test_INCB36_surus_kipi_secicisi_YALNIZ_manuel_sekmesinde_cizilir():
    ekran = (KOK / "apps/ui/src/screens/ControlScreen.tsx").read_text(encoding="utf-8")
    assert ekran.count("<SurusKipiSecici") == 1
    once = ekran[: ekran.index("<SurusKipiSecici")]
    assert once.rindex('activeTab === "manual"') > once.rindex('activeTab === "automatic"'), (
        "⚡ Sürüş Kipi Manuel sekmesinden taşındı — ODAK iletilerindeki sekme adı da değişmeli"
    )

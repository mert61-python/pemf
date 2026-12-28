# -*- coding: utf-8 -*-
"""INC-D-39 (R4a5-MET-3, Y644) — sunucunun kullanıcıya EYLEM olarak söylediği yol, menüdeki GERÇEK adı söyler (TR + EN).

ÖLÇÜLEN (8e1fdda6): B4-KABUK (f69eb516) Seans Geçmişi ile AI Geçmişi'ni tek "Geçmiş" sayfasında sekmeli topladı; arayüzde artık
"Seans Geçmişi" adlı menü YOK (yol: Geçmiş › Seanslar). Ama sunucunun üç metni hekime hâlâ olmayan menüyü gösteriyordu:
* `bildirim.notAdEslesmesiBelirsiz` + `seans.uyari.notAdEslesmesiBelirsiz` (session_router — eski istemcinin gözlem notu ad
  eşleşmesi belirsizse): "Seans Geçmişi'nden kontrol edin" → hekim klinik kaydı doğrulamak için menüde olmayan bir öğe arıyordu.
* `yedek.hata.geriYuklemeSuruyor` (api_server — geri yükleme sürerken 409): "Seans Geçmişi'ni yenileyin".
Y644 (koordinatör): metin menüdeki gerçek adı söyler. Yol ARAYÜZ kataloğundan okunur (`menu.gecmis` › `gecmis.seanslar`) — arayüz
yeniden adlandırılırsa bu kapı kırmızı olur, sunucu metni bayatlamaz.
"""

from __future__ import annotations

import json

import pytest

from pemf_testkit import kok

KOK = kok()
ANAHTARLAR = (
    "bildirim.notAdEslesmesiBelirsiz",
    "seans.uyari.notAdEslesmesiBelirsiz",
    "yedek.hata.geriYuklemeSuruyor",
)
# Arayüzde artık OLMAYAN menü adları (B4-KABUK öncesi). Arayüz kataloğundan okunmaz: ölü anahtarlar kaldırılınca (INC-A-29) kapı
# KeyError'la düşmesin, bu ad yine de sunucu metnine geri girmesin.
OLU_MENU = {"tr": ("Seans Geçmişi", "AI Geçmişi"), "en": ("Session History", "AI History")}


def _deger(katalog: dict, anahtar: str) -> str:
    x = katalog
    for parca in anahtar.split("."):
        x = x[parca]
    assert isinstance(x, str), anahtar
    return x


def _sunucu(dil: str) -> dict:
    return json.loads(
        (KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n" / f"{dil}.json").read_text(encoding="utf-8")
    )


def _gercek_yol(dil: str) -> str:
    kabuk = json.loads((KOK / "frontend" / "ui" / "src" / "i18n" / dil / "shell.json").read_text(encoding="utf-8"))
    return f"{_deger(kabuk, 'menu.gecmis')} › {_deger(kabuk, 'gecmis.seanslar')}"


def test_INCD39_arayuz_yolu_beklenen_bicimde():
    """Kapının kendisi körleşmesin: arayüzdeki gerçek yol bugün "Geçmiş › Seanslar" / "History › Sessions"."""
    assert _gercek_yol("tr") == "Geçmiş › Seanslar"
    assert _gercek_yol("en") == "History › Sessions"


@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("anahtar", ANAHTARLAR)
def test_INCD39_sunucu_metni_GERCEK_menu_yolunu_soyler(anahtar, dil):
    metin = _deger(_sunucu(dil), anahtar)
    yol = _gercek_yol(dil)
    assert yol in metin, f"{dil} {anahtar}: kullanıcıya menüdeki gerçek yol ({yol!r}) söylenmiyor: {metin!r}"
    eski = [ad for ad in OLU_MENU[dil] if ad in metin]
    assert not eski, f"{dil} {anahtar}: arayüzde OLMAYAN menü adı {eski} söyleniyor: {metin!r}"

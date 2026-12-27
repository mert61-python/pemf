# -*- coding: utf-8 -*-
"""INC-B-24 (b) (erken inceleme B:G5b-3b DG-2 · PUI-4 · B-G5b-3b-3, Y660, istem 136B G5b-3c) — ARAYÜZÜN kendi yönergeleri de kartta
GERÇEKTEN olan düğmeyi söyler (INC-B-20 kapısı yalnız SUNUCU kataloğunu tarıyordu).

ÖLÇÜLEN (yayin a1a74916): kabin kurulmamışken (`var: false`) panelin `ai.pro.kalibrasyonYok` iletisi "Kabin kalibrasyonu kartında
«İşaretleri denetle»ye basın" diyordu; kart bu durumda TEK düğme "Kabini hazırla" gösteriyor (f1cfddec — "İşaretleri denetle" sihirbazın 2.
adımında / Serviste). Sunucu `ai.pemf.kapi.kalibrasyonYok` (e73d6a7b) zaten "Kabini hazırla" diyor.
KAPI: arayüz `ai.pro.kalibrasyonYok` (TR + EN) kartın kurulum düğmesinin adını «…» içinde söyler ve "İşaretleri denetle" adını ANMAZ; sunucunun
aynı durumdaki iletisiyle aynı düğme. Kartın durum satırı kolu jest'te (`KabinKalibrasyonuKarti.INCB24b.kurulumYokYonerge.test.tsx`).
"""

from __future__ import annotations

import json

from pemf_testkit import kok

_KOK = kok()


def _arayuz(dil: str) -> dict:
    return json.loads((_KOK / "frontend" / "ui" / "src" / "i18n" / dil / "ai.json").read_text(encoding="utf-8"))


def _sunucu_kapi(dil: str) -> dict:
    return json.loads(
        (_KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n" / f"{dil}.json").read_text(encoding="utf-8")
    )["ai"]["pemf"]["kapi"]


def test_panel_kalibrasyon_yok_iletisi_kartin_TEK_kurulum_dugmesini_soyler():
    for dil in ("tr", "en"):
        a = _arayuz(dil)
        kurulum = a["kalibrasyon"]["kurulum"]["ac"]
        denetle = a["kalibrasyon"]["isaret"]["denetle"]
        ileti = a["pro"]["kalibrasyonYok"]
        assert f"«{kurulum}»" in ileti, (dil, ileti)
        assert denetle not in ileti, (dil, ileti)


def test_panel_ve_sunucu_ayni_durumda_ayni_dugmeyi_soyler():
    for dil in ("tr", "en"):
        kurulum = _arayuz(dil)["kalibrasyon"]["kurulum"]["ac"]
        assert kurulum in _arayuz(dil)["pro"]["kalibrasyonYok"]
        assert kurulum in _sunucu_kapi(dil)["kalibrasyonYok"]

# -*- coding: utf-8 -*-
"""INC-B-20 (R4 artımlı R4a-6 MET-2 / MET-6, Y652, istem 136B G5b-3b) — sunucunun kapı / kalibrasyon yönergeleri arayüzde GERÇEKTEN olan düğmeyi
ve alanı söyler.

ÖLÇÜLEN: (MET-2) `ai.pemf.kapi.kameraOynamis` "'İşaretleri denetle'ye basın" diyordu — panelin düğmesi UX-080'den beri "İşaretleri denetle ve
sürdür"; (G5b-3b) kurulmamış / bozuk kabinde kart artık TEK düğme "Kabini hazırla" gösteriyor (İşaretleri denetle sihirbazın 2. adımında /
Serviste), `kalibrasyonYok` / `kalibrasyonBozuk` hâlâ "Kabin kalibrasyonu bölümünde 'İşaretleri denetle'ye basın" diyordu; (MET-6)
`fantomAyariYok` "kalınlığı / tümör derinliği girilmedi" diyordu, arayüz yalnız kalınlığı istiyor (INC-B-12: boş derinlik = 0, yüzey).
KAPI: sunucu iletisindeki düğme adı arayüz kataloğundaki düğme metniyle aynı (TR + EN); fantom iletisi derinlik istemez.
"""

from __future__ import annotations

import json

from pemf_testkit import kok

_KOK = kok()


def _yukle(*yol: str) -> dict:
    return json.loads((_KOK.joinpath(*yol)).read_text(encoding="utf-8"))


def _arayuz(dil: str) -> dict:
    return _yukle("frontend", "ui", "src", "i18n", dil, "ai.json")


def _kapi(dil: str) -> dict:
    return _yukle("backend", "server", "src", "pemf_backend", "i18n", f"{dil}.json")["ai"]["pemf"]["kapi"]


def test_kamera_oynamis_iletisi_panelin_dugmesini_soyler():
    for dil in ("tr", "en"):
        dugme = _arayuz(dil)["pro"]["isaretDenetle"]["surdur"]
        assert f"'{dugme}'" in _kapi(dil)["kameraOynamis"], (dil, dugme)


def test_kurulmamis_ya_da_bozuk_kabin_iletisi_kartin_TEK_dugmesini_soyler():
    for dil in ("tr", "en"):
        dugme = _arayuz(dil)["kalibrasyon"]["kurulum"]["ac"]
        for anahtar in ("kalibrasyonYok", "kalibrasyonBozuk"):
            assert f"'{dugme}'" in _kapi(dil)[anahtar], (dil, anahtar, dugme)


def test_fantom_ayari_iletisi_yalniz_kalinligi_ister():
    assert "derinliğ" not in _kapi("tr")["fantomAyariYok"]
    assert "depth" not in _kapi("en")["fantomAyariYok"]
    assert "kalınlığı" in _kapi("tr")["fantomAyariYok"] and "thickness" in _kapi("en")["fantomAyariYok"]

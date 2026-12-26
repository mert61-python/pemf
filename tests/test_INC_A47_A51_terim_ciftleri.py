# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-A-47 (Y687, erken B-G5b-3c M2) + INC-A-51 (2) (Y693, erken E-G5b-5c XS-2) — K-4 terim sözlüğüne girmeyen EN çiftleri.

(1) Kabin kalibrasyonu metinleri "altlık → riser", "örnek tabanı → sample base" diyor; sözlükte yoktu → başka bir metin "stand / base plate"
    derse K-4 yakalamazdı. (2) Ev sahibi "hayvanlarınızın bilgileri" iki şeritte iki EN karşılık taşıyordu ("your animals' information" E ·
    "Your animals' details." A) → TEK karşılık "your animals' information" (E'nin veri erişim cümlesiyle aynı), A'nın sayfa alt başlığı ona uydu.
KAPI: üç çift `tools/i18n/terimler.json`'da · arayüz kataloğu K-4'e uyar (TR'de terim geçen her anahtarın EN'inde karşılık) · K-4 bu çiftlerde sapmayı
YAKALAR (karşıt örnek) · `tools/i18n/KURALLAR.md` §6 özet satırı aynı çiftleri söyler.
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("_k4_kapisi", KOK / "tests" / "test_i18n_terim_K4.py")
_k4 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_k4)
ihlaller = _k4.ihlaller  # K-4 kapısının KENDİ işlevi (kural kopyalanmaz)
SOZLUK = json.loads((KOK / "tools" / "i18n" / "terimler.json").read_text(encoding="utf-8"))
CIFTLER = {
    "altl[ıi]": "riser",
    "örnek taban": "sample base",
    "hayvanlar[ıi]n[ıi]z[ıi]n bilgi": "your animals' information",
}


def _katalog(dil: str) -> dict:
    return _k4.ortak.duzlestir(_k4.ortak.katalog_yukle("arayuz", dil))


def test_ciftler_sozlukte():
    tablo = {t["tr"]: t["en"] for t in SOZLUK["terimler"]}
    for tr, en in CIFTLER.items():
        assert tablo.get(tr) == en, (tr, tablo.get(tr))


def test_KRITIK_arayuz_katalogu_ciftlere_uyar():
    yalniz = {
        "terimler": [t for t in SOZLUK["terimler"] if t["tr"] in CIFTLER],
        "yasakEn": [],
        "istisnalar": SOZLUK["istisnalar"],
    }
    assert ihlaller(_katalog("tr"), _katalog("en"), "arayuz", yalniz) == []


def test_KARSIT_K4_ciftlerde_sapmayi_YAKALAR():
    yalniz = {"terimler": [t for t in SOZLUK["terimler"] if t["tr"] in CIFTLER], "yasakEn": [], "istisnalar": []}
    tr = {"a.x": "Örnek altlığı", "a.y": "Örnek tabanı (cm)", "a.z": "Hayvanlarınızın bilgileri."}
    en = {"a.x": "Sample stand", "a.y": "Base plate (cm)", "a.z": "Your animals' details."}
    assert len(ihlaller(tr, en, "arayuz", yalniz)) == 3


def test_kurallar_belgesi_ozeti_ayni_ciftleri_soyler():
    metin = (KOK / "tools" / "i18n" / "KURALLAR.md").read_text(encoding="utf-8")
    bolum = metin.split("## 6. Terim sözlüğü", 1)[1].split("\n## ", 1)[0]
    for parca in (
        "Altlık → Riser",
        "Örnek tabanı → Sample base",
        "Hayvanlarınızın bilgileri → Your animals' information",
    ):
        assert parca in bolum, parca

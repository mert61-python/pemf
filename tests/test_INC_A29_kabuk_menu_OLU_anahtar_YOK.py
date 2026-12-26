# -*- coding: utf-8 -*-
"""INC-A-29 (erken inceleme A:G5b-1a M1 / X1, Y638): menü yeniden adlandırıldı (UX-072: Kontrol → Seans / Deney (AI Pro); B4: Seans Geçmişi
+ AI Geçmişi → tek Geçmiş) ama `kabuk.json`'da ÖLÜ `menu.kontrol / seansGecmisi / aiGecmisi / kisaGecmis / kisaSeanslar` +
`sayfa.seansGecmisiAlt` kaldı. C şeridinin "başlatıcı kılavuzu UYGULAMANIN menü adlarını anar" kapısı adları `menu.*` değerlerinde aradığı için
ölü değerler kılavuzdaki eski adları (Kontrol / Seans Geçmişi / AI Geçmişi) "geçerli" sayıp kapıyı KÖR ediyordu.

KAPI: `kabuk.menu.*` ve `kabuk.sayfa.*` altındaki HER anahtar arayüz kodunda (test dışı) `kabuk.<bölüm>.<anahtar>` olarak okunur; dinamik
(`${…}`) okuma yok (kapı kör kalmasın). Kullanılmayan anahtar SİLİNİR — "ileride lazım olur" diye bekletilmez.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
UI = KOK / "frontend" / "ui" / "src"
BOLUMLER = ("menu", "sayfa")
SILINEN = (
    "menu.kontrol",
    "menu.seansGecmisi",
    "menu.aiGecmisi",
    "menu.kisaGecmis",
    "menu.kisaSeanslar",
    "sayfa.seansGecmisiAlt",
)


def _kod() -> str:
    parcalar = []
    for f in sorted(list(UI.rglob("*.ts")) + list(UI.rglob("*.tsx"))):
        if "__tests__" in f.parts:
            continue
        parcalar.append(f.read_text(encoding="utf-8"))
    return "\n".join(parcalar)


def _katalog(dil: str) -> dict:
    return json.loads((UI / "i18n" / dil / "kabuk.json").read_text(encoding="utf-8"))


def olu_anahtarlar(katalog: dict, kod: str) -> list[str]:
    okunan = set(re.findall(r"kabuk\.((?:menu|sayfa)\.[A-Za-z0-9_]+)", kod))
    return sorted(f"{b}.{k}" for b in BOLUMLER for k in katalog.get(b, {}) if f"{b}.{k}" not in okunan)


def test_KRITIK_kabuk_menu_ve_sayfa_anahtarlarinin_HEPSI_kodda_okunur():
    kod = _kod()
    for dil in ("tr", "en"):
        olu = olu_anahtarlar(_katalog(dil), kod)
        assert not olu, f"{dil}/kabuk.json ÖLÜ anahtar (menüde / başlıkta yok, kılavuz kapısını körleştirir): {olu}"


def test_KRITIK_yeniden_adlandirmanin_eski_adlari_katalogda_YOK():
    for dil in ("tr", "en"):
        k = _katalog(dil)
        kalan = [a for a in SILINEN if a.split(".")[1] in k.get(a.split(".")[0], {})]
        assert not kalan, f"{dil}: eski menü adları geri geldi: {kalan}"


def test_KRITIK_dinamik_kabuk_okumasi_YOK_kapi_kor_kalmaz():
    assert not re.search(r"kabuk\.(?:menu|sayfa)\.\$\{", _kod()), (
        "dinamik `kabuk.menu.${…}` okuması kapıyı kör eder — açık anahtar yazın"
    )


def test_KARSIT_olu_anahtar_denetimi_eklenen_kullanilmayan_anahtari_YAKALAR():
    k = _katalog("tr")
    sahte = {**k, "menu": {**k["menu"], "kontrol": "Kontrol"}, "sayfa": {**k["sayfa"], "bosBaslik": "x"}}
    assert olu_anahtarlar(sahte, _kod()) == ["menu.kontrol", "sayfa.bosBaslik"]
    assert olu_anahtarlar(k, "kabuk.menu.seans") != []  # kodu boş say → hepsi ölü (denetim gerçekten koda bakıyor)

# -*- coding: utf-8 -*-
"""INC-A-40 BS-2 / TD-2 (R4a-9, Y668): B2 Ana Ekran'dan sonra `ana.json`'da ÖLÜ `sistemHazir` ("Sistem Hazır") kaldı — eski "Sistem Hazır"
rozeti UX-101 ile "Cihaza bağlı değil"e döndü, değer hiçbir yerde okunmuyor. Ölü değer çeviri / terim kapılarını boşuna besler ve "Sistem
Hazır" metnini kodda yaşıyor gösterir (INC-A-29 ile aynı sınıf: kılavuz / tarama kapıları adları katalogdan arar).

KAPI: arayüz `ana.json` (TR + EN) her yaprak anahtarı arayüz kodunda (test dışı) `ana.<yol>` olarak okunur (çoğul ekleri `_one` / `_other`
tabana indirgenir); dinamik `ana.${…}` okuma yok (kapı kör kalmasın). Kullanılmayan anahtar SİLİNİR.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
UI = KOK / "frontend" / "ui" / "src"
SILINEN = ("sistemHazir",)
COGUL = re.compile(r"_(zero|one|two|few|many|other)$")
OKUMA = re.compile(r"(?<![\w.$])ana\.([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)")


def _kod() -> str:
    parcalar = []
    for f in sorted(list(UI.rglob("*.ts")) + list(UI.rglob("*.tsx"))):
        if "__tests__" in f.parts:
            continue
        parcalar.append(f.read_text(encoding="utf-8"))
    return "\n".join(parcalar)


def _katalog(dil: str) -> dict:
    return json.loads((UI / "i18n" / dil / "ana.json").read_text(encoding="utf-8"))


def _yapraklar(d: dict, on: str = "") -> list[str]:
    out: list[str] = []
    for k, v in d.items():
        if isinstance(v, dict):
            out += _yapraklar(v, f"{on}{k}.")
        else:
            out.append(COGUL.sub("", f"{on}{k}"))
    return sorted(set(out))


def olu_anahtarlar(katalog: dict, kod: str) -> list[str]:
    okunan = set(OKUMA.findall(kod))
    return [y for y in _yapraklar(katalog) if y not in okunan]


def test_KRITIK_ana_anahtarlarinin_HEPSI_kodda_okunur():
    kod = _kod()
    for dil in ("tr", "en"):
        olu = olu_anahtarlar(_katalog(dil), kod)
        assert not olu, f"{dil}/ana.json ÖLÜ anahtar (Ana Ekran'da okunmuyor — silin): {olu}"


def test_KRITIK_silinen_anahtarlar_geri_gelmez():
    for dil in ("tr", "en"):
        kalan = [a for a in SILINEN if a in _yapraklar(_katalog(dil))]
        assert not kalan, f"{dil}: silinen ölü anahtar geri geldi: {kalan}"


def test_KRITIK_dinamik_ana_okumasi_YOK_kapi_kor_kalmaz():
    assert not re.search(r"(?<![\w.$])ana\.\$\{", _kod()), (
        "dinamik `ana.${…}` okuması kapıyı kör eder — açık anahtar yazın"
    )


def test_KARSIT_olu_anahtar_denetimi_eklenen_kullanilmayan_anahtari_YAKALAR():
    k = _katalog("tr")
    sahte = {
        **k,
        "sistemHazir": "Sistem Hazır",
        "sonDeneyler": {**k["sonDeneyler"], "bosAlan_one": "x", "bosAlan_other": "y"},
    }
    assert olu_anahtarlar(sahte, _kod()) == ["sistemHazir", "sonDeneyler.bosAlan"]
    assert olu_anahtarlar(k, 't("ana.donanim")') != []  # kodu boş say → hepsi ölü (denetim gerçekten koda bakıyor)
    assert (
        OKUMA.findall('t("kabuk.sayfa.ana.x") · `ana.${a}`') == []
    )  # başka ad alanının "ana." parçası / dinamik okuma sayılmaz

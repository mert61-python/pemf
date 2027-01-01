# Author: mertaygn, cglrgrkn
"""Geçici depo kökü: testlerin gerçek kökten KOPUK koşulması gereken kapılar için (eksik eser, tek dosya, sentetik süit).

`kok()` işaret dosyalarını arar → geçici kökte de bulunsun diye işaretler + istenen yardımcılar kopyalanır; kopyadan içe aktarılan
`pemf_testkit` geçici kökü verir, gerçek depoya bakmaz.
"""

from __future__ import annotations

import shutil
from pathlib import Path

from pemf_testkit import ISARETLER, TESTKIT_YOLU

PYTEST_INI = "[pytest]\npythonpath = tools/testkit/src\naddopts = --import-mode=importlib\n"


def suit_kur(depo: Path, *yollar: str) -> Path:
    """`depo`nun pyproject'ine `testpaths` yazar (test köklerini oradan okuyan araçların sahte ağacı) ve dizinleri kurar. → `depo`"""
    for y in yollar:
        (depo / y).mkdir(parents=True, exist_ok=True)
    liste = ", ".join(f'"{y}"' for y in yollar)
    (depo / "pyproject.toml").write_text(f"[tool.pytest.ini_options]\ntestpaths = [{liste}]\n", encoding="utf-8")
    return depo


def kur(hedef: Path, *yardimcilar: str) -> Path:
    """`hedef`i depo kökü gibi kurar: işaretler, `pytest.ini`, `tests/`, `pemf_testkit/{__init__,<yardımcılar>}.py`. → `hedef`"""
    (hedef / "tests").mkdir(parents=True, exist_ok=True)
    paket = hedef / Path(ISARETLER[-1]).parent
    paket.mkdir(parents=True)
    for ad in ("__init__", *yardimcilar):
        shutil.copy2(TESTKIT_YOLU / "pemf_testkit" / f"{ad}.py", paket / f"{ad}.py")
    for isaret in ISARETLER[:-1]:
        (hedef / isaret).parent.mkdir(parents=True, exist_ok=True)
        (hedef / isaret).write_text("{}" if isaret.endswith(".json") else "", encoding="utf-8")
    (hedef / "pytest.ini").write_text(PYTEST_INI, encoding="utf-8")
    return hedef

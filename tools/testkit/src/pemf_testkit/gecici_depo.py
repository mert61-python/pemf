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


def kur(hedef: Path, *yardimcilar: str) -> Path:
    """`hedef`i depo kökü gibi kurar: işaretler, `pytest.ini`, `tests/`, `pemf_testkit/{__init__,<yardımcılar>}.py`. → `hedef`"""
    (hedef / "tests").mkdir(parents=True, exist_ok=True)
    paket = hedef / Path(ISARETLER[-1]).parent
    paket.mkdir(parents=True)
    for ad in ("__init__", *yardimcilar):
        shutil.copy2(TESTKIT_YOLU / "pemf_testkit" / f"{ad}.py", paket / f"{ad}.py")
    for isaret in ISARETLER[:-1]:
        (hedef / isaret).write_text("{}" if isaret.endswith(".json") else "", encoding="utf-8")
    (hedef / "pytest.ini").write_text(PYTEST_INI, encoding="utf-8")
    return hedef

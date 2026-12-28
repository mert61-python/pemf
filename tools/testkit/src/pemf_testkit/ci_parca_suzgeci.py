# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""CH3 (istem 99 · Y438) — CI PARÇASI test KÖKLERİ argümanıyla (C10: pyproject `testpaths`; eskiden tek `tests`) + dosya listesi süzgeciyle toplanır (açılış ~3,5 dk → saniyeler).

ÖLÇÜLEN (CH3, 2026-12-06): parça işi `pytest @ci_parca.txt` (~245 test dosyası ARGÜMANI, 2 işçi) ilk teste dek 216 sn bekliyordu
(koşu 47578054099 parça 4: 22:44:57 → 22:48:33; yerel CI eşi 250 sn kapsamsız / 357 sn kapsamlı); modül içe aktarmalarının toplamı
yalnız ~21 sn. cProfile (işçi gw0, 322 sn): `Dir.collect` 365 539 kez, `pytest_collect_file` 377 bin, `nt.stat` 1,34 milyon (120 sn).
Neden pytest 9.1.1 `Session.collect` (`_pytest/main.py`): son parçası DOSYA olan argümanda üst dizin düğümü önbelleksiz toplanır
(`handle_dupes = False` — "komut satırında iki kez verilen dosya tekilleşmesin") → her argüman için `tests/` altındaki ~1 500 girdi
yeniden düğüm + kanca + `stat` → 245 × 1 500. Aynı süiti TEK argümanla (`pytest tests`, toplama işi) toplamak 62 sn.

ÇÖZÜM: `tools/ci/ci_parca.py bol` parça yalnız DOSYA hedeflerinden oluşuyorsa `ci_parca.txt`'ye `tests` + `--ci-parca-dosyalari=<liste>`
yazar (`tests` = test kökleri); bu süzgeç listede OLMAYAN test dosyalarını `pytest_ignore_collect` ile toplamaz (içe aktarılmaz — eskiden de argüman
değillerdi). Toplanan düğüm kümesi ve SIRASI aynı (pytest dizin girdilerini adla sıralar; liste de sıralı). Düğüm kimliği (`dosya::test`)
içeren hedefli parça eski biçimde (argüman) kalır. Listede olmayan / bulunamayan / dosya olmayan satır = kullanım HATASI (eski hâlde
pytest "file or directory not found" ile dururdu — sessiz eksik parça yok). KAYBOLAN test denetimi (birleştirme işi, toplama listesi) aynen.
Kapı: tools/ci/tests/test_ci_parca_SUZGECI_CH3.py
"""

from __future__ import annotations

import fnmatch
import os
from pathlib import Path

import pytest

SECENEK = "--ci-parca-dosyalari"
_ANAHTAR = pytest.StashKey[frozenset]()


def ekle(parser) -> None:
    parser.addoption(
        SECENEK,
        dest="ci_parca_dosyalari",
        default=None,
        metavar="LISTE",
        help="CH3: yalnız bu listedeki test dosyaları toplanır (satır başına depo köküne göre yol; test kökleri argümanıyla — CI parçası)",
    )


def _anahtar(yol: Path) -> str:
    return os.path.normcase(os.path.abspath(yol))


def test_dosyasi_mi(ad: str) -> bool:
    """pytest'in varsayılan `python_files` deseni (`test_*.py`, `*_test.py`)."""
    return fnmatch.fnmatch(ad, "test_*.py") or fnmatch.fnmatch(ad, "*_test.py")


def oku(liste: Path, kok: Path) -> frozenset:
    """Liste → mutlak, büyük / küçük harf normalleştirilmiş yol kümesi. Geçersiz satır = `pytest.UsageError`."""
    try:
        satirlar = liste.read_text(encoding="utf-8").splitlines()
    except OSError as e:
        raise pytest.UsageError(f"{SECENEK}: liste okunamadı ({liste}): {e}") from e
    kume, kusur = set(), []
    for s in (x.strip() for x in satirlar):
        if not s or s.startswith("#"):
            continue
        yol = kok / s.replace("\\", "/")
        if "::" in s or not test_dosyasi_mi(yol.name) or not yol.is_file():
            kusur.append(s)
        else:
            kume.add(_anahtar(yol))
    if kusur:
        raise pytest.UsageError(f"{SECENEK}: dosya olmayan / bulunamayan / test dosyası olmayan satır: {kusur[:10]}")
    if not kume:
        raise pytest.UsageError(f"{SECENEK}: liste BOŞ ({liste}) — boş parça pytest'i hiç koşmamalı")
    return frozenset(kume)


def kur(config) -> None:
    deger = config.getoption("ci_parca_dosyalari", default=None)
    if deger:
        config.stash[_ANAHTAR] = oku(Path(deger), config.rootpath)


def yoksay(yol: Path, config) -> bool | None:
    """`pytest_ignore_collect`: süzgeç açıkken listede olmayan TEST dosyası → True; diğer her şey pytest'in kararı (None)."""
    kume = config.stash.get(_ANAHTAR, None)
    if kume is None or not test_dosyasi_mi(yol.name) or not yol.is_file():
        return None
    return True if _anahtar(yol) not in kume else None

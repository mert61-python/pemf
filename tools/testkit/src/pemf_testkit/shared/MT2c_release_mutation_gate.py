# -*- coding: utf-8 -*-
"""`test_MT2c_release_mutation_gate` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import datetime as dt
import importlib.util
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
_spec = importlib.util.spec_from_file_location("mutasyon_kapisi_mt2c", KOK / "tools" / "ci" / "mutation_gate.py")
mk = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mk)
SIMDI = dt.datetime(2026, 12, 2, 12, 0, 0)


def _git(depo: Path, *a: str) -> str:
    return subprocess.run(
        ["git", "-c", "user.name=mt", "-c", "user.email=mt@ornek", "-c", "commit.gpgsign=false", "-C", str(depo), *a],
        capture_output=True, text=True, check=True, encoding="utf-8", errors="replace").stdout.strip()  # fmt: skip


@pytest.fixture
def depo(tmp_path: Path) -> tuple[Path, str, str]:
    """İki commit: u1 (a.py + b.py) → u2 (yalnız b.py değişti)."""
    d = tmp_path / "depo"
    d.mkdir()
    _git(d, "init", "-q")
    (d / "a.py").write_text("a = 1\n", encoding="utf-8")
    (d / "b.py").write_text("b = 1\n", encoding="utf-8")
    _git(d, "add", "a.py", "b.py")
    _git(d, "commit", "-q", "-m", "u1")
    u1 = _git(d, "rev-parse", "HEAD")
    (d / "b.py").write_text("b = 2\n", encoding="utf-8")
    _git(d, "commit", "-q", "-am", "u2")
    return d, u1, _git(d, "rev-parse", "HEAD")


def _taban(**moduller: tuple[float, list[str]]) -> dict:
    return {
        "tam_kosu_azami_gun": 31,
        "moduller": {ad: {"skor": s, "dosyalar": dsy} for ad, (s, dsy) in moduller.items()},
    }


def _degerlendir(taban: dict, kok: Path, depo: Path, hedef: str, simdi: dt.datetime = SIMDI) -> list[str]:
    en_yeni, kosular = mk.sonuclari_topla(kok)
    return mk.degerlendir(taban, en_yeni, kosular, depo, hedef, simdi)

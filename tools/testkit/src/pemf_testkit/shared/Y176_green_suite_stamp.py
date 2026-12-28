# -*- coding: utf-8 -*-
"""`test_Y176_green_suite_stamp` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
MANIFEST_BETIK = KOK / "tools" / "release" / "make_manifest.py"
SIR_TARAYICI = KOK / "tools" / "build" / "package_secrets.py"  # 18K K4: make_manifest'in içe aktardığı tek kaynak
SUIT_BETIK = KOK / "tools" / "release" / "prerelease_suite.ps1"
PWSH = shutil.which("pwsh")
GIT = shutil.which("git")


def _ortam() -> dict:
    """GIT_* SÜZÜLÜR: pre-commit kancası altında `GIT_DIR` / `GIT_INDEX_FILE` miras kalırsa geçici depo yerine GERÇEK depoya gidilirdi."""
    return {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}


def _git(depo: Path, *a: str) -> str:
    r = subprocess.run(
        [
            GIT,
            "-C",
            str(depo),
            "-c",
            "user.name=y176",
            "-c",
            "user.email=y176@ornek.invalid",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "core.hooksPath=",
            *a,
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=60,
        env=_ortam(),
    )
    assert r.returncode == 0, f"git {a}: {r.stderr[-400:]}"
    return r.stdout.strip()


@pytest.fixture
def depo(tmp_path: Path) -> Path:
    d = tmp_path / "depo"
    (d / "tools" / "release").mkdir(parents=True)
    (d / "tools" / "build").mkdir(parents=True)
    (d / "assets" / "release").mkdir(parents=True)
    shutil.copy2(MANIFEST_BETIK, d / "tools" / "release" / "make_manifest.py")
    shutil.copy2(SIR_TARAYICI, d / "tools" / "build" / "package_secrets.py")
    shutil.copy2(SUIT_BETIK, d / "tools" / "release" / "prerelease_suite.ps1")
    _git(d, "init", "-q")
    _git(d, "add", "-A")
    _git(d, "commit", "-q", "-m", "y176")
    return d


def _head(d: Path) -> str:
    return _git(d, "rev-parse", "HEAD")


def _damga_yolu(d: Path) -> Path:
    return Path(_git(d, "rev-parse", "--absolute-git-dir")) / "pemf-y30-damga.json"


def _agac(d: Path) -> str:
    """GI3 · GI2-C.1: damganın `agac` alanı = sha256(`git diff HEAD --binary`) — make_manifest'ten BAĞIMSIZ hesap."""
    r = subprocess.run(
        [GIT, "-C", str(d), "diff", "HEAD", "--binary", "--no-color", "--no-ext-diff"],
        capture_output=True,
        timeout=60,
        env=_ortam(),
    )
    assert r.returncode == 0, r.stderr[-300:]
    return hashlib.sha256(r.stdout).hexdigest()


def _damga_yaz(d: Path, **ek) -> Path:
    veri = {
        "head": _head(d),
        "agac": _agac(d),
        "zaman": int(time.time()),
        "kip": "TAM",
        "betik": "tools/release/prerelease_suite.ps1",
        **ek,
    }
    y = _damga_yolu(d)
    y.write_text(json.dumps(veri), encoding="utf-8")
    return y


_GECEN = "def test_gecer():\n    assert True\n"


def _suit(d: Path, kancali: bool = False) -> subprocess.CompletedProcess:
    if PWSH is None or os.name != "nt":
        capraz.atla("pwsh 7 + Windows gerekir (Y30 yayın makinesi)")
    komut = [
        PWSH,
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(d / "tools" / "release" / "prerelease_suite.ps1"),
    ]
    if kancali:
        komut += ["-PytestOnek", f"{sys.executable},-m,pytest"]
    else:
        komut += ["-Python", sys.executable]
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return subprocess.run(
        komut, cwd=d, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=300
    )


def _testler(d: Path, govde: str) -> None:
    (d / "tests").mkdir(exist_ok=True)
    (d / "tests" / "test_y176_ornek.py").write_text(govde, encoding="utf-8")
    (d / "pytest.ini").write_text("[pytest]\n", encoding="utf-8")

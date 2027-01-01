# -*- coding: utf-8 -*-
"""`test_Y877_manifest_needs_github_full_run` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

`make_manifest.py` + içe aktardıkları geçici bir git deposuna KOPYALANIR; GitHub yanıtı tablodan verilir (ağ YOK). Betik alt süreçte
gerçek komut satırıyla koşar; sarmal yalnız `ci_state._gh`'yi değiştirir, karar zincirinin geri kalanı üründekiyle aynıdır.
Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok
from pemf_testkit.shared import fake_github

KOK = kok()
GIT = shutil.which("git")
#: make_manifest ve içe aktardıkları (18K K4 sır taraması · Y877 GitHub sorusu + sözleşmesi)
KOPYALANAN = (
    "tools/release/make_manifest.py",
    "tools/build/package_secrets.py",
    "tools/ci/ci_state.py",
    "tools/ci/ci_contract.json",
)
_SARMAL = """
import importlib.util, json, pathlib, runpy, sys
depo, tablo, sahte, betik, *argumanlar = sys.argv[1:]
sys.path.insert(0, str(pathlib.Path(depo) / "tools" / "ci"))
import ci_state
spec = importlib.util.spec_from_file_location("fake_github", sahte)
fake = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fake)
veri = json.loads(pathlib.Path(tablo).read_text(encoding="utf-8"))  # sağlam: kaynak-metni — testin sahte GitHub tablosu
ci_state._gh = fake.sahte_gh(ci_state, veri)
sys.argv = [betik, *argumanlar]
try:
    runpy.run_path(betik, run_name="__main__")
finally:
    pathlib.Path(tablo).write_text(json.dumps(veri), encoding="utf-8")
"""


def ortam() -> dict:
    """GIT_* SÜZÜLÜR: pre-commit kancası altında `GIT_DIR` / `GIT_INDEX_FILE` miras kalırsa geçici depo yerine GERÇEK depoya gidilirdi."""
    return {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")} | {"PYTHONIOENCODING": "utf-8"}


def git(depo: Path, *a: str) -> str:
    kimlik = ["-c", "user.name=y877", "-c", "user.email=y877@ornek.invalid", "-c", "commit.gpgsign=false"]
    r = subprocess.run(
        [GIT, "-C", str(depo), *kimlik, "-c", "core.hooksPath=", *a],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=60,
        env=ortam(),
    )
    assert r.returncode == 0, f"git {a}: {r.stderr[-400:]}"
    return r.stdout.strip()


def commit(depo: Path, ileti: str = "y877") -> str:
    git(depo, "add", "-A")
    git(depo, "commit", "-q", "-m", ileti)
    return git(depo, "rev-parse", "HEAD")


@pytest.fixture
def depo(tmp_path: Path) -> Path:
    if GIT is None:
        pytest.fail("git yok: manifest kapısı ölçülemez")
    d = tmp_path / "depo"
    for y in KOPYALANAN:
        (d / y).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(KOK / y, d / y)
    (d / "assets" / "release").mkdir(parents=True)
    (d / ".gitignore").write_text("*.zip\n__pycache__/\n", encoding="utf-8")
    git(d, "init", "-q")
    commit(d)
    return d


class GitHub:
    """Geçici depoya eşlik eden sahte GitHub; `kostu` bir uçta koşu kaydeder, `sorulan` betiğin sorduğu adresleri verir."""

    def __init__(self, depo: Path):
        self.depo = depo
        self.dosya = depo.parent / "github.json"
        self.sozlesme = json.loads((KOK / "tools" / "ci" / "ci_contract.json").read_text(encoding="utf-8"))
        self._yaz({"uclar": {}, "eserler": {}, "son": {}})

    def _oku(self) -> dict:
        return json.loads(self.dosya.read_text(encoding="utf-8"))

    def _yaz(self, tablo: dict) -> None:
        self.dosya.write_text(json.dumps(tablo), encoding="utf-8")

    def kostu(self, sha: str | None = None, no: int = 1, **k) -> None:
        kayit, eser = fake_github.kosu(self.sozlesme, no, **k)
        t = self._oku()
        t["uclar"].setdefault(sha or git(self.depo, "rev-parse", "HEAD"), []).extend(kayit)
        t["eserler"].update(eser)
        self._yaz(t)

    def dustu(self, hata: str) -> None:
        self._yaz({**self._oku(), "hata": hata})

    def sorulan(self) -> list[str]:
        return self._oku().get("sorulan", [])


@pytest.fixture
def github(depo) -> GitHub:
    return GitHub(depo)


def manifest_kos(github: GitHub, *argumanlar: str) -> subprocess.CompletedProcess:
    d = github.depo
    betik = d / "tools" / "release" / "make_manifest.py"
    return subprocess.run(
        [sys.executable, "-c", _SARMAL, str(d), str(github.dosya), fake_github.__file__, str(betik), *argumanlar],
        cwd=d,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=ortam(),
        timeout=120,
    )

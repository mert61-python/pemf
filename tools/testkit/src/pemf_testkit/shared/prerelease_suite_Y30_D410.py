# -*- coding: utf-8 -*-
"""`test_prerelease_suite_Y30_D410` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
BETIKLER = KOK / "tools" / "release"
_PWSH = shutil.which("pwsh")


def _pwsh_gerekli() -> str:
    if _PWSH:
        return _PWSH
    if capraz.ZORUNLU:
        pytest.fail("PEMF_CAPRAZ_KAYNAK_ZORUNLU=1 ama pwsh (PowerShell 7) yok — Y30 kapısı koşulamıyor")
    pytest.skip("pwsh (PowerShell 7) bulunamadı")


def _yaz_bom(yol: Path, metin: str) -> None:
    yol.write_bytes(b"\xef\xbb\xbf" + metin.encode("utf-8"))


_TASLAK_SUIT = "Add-Content -LiteralPath $env:Y30_KAYIT -Value 'SUIT'\nexit [int]$env:Y30_SUIT_RC\n"
#: CT2 a: yayın CI kapısı taslağı (gerçeğini tools/ci/tests/test_CT2a_release_CI_gate.py ölçer) — `Y30_CI_RC` (yoksa 0 = CI yeşil)
_TASLAK_CI = "Add-Content -LiteralPath $env:Y30_KAYIT -Value 'CI'\nexit [int]$env:Y30_CI_RC\n"
#: MT2 c (istem 67): yayın mutasyon kapısı taslağı (gerçeğini tools/ci/tests/test_MT2c_release_mutation_gate.py ölçer) — `Y30_MT_RC` (yoksa 0)
_TASLAK_MT = "Add-Content -LiteralPath $env:Y30_KAYIT -Value 'MT'\nexit [int]$env:Y30_MT_RC\n"
_SARMAL = r"""param([string]$Publish, [string]$Asset)
$ErrorActionPreference = 'Stop'
function global:git { Add-Content -LiteralPath $env:Y30_KAYIT -Value ('GIT ' + ($args -join ' ')) }
function global:gh { Add-Content -LiteralPath $env:Y30_KAYIT -Value 'GH'; throw 'golge gh' }
function global:Invoke-RestMethod { Add-Content -LiteralPath $env:Y30_KAYIT -Value 'IRM'; throw 'golge irm' }
function global:Invoke-WebRequest { Add-Content -LiteralPath $env:Y30_KAYIT -Value 'IWR'; throw 'golge iwr' }
try { & $Publish -Branch exe -Version 9.9.9 -AssetPath $Asset; Write-Host 'PUBLISH-BITTI'; exit 0 }
catch { Write-Host ('PUBLISH-HATA: ' + $_.Exception.Message); exit 9 }
"""


def _publish_golge(tmp_path: Path, suit_rc: int, ci_rc: int = 0, mt_rc: int = 0) -> tuple[int, list[str], str]:
    pwsh = _pwsh_gerekli()
    d = tmp_path / f"rc{suit_rc}"
    (d / "tools" / "release").mkdir(parents=True)
    (d / "bos_path").mkdir()
    shutil.copy2(BETIKLER / "publish_release.ps1", d / "tools" / "release" / "publish_release.ps1")
    _yaz_bom(d / "tools" / "release" / "prerelease_suite.ps1", _TASLAK_SUIT)
    _yaz_bom(d / "tools" / "release" / "release_ci_gate.ps1", _TASLAK_CI)
    _yaz_bom(d / "tools" / "release" / "release_mutation.ps1", _TASLAK_MT)
    _yaz_bom(d / "sarmal.ps1", _SARMAL)
    (d / "asset.bin").write_bytes(b"x")
    kayit = d / "kayit.txt"
    kayit.write_text("", encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if k.upper() not in ("PATH", "PEMF_CAPRAZ_KAYNAK_ZORUNLU")}
    env.update({"PATH": str(d / "bos_path"), "Y30_KAYIT": str(kayit), "Y30_SUIT_RC": str(suit_rc)})
    env["Y30_CI_RC"] = str(ci_rc)
    env["Y30_MT_RC"] = str(mt_rc)
    env.update({"HTTPS_PROXY": "http://127.0.0.1:9", "HTTP_PROXY": "http://127.0.0.1:9", "GIT_TERMINAL_PROMPT": "0"})
    komut = [pwsh, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(d / "sarmal.ps1")]
    komut += ["-Publish", str(d / "tools" / "release" / "publish_release.ps1"), "-Asset", str(d / "asset.bin")]
    r = subprocess.run(
        komut, cwd=d, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180
    )
    satirlar = [s.strip() for s in kayit.read_text(encoding="utf-8-sig").splitlines() if s.strip()]
    return r.returncode, satirlar, r.stdout + r.stderr

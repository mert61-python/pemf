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


#: Kapılar yan yana koşar (run_gates.ps1) → her taslak kendi bitiş dosyasını yazar. Gerçekleri: CI tools/ci/tests/test_CT2a_release_CI_gate.py,
#: MT tools/ci/tests/test_MT2c_release_mutation_gate.py. Çıkış kodu `Y30_<ad>_RC` (yoksa 0).
_TASLAK = "New-Item -ItemType File -Path ($env:Y30_KAYIT + '.{ad}') | Out-Null\nexit [int]$env:Y30_{ad}_RC\n"
#: git gölgesi o anda BİTMİŞ kapıları da yazar: kimlik adımı hepsinden sonra gelmeli.
_SARMAL = r"""param([string]$Publish, [string]$Asset)
$ErrorActionPreference = 'Stop'
function global:git { $b = (Get-ChildItem -Path ($env:Y30_KAYIT + '.*') | Sort-Object Name | ForEach-Object Extension) -join ''; Add-Content -LiteralPath $env:Y30_KAYIT -Value ('GIT ' + ($args -join ' ') + ' ' + $b) }
function global:gh { Add-Content -LiteralPath $env:Y30_KAYIT -Value 'GH'; throw 'golge gh' }
function global:Invoke-RestMethod { Add-Content -LiteralPath $env:Y30_KAYIT -Value 'IRM'; throw 'golge irm' }
function global:Invoke-WebRequest { Add-Content -LiteralPath $env:Y30_KAYIT -Value 'IWR'; throw 'golge iwr' }
try { & $Publish -Branch exe -Version 9.9.9 -AssetPath $Asset; Write-Host 'PUBLISH-BITTI'; exit 0 }
catch { Write-Host ('PUBLISH-HATA: ' + $_.Exception.Message); exit 9 }
"""


def _publish_golge(
    tmp_path: Path, suit_rc: int, ci_rc: int = 0, mt_rc: int = 0, kabuk: str | None = None
) -> tuple[int, list[str], str]:
    """(çıkış, [koşan kapılar (ada göre) + git / ağ kayıtları], çıktı). `kabuk`: varsayılan pwsh 7; Windows PowerShell 5.1 de verilebilir."""
    kabuk = kabuk or _pwsh_gerekli()
    d = tmp_path / f"rc{suit_rc}{ci_rc}{mt_rc}"
    (d / "tools" / "release").mkdir(parents=True)
    (d / "bos_path").mkdir()
    for ad in ("publish_release.ps1", "run_gates.ps1"):
        shutil.copy2(BETIKLER / ad, d / "tools" / "release" / ad)
    for betik, ad in (("prerelease_suite", "SUIT"), ("release_ci_gate", "CI"), ("release_mutation", "MT")):
        _yaz_bom(d / "tools" / "release" / f"{betik}.ps1", _TASLAK.format(ad=ad))
    _yaz_bom(d / "sarmal.ps1", _SARMAL)
    (d / "asset.bin").write_bytes(b"x")
    kayit = d / "kayit.txt"
    kayit.write_text("", encoding="utf-8")
    cikar = {"PATH", "PEMF_CAPRAZ_KAYNAK_ZORUNLU"} | ({"PSMODULEPATH"} if "powershell" in Path(kabuk).name else set())
    env = {k: v for k, v in os.environ.items() if k.upper() not in cikar}
    env.update({"PATH": str(d / "bos_path"), "Y30_KAYIT": str(kayit), "Y30_SUIT_RC": str(suit_rc)})
    env.update({"Y30_CI_RC": str(ci_rc), "Y30_MT_RC": str(mt_rc)})
    env.update({"HTTPS_PROXY": "http://127.0.0.1:9", "HTTP_PROXY": "http://127.0.0.1:9", "GIT_TERMINAL_PROMPT": "0"})
    komut = [kabuk, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(d / "sarmal.ps1")]
    komut += ["-Publish", str(d / "tools" / "release" / "publish_release.ps1"), "-Asset", str(d / "asset.bin")]
    r = subprocess.run(
        komut, cwd=d, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180
    )
    satirlar = [s.strip() for s in kayit.read_text(encoding="utf-8-sig").splitlines() if s.strip()]
    return r.returncode, sorted(p.suffix[1:] for p in d.glob("kayit.txt.*")) + satirlar, r.stdout + r.stderr

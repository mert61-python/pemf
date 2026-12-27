# -*- coding: utf-8 -*-
"""`test_C3_infra_kurulum_betikleri_DEPO_profilini_BULUR` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

from pathlib import Path

from pemf_testkit import kok
from pemf_testkit.ortak.install_backend_service_FW_kurali_ICERIKLE_D5H1 import IZIN_PS, betik_fonksiyonu, ps_dizi
from pemf_testkit.ortak.setup_services_firewall_kaniti import _ps_lit, _pwsh_file

KOK = kok()
BETIKLER = KOK / "backend" / "server" / "scripts"
_KOMUT = ("Join-Path", "Test-Path", "Where-Object", "Select-Object")
_ATAMA_CEK = """
@@IZIN_PS@@
$t = $null; $h = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile(@@BETIK@@, [ref]$t, [ref]$h)
if ($h.Count) { Write-Output "PARSE-ERROR"; exit 3 }
$a = @($ast.EndBlock.Statements | Where-Object {
    $_ -is [System.Management.Automation.Language.AssignmentStatementAst] -and $_.Left.Extent.Text -eq '$ProfilDosyasi' })
if ($a.Count -ne 1) { Write-Output "ATAMA-SAYISI $($a.Count)"; exit 4 }
$ihlal = _IzinDisi $a[0] @@KOMUT@@ @()
if ($ihlal) { Write-Output ("IZIN-DISI " + $ihlal); exit 5 }
[System.IO.File]::WriteAllText(@@CIKTI@@, $a[0].Extent.Text, [System.Text.UTF8Encoding]::new($false))
Write-Output "OK"
"""


def _arama_kodu(tmp: Path, betik: str, app: Path, betik_dizini: Path, mode: str) -> str:
    """Betiğin kendi profil araması → `$ProfilDosyasi` (kurulum dizini `app`, betiğin durduğu dizin `betik_dizini`)."""
    if betik != "install_mosquitto_service.ps1":
        islev = betik_fonksiyonu(tmp, "Get-PemfProfilEnvDosyasi", BETIKLER / betik, _KOMUT, ())
        return f"{islev}\n$ProfilDosyasi = Get-PemfProfilEnvDosyasi {_ps_lit(app)} '{mode}' {_ps_lit(betik_dizini)}\n"
    cikti = tmp / "atama.txt"
    r = _pwsh_file(
        tmp,
        "cek_atama.ps1",
        _ATAMA_CEK.replace("@@IZIN_PS@@", IZIN_PS)
        .replace("@@BETIK@@", _ps_lit(BETIKLER / betik))
        .replace("@@KOMUT@@", ps_dizi(_KOMUT))
        .replace("@@CIKTI@@", _ps_lit(cikti)),
    )
    assert r.returncode == 0 and "OK" in r.stdout, (
        f"{betik}: $ProfilDosyasi ataması çekilemedi (rc={r.returncode}): {r.stdout}{r.stderr}"
    )
    # Bu betikte iki kök birdir: `$GuiRoot` = betiğin üst dizini (depoda depo kökü, kurulumda EXE dizini).
    return f"$GuiRoot = {_ps_lit(app)}\n$Mode = '{mode}'\n{cikti.read_text(encoding='utf-8')}\n"


def _bulunan(tmp: Path, betik: str, app: Path, betik_dizini: Path, mode: str) -> Path | None:
    r = _pwsh_file(
        tmp, "ara.ps1", _arama_kodu(tmp, betik, app, betik_dizini, mode) + 'Write-Output "BULUNAN=$ProfilDosyasi"\n'
    )
    assert r.returncode == 0 and "BULUNAN=" in r.stdout, f"sürücü düştü (rc={r.returncode}): {r.stdout}{r.stderr}"
    yol = r.stdout.split("BULUNAN=")[1].strip()
    return Path(yol).resolve() if yol else None

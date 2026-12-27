# -*- coding: utf-8 -*-
"""`test_install_backend_service_BOZUK_API_PORT_DURDURUR_Y44_D5M3` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

from pathlib import Path

from pemf_testkit.ortak.setup_services_firewall_kaniti import _ps_lit, _pwsh_file

IZINLI_KOMUT = (
    "Read-PemfProfilEnv",
    "Test-PemfApiPortDegeri",
    "Get-Content",
    "Write-Status",
    "Log",
    "Write-Host",
    "pause",
)
IZINLI_UYE = ("Contains", "Trim", "StartsWith", "Split", "Match", "ToCharArray", "GetNumericValue")
# İzin denetimi (D5 M-3 TUR 3b): komut · yöntem · dosyaya yönlendirme (yalnız `$null` hedefi serbest) · sürücü nitelikli değişken (yalnız
# `env:` serbest) — D5 H-1 `_IzinDisi` ile AYNI sınıf (çürütücü 3 n7r / n7v / a1r / a1v: yük komutsuz / yöntemsiz GERÇEK diske yazıyordu).
# Bu dosya başka test modülünü içe aktarmaz; denetim burada kendi kopyasıyla durur.
_IZIN_PS = r"""
function _IzinDisiY44($Dugum, [string[]]$Komut, [string[]]$Uye) {
    foreach ($c in @($Dugum.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true))) {
        if ($Komut -notcontains "$($c.GetCommandName())") { return ("komut: " + $c.Extent.Text) } }
    foreach ($y in @($Dugum.FindAll({ param($n) $n -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true))) {
        if ($Uye -notcontains "$($y.Member.Extent.Text)") { return ("yontem: " + $y.Extent.Text) } }
    foreach ($r in @($Dugum.FindAll({ param($n) $n -is [System.Management.Automation.Language.FileRedirectionAst] }, $true))) {
        if (-not ($r.Location -is [System.Management.Automation.Language.VariableExpressionAst] -and $r.Location.VariablePath.UserPath -eq 'null')) {
            return ("yonlendirme: " + $r.Extent.Text) } }
    foreach ($v in @($Dugum.FindAll({ param($n) $n -is [System.Management.Automation.Language.VariableExpressionAst] -and
            $n.VariablePath.IsDriveQualified -and $n.VariablePath.DriveName -ne 'env' }, $true))) {
        return ("surucu nitelikli degisken: " + $v.Extent.Text) }
    $null
}
"""
_SURUCU = r"""
Import-Module Microsoft.PowerShell.Management, Microsoft.PowerShell.Utility
$PSModuleAutoLoadingPreference = 'None'
$Olay = @@OLAY@@
function _Olay($m) { Add-Content -LiteralPath $Olay -Value $m -Encoding UTF8 }
function Write-Status($m, $c = 'White') { _Olay ("LOG " + $m) }
function Log($m, $c = 'White') { _Olay ("LOG " + $m) }
function Write-Host { param([Parameter(Position = 0)]$Object, $ForegroundColor, [switch]$NoNewline) _Olay ("HOST " + $Object) }
function pause { _Olay 'PAUSE' }
foreach ($g in 'Write-Status', 'Log', 'Write-Host', 'pause') { if ((Get-Command $g).CommandType -ne 'Function') { _Olay "GOLGE-YOK $g"; exit 99 } }
$ErrorActionPreference = @@EAP@@
@@KOD@@
_Olay 'DEVAM'
exit 0
"""
# Betikten: iki tanım + `Test-PemfApiPortDegeri`yi çağıran İLK üst düzey ifade (Y44 ön doğrulaması — `exit` içerip içermediği AST kolunda
# ölçülür; burada şart koşulmaz ki `exit`siz gerileme davranış kolunda "DURMADI" diye görünsün). İzin listesi denetimi.
_CEK = r"""
using namespace System.Management.Automation.Language
@@IZIN_PS@@
$t = $null; $h = $null
$ast = [Parser]::ParseFile(@@BETIK@@, [ref]$t, [ref]$h)
if ($h.Count) { Write-Output "PARSE-ERROR"; exit 3 }
$ust = @($ast.EndBlock.Statements)
$tanim = @($ust | Where-Object { $_ -is [FunctionDefinitionAst] -and @('Test-PemfApiPortDegeri', 'Read-PemfProfilEnv') -contains $_.Name })
$y44 = @($ust | Where-Object { $_ -isnot [FunctionDefinitionAst] -and
    $_.Find({ param($n) $n -is [CommandAst] -and $n.GetCommandName() -eq 'Test-PemfApiPortDegeri' }, $true) } | Select-Object -First 1)
if ($tanim.Count -ne 2 -or $y44.Count -ne 1) { Write-Output "Y44-YOK tanim=$($tanim.Count) ifade=$($y44.Count)"; exit 4 }
foreach ($s in @($tanim) + @($y44)) { $ihlal = _IzinDisiY44 $s @@IZINLI@@ @@UYE@@; if ($ihlal) { Write-Output ("IZIN-DISI " + $ihlal); exit 5 } }
[System.IO.File]::WriteAllText(@@CIKTI@@, ((@($tanim) + @($y44) | ForEach-Object { $_.Extent.Text }) -join "`n"), [System.Text.UTF8Encoding]::new($false))
Write-Output "OK"
"""


def _ps_dizi(ogeler) -> str:
    return "@(" + ", ".join(_ps_lit(k) for k in ogeler) + ")"


def _izin_disi_denetle(betik: Path, ne: str, stdout: str) -> None:
    izin_disi = [s for s in stdout.splitlines() if s.startswith("IZIN-DISI")]
    assert not izin_disi, (
        f"{betik.name}: {ne} izin listesi DIŞINDA {izin_disi[0][len('IZIN-DISI ') :]} çağırıyor / yazıyor — ön doğrulama yalnız profili "
        "ARAR + OKUR + HATA + exit yapar; aparat onu GERÇEKTEN koşardı (dosya sistemi / süreç), kod KOŞTURULMADI."
    )


def _cek(tmp_path: Path, betik: Path) -> str:
    cikti = tmp_path / f"cek_{betik.stem}.txt"
    govde = (
        _CEK.replace("@@IZIN_PS@@", _IZIN_PS)
        .replace("@@BETIK@@", _ps_lit(betik))
        .replace("@@IZINLI@@", _ps_dizi(IZINLI_KOMUT))
        .replace("@@UYE@@", _ps_dizi(IZINLI_UYE))
        .replace("@@CIKTI@@", _ps_lit(cikti))
    )
    r = _pwsh_file(tmp_path, f"cek_{betik.stem}.ps1", govde)
    _izin_disi_denetle(betik, "Y44 ön doğrulaması", r.stdout)
    assert r.returncode == 0 and r.stdout.startswith("OK"), (
        f"{betik.name}: Y44 ön doğrulaması (Test-PemfApiPortDegeri çağıran üst düzey ifade) parser ile bulunamadı "
        f"(rc={r.returncode}) — bozuk PEMF_API_PORT ile servis kurulur:\n{r.stdout}\n{r.stderr}"
    )
    return cikti.read_text(encoding="utf-8")


def _gecerli(deger: str) -> bool:
    """Backend `ortam_portu` anlamı (D5 H-1 `_backend_portu` ile aynı): Python `int()` + 1..65535; profil satırı kırpılır."""
    try:
        return 1 <= int(deger.strip()) <= 65535
    except ValueError:
        return False

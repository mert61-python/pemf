# -*- coding: utf-8 -*-
"""`test_install_backend_service_profile_ENV_D273` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import shutil
import sys

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
BETIK = KOK / "backend" / "server" / "scripts" / "install_backend_service.ps1"
SETUP = KOK / "backend" / "server" / "scripts" / "setup_services.ps1"
_PWSH = shutil.which("pwsh")
pytestmark = [
    pytest.mark.skipif(sys.platform != "win32", reason="pwsh aparatı Windows betik anlamını ölçer"),
    pytest.mark.skipif((_PWSH is None) and not capraz.ZORUNLU, reason="pwsh (PowerShell 7) bulunamadı"),
]
_APARAT = r"""
param([string]$Betik, [string]$Setup, [string]$Depo, [string]$Kok, [string]$Senaryo, [string]$Girdi, [string]$Cikti)
$ErrorActionPreference = 'Stop'
$script:Sc = [System.Collections.Generic.List[string]]::new()
$script:Atlanan = 0
function Write-Host { }
function Out-Null { param([Parameter(ValueFromPipeline = $true)]$x) process { } }
function sc.exe { $script:Sc.Add("sc.exe " + ($args -join ' ')) }
function Get-Service { param([string]$Name, $ErrorAction) if ($Name -eq 'mosquitto') { [pscustomobject]@{ Name = 'mosquitto'; Status = 'Running' } } }
$izinli = [System.Collections.Generic.List[string]]@('Write-Status', 'Write-Host', 'Get-Date', 'Join-Path', 'Split-Path', 'Test-Path',
    'Where-Object', 'Select-Object', 'ForEach-Object', 'Get-Content', 'Get-PemfProfilEnvDosyasi', 'Read-PemfProfilEnv',
    'Get-PemfServisOrtami', 'Test-PemfProtectedPath', 'sc.exe', 'Get-Service', 'Out-Null')
function Agac([string]$Yol) {
    $t = $null; $e = $null
    $a = [System.Management.Automation.Language.Parser]::ParseFile($Yol, [ref]$t, [ref]$e)
    if ($e) { [Console]::Out.WriteLine("APARAT_HATASI parse " + $Yol); exit 3 }
    $a
}
function Saf($d) {
    if ($d.Find({ param($n) $n -is [System.Management.Automation.Language.ExitStatementAst] }, $true)) { return $false }
    foreach ($c in $d.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)) {
        $ad = $c.GetCommandName()
        if (-not $ad -or -not $izinli.Contains($ad)) { return $false }
    }
    $true
}
function IslevBul($ast, [string]$Ad) {
    # Betik bloğu DÖNER; çağıran betik kapsamında nokta-kaynaklar (işlev içinde tanımlanırsa dönüşte görünmez).
    $f = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $Ad }, $false) | Select-Object -First 1
    if (-not $f) { return $null }
    if (-not (Saf $f)) { [Console]::Out.WriteLine("APARAT_HATASI saf olmayan islev " + $Ad); exit 3 }
    [ScriptBlock]::Create($f.Extent.Text)
}
$sonuc = [ordered]@{}
if ($Senaryo -eq 'parite') {
    foreach ($kaynak in @(@{ ad = 'install'; yol = $Betik }, @{ ad = 'setup'; yol = $Setup })) {
        $sb = IslevBul (Agac $kaynak.yol) 'Read-PemfProfilEnv'
        if (-not $sb) { $sonuc[$kaynak.ad] = $null; continue }
        . $sb
        $sonuc[$kaynak.ad] = Read-PemfProfilEnv $Girdi
    }
    ConvertTo-Json -InputObject $sonuc -Depth 4 | Set-Content -LiteralPath $Cikti -Encoding UTF8
    exit 0
}
$ast = Agac $Betik
# 1) İşlev tanımları: gövdesi saf olanlar yüklenir; olmayanlar izin listesinden düşer (çağıran ifade de koşmaz).
foreach ($f in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if (Saf $f) { . ([ScriptBlock]::Create($f.Extent.Text)) } else { [void]$izinli.Remove($f.Name) }
}
# 2) Sahte kökler (korunan değişkenlere betik içinde atama yapılmaz).
$GuiRoot = $Depo; $ScriptDir = Join-Path $Depo 'backend\server\scripts'; $AppDir = Join-Path $Kok 'dist'
$ExePath = Join-Path $AppDir 'PEMF_Backend.exe'; $SvcBinary = $ExePath; $UsingExe = $true; $Mode = 'device'
$EnableTunnel = [switch]($Senaryo -eq 'tunel'); $RequireAuth = [switch]$false
$korunan = 'GuiRoot', 'ScriptDir', 'AppDir', 'ExePath', 'SvcBinary', 'UsingExe', 'Mode', 'EnableTunnel', 'RequireAuth', 'BackendFile', 'FirewallProgram'
# 3) Üst düzey ifadeler sırayla: yalnız saf olanlar koşar.
$ifadeler = @($ast.EndBlock.Statements)
foreach ($s in $ifadeler) {
    if ($s -is [System.Management.Automation.Language.FunctionDefinitionAst]) { continue }
    if ($s -is [System.Management.Automation.Language.AssignmentStatementAst]) {
        $hedef = $s.Left.Extent.Text.TrimStart('$')
        if ($korunan -contains $hedef) { continue }
    }
    if (-not (Saf $s)) { $script:Atlanan++; continue }
    . ([ScriptBlock]::Create($s.Extent.Text))
}
# 4) AppEnvironmentExtra'ya yayılan değişken + "profil yoksa servise dokunmadan dur" sırası (AST).
$cagri = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.Extent.Text -match 'AppEnvironmentExtra' }, $true) | Select-Object -First 1
$yayilan = $cagri.CommandElements | Where-Object { $_ -is [System.Management.Automation.Language.VariableExpressionAst] -and $_.Splatted } | Select-Object -First 1
$ad = $yayilan.VariablePath.UserPath
$sonuc.degisken = $ad
$deger = Get-Variable -Name $ad -ValueOnly -ErrorAction SilentlyContinue
$sonuc.ortam = @($deger | Where-Object { $null -ne $_ } | ForEach-Object { [string]$_ })
$sonuc.sc = @($script:Sc)
$koruma = -1; $ilkNssm = -1
for ($i = 0; $i -lt $ifadeler.Count; $i++) {
    $x = $ifadeler[$i]
    if ($koruma -lt 0 -and $x -is [System.Management.Automation.Language.IfStatementAst] -and $x.Clauses[0].Item1.Extent.Text -match ('-not\s+\$' + $ad + '\b') -and $x.Find({ param($n) $n -is [System.Management.Automation.Language.ExitStatementAst] }, $true)) { $koruma = $i }
    if ($ilkNssm -lt 0 -and $x.Find({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.Extent.Text -match '^&\s*\$NssmExe\s+(stop|remove|install)' }, $true)) { $ilkNssm = $i }
}
$sonuc.koruma = $koruma; $sonuc.ilk_nssm = $ilkNssm; $sonuc.atlanan = $script:Atlanan
ConvertTo-Json -InputObject $sonuc -Depth 4 | Set-Content -LiteralPath $Cikti -Encoding UTF8
exit 0
"""

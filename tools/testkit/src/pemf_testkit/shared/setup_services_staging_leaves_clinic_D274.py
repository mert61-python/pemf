# -*- coding: utf-8 -*-
"""`test_setup_services_staging_leaves_clinic_D274` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
SETUP = KOK / "backend" / "server" / "scripts" / "setup_services.ps1"
FOOTPRINT = KOK / "backend" / "server" / "scripts" / "pemf_footprint.ps1"
_PWSH = shutil.which("pwsh")
pytestmark = [
    pytest.mark.skipif(sys.platform != "win32", reason="pwsh aparatı Windows betik anlamını ölçer"),
    pytest.mark.skipif((_PWSH is None) and not capraz.ZORUNLU, reason="pwsh (PowerShell 7) bulunamadı"),
]
_APARAT = r"""
param([string]$Setup, [string]$Footprint, [string]$App, [string]$Klinik, [string]$Senaryo, [string]$Cikti)
$ErrorActionPreference = 'Stop'
$script:Kayit = [System.Collections.Generic.List[string]]::new()
$script:Atlanan = 0
$script:CikisKodu = $null
$script:Servis = @{ 'PemfBackend' = 'Running'; 'PemfBackendStaging' = 'Running' }
$script:Canli = [System.Collections.Generic.List[int]]::new(); $script:Canli.Add(101); $script:Canli.Add(202)
function K([string]$m) { $script:Kayit.Add($m) }
function Log { param($m, $c) K ("LOG " + $m) }
function Write-Host { }
function Out-Null { param([Parameter(ValueFromPipeline = $true)]$x) process { } }
function Start-Sleep { }
function Set-Location { }
function Nssm-Kayit {
    $a = @($args | Where-Object { "$_" -notmatch '^\*?>' })
    K ("nssm " + ($a -join ' '))
    if ($a[0] -eq 'stop') { $script:Servis[[string]$a[1]] = 'Stopped' }
    if ($a[0] -eq 'remove') { $script:Servis.Remove([string]$a[1]) }
    $global:LASTEXITCODE = 0
}
function Get-Service { param([string]$Name, $ErrorAction)
    if ($script:Servis.ContainsKey($Name)) { [pscustomobject]@{ Name = $Name; Status = $script:Servis[$Name] } } }
function Get-CimInstance { param($ClassName, $Filter, $ErrorAction)
    if ($script:Canli.Contains(101)) { [pscustomobject]@{ ProcessId = 101; Name = 'PEMF_Backend.exe'; ExecutablePath = (Join-Path $Klinik 'PEMF_Backend.exe') } }
    if ($script:Canli.Contains(202)) { [pscustomobject]@{ ProcessId = 202; Name = 'PEMF_Backend.exe'; ExecutablePath = (Join-Path $App 'PEMF_Backend.exe') } } }
# [Parameter] öznitelikli kayıtçılar gelişmiş işlevdir: -ErrorAction ortak parametredir, ayrıca BİLDİRİLMEZ.
function Get-Process { param([Parameter(Position = 0)][string[]]$Name)
    if ($Name -contains 'PEMF_Backend') { foreach ($p in @($script:Canli)) { [pscustomobject]@{ Id = $p; Name = 'PEMF_Backend' } } } }
function Stop-Process { param([Parameter(ValueFromPipeline = $true)]$InputObject, $Id, [switch]$Force)
    process {
        $p = $(if ($Id) { [int]$Id } elseif ($InputObject) { [int]$InputObject.Id } else { $null })
        if ($null -ne $p) { K ("Stop-Process " + $p); [void]$script:Canli.Remove($p) }
    } }
function Get-ItemProperty { param($LiteralPath, $Path, $Name, $ErrorAction)
    if ("$LiteralPath$Path" -like '*\Services\PemfBackend\Parameters') { [pscustomobject]@{ Application = (Join-Path $Klinik 'PEMF_Backend.exe') } } }
function Get-NetFirewallRule { param($DisplayName, $ErrorAction) }
function New-NetFirewallRule { param($DisplayName, $Direction, $Program, $Action, $Protocol, $LocalPort, $Profile, $ErrorAction)
    K ("FW-YENI " + $DisplayName + " " + $Protocol + " " + $LocalPort) }
function Remove-NetFirewallRule { param($DisplayName, $ErrorAction) K ("FW-SIL " + $DisplayName) }
# İG-9.5 artığı: kural artık İÇERİKLE doğrulanır (port / program filtresi) → filtre gölgeleri de izinli (aparat izin listesi dersi).
function Get-NetFirewallPortFilter { param([Parameter(ValueFromPipeline = $true)]$InputObject) process { } }
function Get-NetFirewallApplicationFilter { param([Parameter(ValueFromPipeline = $true)]$InputObject) process { } }
function Send-PemfAcilDurdur { K 'ACIL-DURDUR'; 1 }
function Invoke-PemfTeardown { param($Scope, [switch]$IncludePatientData) K ("TEARDOWN " + $Scope); $true }
function Teardown-Yukle { }
function sc.exe { K ("sc.exe " + ($args -join ' ')) }
$izinli = [System.Collections.Generic.List[string]]@('K', 'Log', 'Write-Host', 'Out-Null', 'Start-Sleep', 'Set-Location', 'Nssm-Kayit',
    'Get-Service', 'Get-CimInstance', 'Get-Process', 'Stop-Process', 'Get-NetFirewallRule', 'New-NetFirewallRule', 'Remove-NetFirewallRule',
    'Get-NetFirewallPortFilter', 'Get-NetFirewallApplicationFilter',
    'Send-PemfAcilDurdur', 'Invoke-PemfTeardown', 'Teardown-Yukle', 'sc.exe', 'Join-Path', 'Split-Path', 'Test-Path', 'Where-Object',
    'Select-Object', 'ForEach-Object', 'Get-Content', 'Get-Date', 'Test-PemfApiPortDegeri', 'Get-PemfProfilEnvDosyasi', 'Read-PemfProfilEnv',
    'Stop-PemfKurulumBackendi', 'Stop-AppProcs', 'Get-ItemProperty',
    # D5 M-1: API / keşif kuralı işleve alındı (install_backend_service.ps1 ile birebir) — gövdesi saf değilse yüklenmez, döngü ATLANIR.
    'Ensure-PemfBackendFirewallKurali',
    # D3.07: at-rest doğrulaması işleve alındı (çağrı yeri koşulsuz) — gövdesi saf değilse (Invoke-RestMethod gölgesi yok) düşer.
    'Test-PemfAtRestDurumu')
# `exit N` → çıkış kodunu kaydet + betik bloğundan dön (iç içe if/for içindekiler dahil); döngü kayıt görünce DURUR.
function CikisiYakala($s) {
    $metin = $s.Extent.Text; $bas = $s.Extent.StartOffset
    $cikislar = @($s.FindAll({ param($n) $n -is [System.Management.Automation.Language.ExitStatementAst] }, $true))
    if ($s -is [System.Management.Automation.Language.ExitStatementAst] -and -not ($cikislar -contains $s)) { $cikislar += $s }
    foreach ($c in @($cikislar | Sort-Object { $_.Extent.StartOffset } -Descending)) {
        $kod = $(if ($c.Pipeline) { $c.Pipeline.Extent.Text } else { '0' })
        $i = $c.Extent.StartOffset - $bas
        $metin = $metin.Substring(0, $i) + "`$script:CikisKodu = [int]($kod); return" + $metin.Substring($i + $c.Extent.Text.Length)
    }
    $metin
}
function Donustur([string]$m) {
    $m = [regex]::Replace($m, '&\s*\$NssmExe\b', 'Nssm-Kayit')
    $m = [regex]::Replace($m, '(?m)^(\s*)\.\s+\$teardownScript\s*$', '$1Teardown-Yukle')
    # Dinamik betik bloğunda $MyInvocation.MyCommand.Path boştur → betiğin GERÇEK yolu (profil araması betik dizinine bakar).
    $m.Replace('$MyInvocation.MyCommand.Path', "'" + $Setup + "'")
}
function Saf([string]$m) {
    $t = $null; $e = $null
    $a = [System.Management.Automation.Language.Parser]::ParseInput($m, [ref]$t, [ref]$e)
    if ($e) { return $false }
    if ($a.Find({ param($n) $n -is [System.Management.Automation.Language.ExitStatementAst] }, $true)) { return $false }
    foreach ($c in $a.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)) {
        $ad = $c.GetCommandName()
        if (-not $ad -or -not $izinli.Contains($ad)) { return $false }
    }
    # D5 M-1 TUR 3b (çürütücü 3 a1r / a1v): komutsuz DOSYA YAZIMI — dosyaya yönlendirme (yalnız $null hedefi saf) ve sürücü nitelikli
    # değişken (${C:\...} = ...; yalnız env: saf) izinli komutla bile GERÇEK diske yazar → saf DEĞİL, koşmaz (D5 H-1 _IzinDisi ile aynı sınıf).
    if ($a.Find({ param($n) $n -is [System.Management.Automation.Language.FileRedirectionAst] -and
            -not ($n.Location -is [System.Management.Automation.Language.VariableExpressionAst] -and $n.Location.VariablePath.UserPath -eq 'null') }, $true)) { return $false }
    if ($a.Find({ param($n) $n -is [System.Management.Automation.Language.VariableExpressionAst] -and $n.VariablePath.IsDriveQualified -and
            $n.VariablePath.DriveName -ne 'env' }, $true)) { return $false }
    # SON-A1.55 (22 · A1b): .NET yöntemi (`[IO.File]::WriteAllText(…)`) komutsuz GERÇEK yazımdı — ölçüldü, koştu. Yalnız betiğin bugün
    # kullandığı ayrıştırma / okuma yöntemleri saf.
    foreach ($y in $a.FindAll({ param($n) $n -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true)) {
        if ($izinliUye -notcontains "$($y.Member.Extent.Text)") { return $false }
    }
    $true
}
$izinliUye = 'Trim', 'AddSeconds', 'GetNumericValue', 'GetEnvironmentVariable', 'NewGuid', 'ToString', 'Match', 'Contains', 'ToCharArray',
    'Split', 'StartsWith'
$t = $null; $e = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($Setup, [ref]$t, [ref]$e)
if ($e) { [Console]::Out.WriteLine("APARAT_HATASI parse"); exit 3 }
$sonuc = [ordered]@{}
if ($Senaryo -eq 'footprint') {
    . $Footprint
    $sonuc.servisler = @((Get-PemfFootprint).Services)
    ConvertTo-Json -InputObject $sonuc -Depth 4 | Set-Content -LiteralPath $Cikti -Encoding UTF8
    exit 0
}
# Betik işlevleri: gövdesi (dönüştürülmüş) saf olanlar yüklenir; olmayanlar kayıtçıyı GÖLGELEMEZ ve izin listesinden düşer.
foreach ($f in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    if ($f.Name -eq 'Log') { continue }
    $metin = Donustur $f.Extent.Text
    if (Saf $metin) { . ([ScriptBlock]::Create($metin)) } else { [void]$izinli.Remove($f.Name) }
}
$Mode = $(if ($Senaryo -like '*staging*') { 'staging' } else { 'device' })
$Uninstall = [switch]($Senaryo -like 'kaldirma*'); $PurgeData = [switch]$false
$AppDir = $App; $NssmExe = Join-Path $App '_internal\bin\nssm\nssm.exe'
$korunan = 'AppDir', 'NssmExe', 'Mode', 'Uninstall', 'PurgeData', 'ErrorActionPreference'
function Kos($s) {
    if ($s -is [System.Management.Automation.Language.FunctionDefinitionAst]) {
        $metin = Donustur $s.Extent.Text
        if (Saf $metin) { . ([ScriptBlock]::Create($metin)) }
        return
    }
    if ($s -is [System.Management.Automation.Language.AssignmentStatementAst] -and $korunan -contains $s.Left.Extent.Text.TrimStart('$')) { return }
    $metin = Donustur (CikisiYakala $s)
    if (-not (Saf $metin)) { $script:Atlanan++; return }
    . ([ScriptBlock]::Create($metin))
}
$bitti = $false
foreach ($s in @($ast.EndBlock.Statements)) {
    if ($s -is [System.Management.Automation.Language.FunctionDefinitionAst]) { continue }
    if ($s -is [System.Management.Automation.Language.IfStatementAst] -and $s.Clauses[0].Item1.Extent.Text -match '^\$Uninstall\b') {
        if ($Uninstall -and (Invoke-Expression $s.Clauses[0].Item1.Extent.Text)) {
            $bitti = $true
            foreach ($g in $s.Clauses[0].Item2.Statements) {
                . Kos $g
                if ($null -ne $script:CikisKodu) { break }
            }
            break
        }
        continue
    }
    . Kos $s
    if ($null -ne $script:CikisKodu) { break }
}
$sonuc.kayit = @($script:Kayit)
$sonuc.atlanan = $script:Atlanan
$sonuc.cikis = $script:CikisKodu
$sonuc.servis = $ServiceBackend
$sonuc.logdir = $LogDir
$sonuc.kaldirma_dali_kostu = $bitti
ConvertTo-Json -InputObject $sonuc -Depth 4 | Set-Content -LiteralPath $Cikti -Encoding UTF8
exit 0
"""


def _kos(tmp_path: Path, senaryo: str, ortak: bool = False) -> dict:
    app = tmp_path / "PEMF_Staging_App"
    klinik = app if ortak else tmp_path / "Program Files" / "PEMF Backend"
    for yol in (app / "_internal" / "bin" / "nssm", app / "deploy", klinik):
        yol.mkdir(parents=True, exist_ok=True)
    for bos in (app / "_internal" / "bin" / "nssm" / "nssm.exe", app / "PEMF_Backend.exe", app / "pemf_teardown.ps1"):
        bos.write_bytes(b"")
    for profil in ("staging.env", "device.env"):
        shutil.copy2(KOK / "infra" / "deploy" / profil, app / "deploy" / profil)
    aparat = tmp_path / "aparat.ps1"
    aparat.write_text(_APARAT, encoding="utf-8-sig")
    cikti = tmp_path / "cikti.json"
    p = subprocess.run(
        [_PWSH, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(aparat),
         "-Setup", str(SETUP), "-Footprint", str(FOOTPRINT), "-App", str(app), "-Klinik", str(klinik),
         "-Senaryo", senaryo, "-Cikti", str(cikti)],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180,
    )  # fmt: skip
    assert p.returncode == 0 and cikti.exists(), (
        f"aparat düştü (rc={p.returncode}):\n{p.stdout[-1500:]}\n{p.stderr[-1500:]}"
    )
    return json.loads(cikti.read_text(encoding="utf-8-sig"))

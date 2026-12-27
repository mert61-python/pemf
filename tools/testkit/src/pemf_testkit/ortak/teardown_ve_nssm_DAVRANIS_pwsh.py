# -*- coding: utf-8 -*-
"""`test_teardown_ve_nssm_DAVRANIS_pwsh` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pemf_testkit

KOK = pemf_testkit.kok()
TEARDOWN = KOK / "backend" / "server" / "scripts" / "pemf_teardown.ps1"
SETUP = KOK / "backend" / "server" / "scripts" / "setup_services.ps1"
_PWSH = shutil.which("pwsh")
_APARAT = r"""
param([string]$Teardown, [string]$Setup, [string]$Kok, [string]$Senaryo, [string]$Cikti, [int]$Bekleme = 0)
$ErrorActionPreference = 'Stop'
$script:Kayit = [System.Collections.Generic.List[string]]::new()
function K([string]$s) { $script:Kayit.Add($s) }

# ── 1) GÖLGELER: önce tanımlanır; komut çözümlemesi fonksiyonu uygulamadan ÖNCE bulur ──
# Servis durumu GERÇEKÇİ: `sc stop`/`nssm stop` servisi StopPending yapar; $Bekleme yoklamadan sonra Stopped
# (-1 = hiç durmaz). 1-B inceleme i5: gölge servisi ANINDA Stopped yaptığından bekleme döngüsü hiç sınanmıyordu.
$script:Servis = @{}; $script:Kalan = @{}; $script:Olduruldu = $false
function Durdur([string]$ad) {
    if (-not $script:Servis.ContainsKey($ad)) { return }
    if ($Bekleme -eq 0) { $script:Servis[$ad] = 'Stopped' } else { $script:Servis[$ad] = 'StopPending'; $script:Kalan[$ad] = $Bekleme }
}
function sc.exe { K ("sc " + ($args -join ' ')); if ($args[0] -eq 'stop') { Durdur $args[1] } elseif ($args[0] -eq 'delete') { $script:Servis.Remove($args[1]) }; $global:LASTEXITCODE = 0 }
function sc { sc.exe @args }
function cmdkey { K ("cmdkey " + ($args -join ' ')); $global:LASTEXITCODE = 0 }
function cmdkey.exe { cmdkey @args }
function schtasks { K ("schtasks " + ($args -join ' ')); $global:LASTEXITCODE = 0 }
function schtasks.exe { schtasks @args }
function nssm {
    K ("nssm " + ($args -join ' ')); K ("nssm_json " + (ConvertTo-Json -Compress -InputObject @($args | ForEach-Object { [string]$_ })))
    if ($args[0] -eq 'stop') { Durdur $args[1] } elseif ($args[0] -eq 'remove') { $script:Servis.Remove($args[1]) }
    $global:LASTEXITCODE = 0
}
function nssm.exe { nssm @args }
function icacls { K ("icacls " + ($args -join ' ')); $global:LASTEXITCODE = 0 }
function icacls.exe { icacls @args }
function Stop-Service { [CmdletBinding()] param([Parameter(ValueFromRemainingArguments = $true)]$R) K ("Stop-Service " + ($R -join ' ')) }
function Remove-Item { [CmdletBinding()] param([string]$LiteralPath, [string]$Path, [switch]$Recurse, [switch]$Force) K ("Remove-Item " + $LiteralPath + $Path) }
function Stop-Process { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject, $Id, [switch]$Force) K "Stop-Process"; $script:Olduruldu = $true }
# D2.74: kaldırma bloğunun staging dalı kendi güvenlik duvarı kuralını siler — gerçek kural silinmez, kayıtçı.
function Remove-NetFirewallRule { [CmdletBinding()] param([string]$DisplayName) K ("FW-SIL " + $DisplayName) }
# Öldürülene kadar bir SAHTE süreç "yaşar" (kill döngüleri en az bir tur dönsün); gerçek süreç listesi okunmaz.
function Get-Process { [CmdletBinding()] param([Parameter(ValueFromRemainingArguments = $true)]$R) if (-not $script:Olduruldu) { [pscustomobject]@{ Name = 'SAHTE_PEMF_Backend'; Id = -1 } } }
function Get-CimInstance { [CmdletBinding()] param([Parameter(ValueFromRemainingArguments = $true)]$R) K "CIM"; @() }
function Set-Location { [CmdletBinding()] param([Parameter(ValueFromRemainingArguments = $true)]$R) K "Set-Location" }
function Start-Sleep { [CmdletBinding()] param([Parameter(ValueFromRemainingArguments = $true)]$R) K "SLEEP" }
# D1.92/D1.93: ACİL DURDUR isteği GERÇEK ağa ÇIKMAZ — kayıtçı. Davranış senaryodan: basari | hata | zaman.
$script:HttpDavranis = 'basari'; $script:AcikPortlar = @()
# O-7.1: porta göre YABANCI yerel servis yanıtı (2xx ama PEMF ACİL DURDUR yanıtı DEĞİL) — senaryo doldurur.
$script:YabanciPortlar = @{}
function Invoke-RestMethod {
    [CmdletBinding()] param([string]$Uri, [string]$Method, $TimeoutSec, [string]$ContentType, $Body, [Parameter(ValueFromRemainingArguments = $true)]$R)
    K ("HTTP " + $Method + " " + $Uri)
    K ("HTTP-SURE " + $TimeoutSec)
    if ($Body) { K ("HTTP-GOVDE " + $ContentType + " " + $Body) }
    if ($script:HttpDavranis -eq 'hata') { throw "sahte: baglanti reddedildi" }
    if ($script:HttpDavranis -eq 'zaman') { throw [System.TimeoutException]::new("sahte: zaman asimi") }
    # 2026-10-18: kapanış ucu (`kapanis_durdur`) — eski backend'de YOK (405, hızlı) ya da yavaş hata (≥ 2 sn: ikinci istek atılmaz).
    if ($script:HttpDavranis -eq 'kapanis_yok' -and $Uri -like '*kapanis_durdur') { throw "sahte: 405 Method Not Allowed" }
    if ($script:HttpDavranis -eq 'kapanis_yavas' -and $Uri -like '*kapanis_durdur') { [System.Threading.Thread]::Sleep(2300); throw "sahte: zaman asimi" }
    $port = ([uri]$Uri).Port
    if ($script:YabanciPortlar.ContainsKey($port)) { return $script:YabanciPortlar[$port] }
    # O-13.1 (1-H): GERÇEK `_emergency_stop_all` yanıtının şekli — status + confirmed + stmStopped + mqttResults.
    [pscustomobject]@{ status = 'success'; confirmed = $true; stmStopped = $true; mqttResults = @() }
}
function Invoke-WebRequest { [CmdletBinding()] param([Parameter(ValueFromRemainingArguments = $true)]$R) K "HTTP-IWR"; throw "sahte: IWR kullanilmamali" }
function Get-Service {
    [CmdletBinding()] param([string]$Name)
    if (-not $script:Servis.ContainsKey($Name)) { K ("GS " + $Name + " YOK"); return }
    if ($script:Servis[$Name] -eq 'StopPending' -and $Bekleme -gt 0) {
        if ($script:Kalan[$Name] -gt 0) { $script:Kalan[$Name]-- } else { $script:Servis[$Name] = 'Stopped' }
    }
    K ("GS " + $Name + " " + $script:Servis[$Name])
    [pscustomobject]@{ Name = $Name; Status = $script:Servis[$Name] }
}
$golgeler = 'sc.exe','sc','cmdkey','cmdkey.exe','schtasks','schtasks.exe','nssm','nssm.exe','icacls','icacls.exe','Stop-Service','Remove-Item','Stop-Process','Get-Process','Start-Sleep','Get-Service','Get-CimInstance','Set-Location','Invoke-RestMethod','Invoke-WebRequest','Remove-NetFirewallRule'
foreach ($ad in $golgeler) {
    $c = Get-Command $ad -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $c -or $c.CommandType -ne 'Function') { [Console]::Out.WriteLine("APARAT_HATASI golgelenemedi: $ad"); exit 3 }
}
& sc.exe query KANARYA; & cmdkey /list:KANARYA
if ($script:Kayit.Count -ne 2) { [Console]::Out.WriteLine("APARAT_HATASI kanarya kaydedilmedi"); exit 3 }
$script:Kayit.Clear()

# ── 1b) İZİN LİSTESİ (1-B inceleme i5): yüklenen gerçek koddaki HER komut ya gölge, ya kayıtçı, ya yüklenen
# fonksiyon, ya da salt-okur yerleşik olmalı. Gölge listesi bir YASAK listesi gibi çalışıyordu: fonksiyona
# `taskkill.exe`, tam yollu `sc.exe` ya da `[Diagnostics.Process]::…Kill()` eklense test GERÇEK süreçleri
# öldürürdü. Denetim KOŞTURMADAN ÖNCE yapılır; ihlalde hiçbir şey çağrılmadan çıkılır (çıkış 3).
$kayitcilar = 'Write-PemfLog','Remove-PemfCredentials','Remove-PemfSystemCredentials','Remove-PemfTasks','Remove-PemfFirewall','Remove-PemfEnv','Remove-PemfRegistry','Get-PemfProfileRoots','Get-PemfFootprint','Log','Invoke-PemfTeardown','Test-PemfPortAcik','Get-PemfMakineDisiYedekHedefleri','Write-PemfMakineDisiYedekRaporu'
$yuklenenler = 'Test-PemfScope','Assert-PemfRemoved','Remove-PemfPaths','Stop-PemfProcessesAndServices','Invoke-PemfTeardown','Stop-AppProcs','Send-PemfAcilDurdur','Get-PemfBackendPortAdaylari','Invoke-PemfAcilDurdurIstegi','Get-PemfProfilEnvDosyasi','Read-PemfProfilEnv'
$salt_okur = 'Test-Path','Join-Path','Split-Path','Sort-Object','ForEach-Object','Where-Object','Select-Object','Get-Content','ConvertTo-Json','Get-Date'
$izinli = @($golgeler) + $kayitcilar + $yuklenenler + $salt_okur
$izinli_degisken = 'NssmExe','teardownScript'
function Denetle($agac, [string]$ne) {
    foreach ($c in $agac.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)) {
        $ad = $c.GetCommandName()
        if ($ad) {
            if ($izinli -notcontains $ad) { [Console]::Out.WriteLine("APARAT_HATASI izin listesinde olmayan komut ($ne): $ad"); exit 3 }
        } else {
            $ilk = $c.CommandElements[0]
            if (-not ($ilk -is [System.Management.Automation.Language.VariableExpressionAst] -and $izinli_degisken -contains $ilk.VariablePath.UserPath)) {
                [Console]::Out.WriteLine("APARAT_HATASI dinamik komut ($ne): " + $ilk.Extent.Text); exit 3
            }
        }
    }
    foreach ($m in $agac.FindAll({ param($n) $n -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true)) {
        if ($m.Member.Extent.Text -match '^(Kill|Delete|Terminate|CredDelete|SetEnvironmentVariable|Remove|RemoveAll|Move|Stop|Start)$') {
            [Console]::Out.WriteLine("APARAT_HATASI tehlikeli uye cagrisi ($ne): " + $m.Extent.Text); exit 3
        }
        # 1-F inceleme: gölgelenen `Invoke-RestMethod`'u atlayan .NET AĞ çağrısı (D1.92 modüle TcpClient sondası getirdi).
        if ($m.Member.Extent.Text -match '^(Connect|ConnectAsync|BeginConnect|GetAsync|PostAsync|PutAsync|SendAsync|GetStringAsync|UploadString|UploadData|DownloadString|DownloadData|DownloadFile|OpenRead|OpenWrite|GetResponse|GetRequestStream)$') {
            [Console]::Out.WriteLine("APARAT_HATASI ag uye cagrisi ($ne): " + $m.Extent.Text); exit 3
        }
    }
    foreach ($t in $agac.FindAll({ param($n) $n -is [System.Management.Automation.Language.TypeExpressionAst] -or $n -is [System.Management.Automation.Language.TypeConstraintAst] }, $true)) {
        if ($t.TypeName.FullName -match '^(System\.)?Net\.') {
            [Console]::Out.WriteLine("APARAT_HATASI ag tipi ($ne): " + $t.Extent.Text); exit 3
        }
    }
}

# ── 2) GERÇEK fonksiyonlar YALNIZ izin listesinden, AST'den (dosya dot-source EDİLMEZ) ──
function Yukle([string]$Dosya, [string[]]$Adlar, [switch]$Varsa) {
    $t = $null; $e = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($Dosya, [ref]$t, [ref]$e)
    if ($e) { throw "parse hatasi: $Dosya" }
    foreach ($ad in $Adlar) {
        $f = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $ad }, $true) | Select-Object -First 1
        if (-not $f -and $Varsa) { K ("YUKLENMEDI " + $ad); continue }
        if (-not $f) { throw "fonksiyon yok: $ad" }
        Denetle $f $ad
        . ([ScriptBlock]::Create($f.Extent.Text))
    }
}
# 3) KAYITÇILAR (gerçekleri ASLA yüklenmez) + sahte footprint/profil kökü
function Write-PemfLog($msg, $color = 'Gray') { K ("LOG " + $msg) }
function Remove-PemfCredentials { param([string[]]$TargetNames, [switch]$DryRun) K ("KIMLIK_KULLANICI dry=" + [bool]$DryRun + " n=" + @($TargetNames).Count) }
function Remove-PemfSystemCredentials { param([string[]]$TargetNames, [switch]$DryRun) K ("KIMLIK_SYSTEM dry=" + [bool]$DryRun + " n=" + @($TargetNames).Count) }
function Remove-PemfTasks { param($Tasks, [switch]$DryRun) K "GOREV" }
function Remove-PemfFirewall { param($Rx, [switch]$DryRun) K "FIREWALL" }
function Remove-PemfEnv { param($Rx, [switch]$DryRun) K "ENV" }
function Remove-PemfRegistry { param($Registry, $Scope, [switch]$DryRun) K "REGISTRY" }
# D2.E04: makine dışı yedek kayıtları (gerçek registry/ortam okur) burada kayıtçı — davranışı kendi gölge kapısı ölçer.
function Get-PemfMakineDisiYedekHedefleri { param($Footprint) K "YEDEK_HEDEF_OKU"; @() }
function Write-PemfMakineDisiYedekRaporu { param($Hedefler) K ("YEDEK_RAPOR n=" + @($Hedefler).Count) }
function Get-PemfProfileRoots { @(Join-Path $Kok 'profil') }
function Test-PemfPortAcik([int]$Port) { K ("PROBE " + $Port); return ($script:AcikPortlar -contains $Port) }
$estop_islevleri = @('Send-PemfAcilDurdur', 'Get-PemfBackendPortAdaylari', 'Invoke-PemfAcilDurdurIstegi')

$sonuc = [ordered]@{ senaryo = $Senaryo }
switch -Wildcard ($Senaryo) {
    'yollar*' {
        . Yukle $Teardown @('Test-PemfScope', 'Assert-PemfRemoved', 'Remove-PemfPaths')
        $kvkk = Join-Path $Kok 'hasta_verisi'; $normal = Join-Path $Kok 'gecici_veri'
        New-Item -ItemType Directory -Force $kvkk, $normal | Out-Null
        $fp = [pscustomobject]@{ Paths = @(
            [pscustomobject]@{ Kind = 'Abs'; Path = $kvkk; Kvkk = $true; Owner = 'backend' },
            [pscustomobject]@{ Kind = 'Abs'; Path = $normal; Kvkk = $false; Owner = 'backend' }) }
        $script:PemfFailed = @()
        if ($Senaryo -eq 'yollar_hasta_dahil') { Remove-PemfPaths -Footprint $fp -Scope backend -IncludePatientData }
        else { Remove-PemfPaths -Footprint $fp -Scope backend }
        $sonuc.kvkk = $kvkk; $sonuc.normal = $normal
    }
    'servis_sirasi' {
        . Yukle $Teardown @('Stop-PemfProcessesAndServices')
        . Yukle $Teardown $estop_islevleri -Varsa
        $script:Servis['mosquitto'] = 'Running'; $script:Servis['PemfBackend'] = 'Running'
        $script:PemfFailed = @()
        Stop-PemfProcessesAndServices -Services @('mosquitto', 'PemfBackend')
    }
    'estop_*' {
        # D1.92/D1.93: GERÇEK Stop-PemfProcessesAndServices + GERÇEK E-stop yardımcıları; ağ ve soket SAHTE.
        . Yukle $Teardown @('Stop-PemfProcessesAndServices')
        . Yukle $Teardown $estop_islevleri -Varsa
        $pd = Join-Path $Kok 'profil\AppData\Local\PEMF Vet Client'
        New-Item -ItemType Directory -Force $pd | Out-Null
        $portDosyasi = Join-Path $pd 'backend.port'
        switch ($Senaryo) {
            'estop_basari' { Set-Content -LiteralPath $portDosyasi -Value '48123'; $script:AcikPortlar = @(48123) }
            'estop_hata' { Set-Content -LiteralPath $portDosyasi -Value '48123'; $script:AcikPortlar = @(48123); $script:HttpDavranis = 'hata' }
            'estop_zaman' { Set-Content -LiteralPath $portDosyasi -Value '48123'; $script:AcikPortlar = @(48123); $script:HttpDavranis = 'zaman' }
            'estop_kapanis_yok' { Set-Content -LiteralPath $portDosyasi -Value '48123'; $script:AcikPortlar = @(48123); $script:HttpDavranis = 'kapanis_yok' }
            'estop_kapanis_yavas' { Set-Content -LiteralPath $portDosyasi -Value '48123'; $script:AcikPortlar = @(48123); $script:HttpDavranis = 'kapanis_yavas' }
            'estop_portyok' { }
            'estop_sira' { Set-Content -LiteralPath $portDosyasi -Value '48123'; $script:AcikPortlar = @(8001, 8002) }
            'estop_bozukdosya' { Set-Content -LiteralPath $portDosyasi -Value '8000; KANARYA'; $script:AcikPortlar = @(8000) }
            # O-7.1: backend.port YOK; 8000'de başka bir yerel servis 2xx döner, gerçek backend 8001'de.
            'estop_yabanci_html' { $script:AcikPortlar = @(8000, 8001); $script:YabanciPortlar = @{ 8000 = '<html><body>baska servis</body></html>' } }
            'estop_yabanci_json' { $script:AcikPortlar = @(8000, 8001); $script:YabanciPortlar = @{ 8000 = [pscustomobject]@{ status = 'ok'; servis = 'baska' } } }
            'estop_yabanci_hepsi' { $script:AcikPortlar = @(8000); $script:YabanciPortlar = @{ 8000 = [pscustomobject]@{ ok = $true } } }
            # O-13.1: yabancı servis PEMF'in `status` DEĞERİNİ döner — imzanın öteki alanları (stmStopped / mqttResults) ayrı ayrı eksik.
            'estop_yabanci_success' { $script:AcikPortlar = @(8000, 8001); $script:YabanciPortlar = @{ 8000 = [pscustomobject]@{ status = 'success' } } }
            'estop_yabanci_success_stm' { $script:AcikPortlar = @(8000, 8001); $script:YabanciPortlar = @{ 8000 = [pscustomobject]@{ status = 'success'; stmStopped = $true } } }
            'estop_yabanci_success_mqtt' { $script:AcikPortlar = @(8000, 8001); $script:YabanciPortlar = @{ 8000 = [pscustomobject]@{ status = 'partial'; mqttResults = @() } } }
        }
        $script:Servis['mosquitto'] = 'Running'; $script:Servis['PemfBackend'] = 'Running'
        $script:PemfFailed = @()
        Stop-PemfProcessesAndServices -Services @('mosquitto', 'PemfBackend')
    }
    'orkestrator*' {
        . Yukle $Teardown @('Test-PemfScope', 'Assert-PemfRemoved', 'Remove-PemfPaths', 'Invoke-PemfTeardown')
        function Get-PemfFootprint { [pscustomobject]@{ Services = @(); Tasks = @(); FirewallRx = 'YOK'; EnvRx = 'YOK'; Registry = @(); Paths = @(); Credentials = @('PEMF_SAHTE@PEMF_GUI') } }
        if ($Senaryo -eq 'orkestrator_dry_hasta') { [void](Invoke-PemfTeardown -Scope backend -DryRun -IncludePatientData) }
        else { [void](Invoke-PemfTeardown -Scope backend -DryRun) }
    }
    'nssm_blogu' {
        $t = $null; $e = $null
        $ast = [System.Management.Automation.Language.Parser]::ParseFile($Setup, [ref]$t, [ref]$e)
        if ($e) { throw "parse hatasi: $Setup" }
        $ifadeler = @($ast.EndBlock.Statements)
        $bas = -1; $son = -1
        for ($i = 0; $i -lt $ifadeler.Count; $i++) {
            $x = $ifadeler[$i].Extent.Text
            if ($bas -lt 0 -and $x -match '^&\s*\$NssmExe\s+set\s+\$ServiceBackend\s+AppDirectory\b') { $bas = $i }
            if ($x -match '^&\s*\$NssmExe\s+set\s+\$ServiceBackend\s+AppEnvironmentExtra\b') { $son = $i }
        }
        if ($bas -lt 0 -or $son -lt $bas) { throw "nssm blogu bulunamadi ($bas, $son)" }
        foreach ($x in $ifadeler[$bas..$son]) { Denetle $x 'nssm_blogu' }
        $metin = ($ifadeler[$bas..$son] | ForEach-Object { $_.Extent.Text }) -join "`n"
        New-Item -ItemType Directory -Force (Join-Path $Kok 'backend\server\scripts'), (Join-Path $Kok 'infra\deploy'), (Join-Path $Kok 'app') | Out-Null
        Copy-Item (Join-Path (Split-Path -Parent $Setup) '..\..\..\infra\deploy\device.env') (Join-Path $Kok 'infra\deploy\device.env')
        $blok = Join-Path $Kok 'backend\server\scripts\nssm_blogu.ps1'
        Set-Content -LiteralPath $blok -Value $metin -Encoding UTF8
        $NssmExe = 'nssm'; $ServiceBackend = 'PemfBackend'; $AppDir = Join-Path $Kok 'app'; $LogDir = Join-Path $Kok 'log'; $Mode = 'device'
        function Log { param($m, $c) }
        # Y44: profil dosyası bulma + ayrıştırma işlevleri (ön doğrulamayla ORTAK) AST'den, izin listesiyle.
        . Yukle $Setup @('Get-PemfProfilEnvDosyasi', 'Read-PemfProfilEnv')
        . $blok
    }
    'kaldirma_blogu*' {
        # setup_services.ps1 `if ($Uninstall) { … }` gövdesi AST'den; sondaki `exit 0` dışında AYNEN koşar.
        $t = $null; $e = $null
        $ast = [System.Management.Automation.Language.Parser]::ParseFile($Setup, [ref]$t, [ref]$e)
        if ($e) { throw "parse hatasi: $Setup" }
        $dal = @($ast.EndBlock.Statements | Where-Object { $_ -is [System.Management.Automation.Language.IfStatementAst] -and $_.Clauses[0].Item1.Extent.Text -eq '$Uninstall' })
        if ($dal.Count -ne 1) { throw "if (`$Uninstall) blogu $($dal.Count) kez" }
        $govde = @($dal[0].Clauses[0].Item2.Statements)
        if (-not ($govde[-1] -is [System.Management.Automation.Language.ExitStatementAst])) { throw "kaldirma blogu exit ile bitmiyor (yapi degismis)" }
        $govde = $govde[0..($govde.Count - 2)]
        foreach ($x in $govde) { Denetle $x 'kaldirma_blogu' }
        $AppDir = Join-Path $Kok 'app'
        New-Item -ItemType Directory -Force $AppDir | Out-Null
        if (Test-Path (Join-Path $AppDir 'pemf_teardown.ps1')) { throw "sahte AppDir'de teardown var — dot-source edilirdi" }
        if ($Senaryo -eq 'kaldirma_blogu_estop') {
            # Kayıtçı modül: yalnız iki işlev, gerçek dünyaya dokunmaz (gerçek E-stop yardımcısını estop_* senaryoları koşar).
            $stub = 'function Send-PemfAcilDurdur { K "ESTOP"; 1 }' + "`n" + 'function Invoke-PemfTeardown { param($Scope, [switch]$IncludePatientData) K "TEARDOWN"; $true }'
            Set-Content -LiteralPath (Join-Path $AppDir 'pemf_teardown.ps1') -Encoding UTF8 -Value $stub
        }
        Set-Content -LiteralPath (Join-Path (Get-Location) 'nssm') -Value '' # Test-Path $NssmExe → gölge `nssm`
        $NssmExe = 'nssm'; $ServiceBackend = 'PemfBackend'; $ServiceMosq = 'mosquitto'; $PurgeData = $false; $StagingMi = $false
        $script:Servis['PemfBackend'] = 'Running'; $script:Servis['mosquitto'] = 'Running'
        function Log { param($m, $c) K ("LOG " + $m) }
        function Invoke-PemfTeardown { param($Scope, [switch]$IncludePatientData) K "TEARDOWN"; $true }
        $blok = Join-Path $Kok 'kaldirma_blogu.ps1'
        Set-Content -LiteralPath $blok -Value (($govde | ForEach-Object { $_.Extent.Text }) -join "`n") -Encoding UTF8
        . $blok
    }
}
$sonuc.failed = @($script:PemfFailed | Where-Object { $_ })
$sonuc.kayit = @($script:Kayit)
$sonuc | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $Cikti -Encoding UTF8
exit 0
"""


def _kos(tmp_path: Path, senaryo: str, bekleme: int = 0, teardown: Path = TEARDOWN, beklenen_ret: bool = False):
    aparat = tmp_path / "aparat.ps1"
    aparat.write_text(_APARAT, encoding="utf-8-sig")
    cikti = tmp_path / "cikti.json"
    kok = tmp_path / "kok"
    kok.mkdir()
    r = subprocess.run(
        [
            _PWSH,
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(aparat),
            "-Teardown",
            str(teardown),
            "-Setup",
            str(SETUP),
            "-Kok",
            str(kok),
            "-Senaryo",
            senaryo,
            "-Cikti",
            str(cikti),
            "-Bekleme",
            str(bekleme),
        ],
        capture_output=True,
        timeout=120,
        cwd=str(tmp_path),
    )
    out = r.stdout.decode("utf-8", "replace") + r.stderr.decode("utf-8", "replace")
    if beklenen_ret:
        return {"rc": r.returncode, "cikti_var": cikti.exists(), "out": out}
    assert "APARAT_HATASI" not in out, f"aparat güvenli değil — hiçbir şey çağrılmadı: {out[-600:]}"
    assert r.returncode == 0 and cikti.exists(), f"aparat koşmadı (rc={r.returncode}): {out[-1200:]}"
    return json.loads(cikti.read_text(encoding="utf-8-sig"))


def _ilk(kayit: list[str], onek: str) -> int:
    return next((i for i, k in enumerate(kayit) if k.startswith(onek)), -1)

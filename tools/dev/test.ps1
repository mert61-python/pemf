<#
  test.ps1 — PEMF Vet testlerini CI ile AYNI bayraklarla koşar (C1 · istem 91 · PLAN-C §e). Bayraklar tools\ci\ci_contract.json'dan
  (`pytest_bayraklari`, `cargo_test`) — CI (tests.yml) ile tek kaynak; kapı tools\ci\tests\test_C1_portability_setup.py.

    .\tools\dev\test.ps1                 # = -Tam: pytest (bütün test kökleri) + jest (frontend\ui) + vitest (frontend\web) + cargo test (launcher)
    .\tools\dev\test.ps1 -Hizli          # CI hızlı kümesi (tools\ci\ci_quick_set.py — değişen dosyalara göre pytest alt kümesi)
    .\tools\dev\test.ps1 -Alan launcher  # alanın kendi pytest'leri (aşağıda $AlanKok) + launcher → cargo · frontend → jest + vitest · firmware → kart
                                         # yazılımı koşum takımını kullanan öteki testler
    .\tools\dev\test.ps1 -Kuru           # komutları YAZ, koşma
  Test, ölçtüğü kodun yanında durur (<alan>\tests); hedefsiz pytest = pyproject testpaths = bütün kökler (C10; tools\testkit\README.md).
  cargo adımı PROGRAMDATA'yı geçici dizine çevirir (testler gerçek C:\ProgramData\PEMF_System'e yazmasın).
  Çıkış: 0 hepsi yeşil · 1 en az bir adım kırmızı.
#>
[CmdletBinding()]
param(
    [switch]$Tam,
    [switch]$Hizli,
    [ValidateSet('backend', 'ai', 'tools', 'launcher', 'firmware', 'frontend')]
    [string]$Alan,
    [string]$Junit = 'pytest-junit.xml',
    [switch]$Kuru
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2
$Depo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Py = if ($env:PEMF_PYTHON) { $env:PEMF_PYTHON } else { Join-Path (Split-Path -Parent $Depo) 'python.exe' }
if (-not (Test-Path $Py) -and (Test-Path (Join-Path $Depo '.git') -PathType Leaf)) {
    $ust = Join-Path (Split-Path -Parent (Split-Path -Parent $Depo)) 'python.exe'   # worktree KÖK\is\<ad> (TK1)
    if (Test-Path $ust) { $Py = $ust }
}
$Ci = Get-Content (Join-Path $Depo 'tools\ci\ci_contract.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$PytestBayrak = @($Ci.pytest_bayraklari)
$CargoTest = @($Ci.cargo_test)
$env:PYTHONIOENCODING = 'utf-8'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$Kirmizi = New-Object System.Collections.ArrayList
# Alan → pytest kökleri (birleşimi pyproject testpaths; kapı tools\ci\tests\test_C10_test_layout.py)
$AlanKok = @{
    backend  = @('backend\server\tests')
    ai       = @('backend\ai\tests')
    tools    = @('tools\build\tests', 'tools\ci\tests', 'tools\dev\tests', 'tools\i18n\tests')
    launcher = @('launcher\tests')
    firmware = @('firmware\tests')
    frontend = @('frontend\ui\tests', 'frontend\web\tests')
}

function Kos([string]$Ad, [string]$Dizin, [string]$Exe, [string[]]$Argv) {
    Write-Host ""
    Write-Host ("== {0}: ({1}) {2} {3}" -f $Ad, $Dizin, $Exe, ($Argv -join ' ')) -ForegroundColor Cyan
    if ($Kuru) { return }
    $ErrorActionPreference = 'Continue'
    Push-Location (Join-Path $Depo $Dizin)
    try { & $Exe @Argv | Out-Host; $rc = $LASTEXITCODE } finally { Pop-Location }
    if ($rc -ne 0) { [void]$Kirmizi.Add("$Ad (çıkış $rc)") }
}

if (-not ($Hizli -or $Alan)) { $Tam = $true }
if (-not $Kuru -and -not (Test-Path $Py)) { Write-Host "[KIRMIZI] Python yok: $Py. EYLEM: .\tools\dev\setup.ps1" -ForegroundColor Red; exit 1 }

if ($Hizli) {
    $kume = Join-Path ([IO.Path]::GetTempPath()) ("pemf-hizli-kume-{0}.txt" -f $PID)
    $dal = (& git -C $Depo rev-parse --abbrev-ref HEAD) 2>$null
    Kos 'hızlı küme seçimi' '.' $Py @('tools\ci\ci_quick_set.py', 'kip', '--olay', 'push', '--dal', "$dal", '--kume-dosyasi', $kume)
    if ($Kuru -or (Test-Path $kume)) { Kos 'pytest (hızlı küme)' '.' $Py (@('-m', 'pytest', "@$kume") + $PytestBayrak + @("--junitxml=$Junit")) }
    else { Write-Host "  hızlı küme yok (tam kip seçildi) → tam pytest" -ForegroundColor Yellow; Kos 'pytest' '.' $Py (@('-m', 'pytest') + $PytestBayrak + @("--junitxml=$Junit")) }
    if (Test-Path $kume) { Remove-Item -LiteralPath $kume }
}
elseif ($Tam) {
    Kos 'pytest' '.' $Py (@('-m', 'pytest') + $PytestBayrak + @("--junitxml=$Junit"))
}
elseif ($Alan -ne 'firmware') {
    Kos "pytest ($Alan)" '.' $Py (@('-m', 'pytest') + $AlanKok[$Alan] + $PytestBayrak + @("--junitxml=$Junit"))
}
if ($Tam -or $Alan -eq 'frontend') {
    Kos 'jest (frontend\ui)' 'frontend\ui' 'npm' @('test', '--', '--coverage')      # frontend.yml ile aynı
    Kos 'vitest (frontend\web)' 'frontend\web' 'npm' @('test', '--', '--coverage')  # site.yml ile aynı
}
if ($Tam -or $Alan -eq 'launcher') {
    $eskiPd = $env:PROGRAMDATA
    $env:PROGRAMDATA = Join-Path ([IO.Path]::GetTempPath()) ("pemf-test-pd-{0}" -f $PID)
    try { Kos 'cargo test (launcher)' 'launcher' 'cargo' $CargoTest }
    finally {
        if (-not $Kuru -and (Test-Path $env:PROGRAMDATA)) { Remove-Item -Recurse -Force -LiteralPath $env:PROGRAMDATA }
        $env:PROGRAMDATA = $eskiPd
    }
}
if ($Alan -eq 'firmware') {
    $fw = Join-Path ([IO.Path]::GetTempPath()) ("pemf-fw-{0}.txt" -f $PID)
    Kos 'kart yazılımı test listesi' '.' $Py @('tools\ci\ci_quick_set.py', 'firmware-testleri', '--kume-dosyasi', $fw)
    Kos 'pytest (kart yazılımı)' '.' $Py (@('-m', 'pytest') + $AlanKok['firmware'] + @("@$fw") + $PytestBayrak + @("--junitxml=$Junit"))
    if (Test-Path $fw) { Remove-Item -LiteralPath $fw }
}
Write-Host ""
if ($Kuru) { Write-Host "KURU: komutlar yazıldı, koşulmadı" -ForegroundColor DarkGray; exit 0 }
if ($Kirmizi.Count) { Write-Host ("KIRMIZI: " + ($Kirmizi -join ' · ')) -ForegroundColor Red; exit 1 }
Write-Host "YEŞİL" -ForegroundColor Green
exit 0

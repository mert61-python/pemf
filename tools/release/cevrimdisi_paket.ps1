<#
  C1 (istem 91 · Y365 · Y366-3) — ÇEVRİMDIŞI KURULUM PAKETİ üreticisi.
  Mantık tools\release\cevrimdisi_paket.py'de (test edilebilir); bu betik yalnız KÖK Python'unu bulup çağırır.

  Kullanım (depo kökünden):
    .\tools\release\cevrimdisi_paket.ps1 -Cikti E:\PEMF-cevrimdisi                       # tam paket (Python + tekerlek + npm + cargo)
    .\tools\release\cevrimdisi_paket.ps1 -Cikti D:\paket -Parcala                        # + ≤ 1,9 GiB sürüm eki parçaları
    .\tools\release\cevrimdisi_paket.ps1 -Cikti D:\paket -YerelTekerlekler D:\pypi-disi  # PyPI'den kalkmış sürümler (python-surumu.json pypi_disi)
    .\tools\release\cevrimdisi_paket.ps1 -Dogrula E:\PEMF-cevrimdisi\<kilitsha8>         # SHA256SUMS denetimi
  Ağ: python.org · PyPI · download.pytorch.org · npm kayıt defteri · crates.io (YALNIZ okuma). Yükleme YAPMAZ.
#>
[CmdletBinding()]
param(
    [string]$Cikti,
    [string]$Onbellek,
    [string]$YerelTekerlekler,
    [switch]$NpmAtla,
    [switch]$CargoAtla,
    [switch]$Parcala,
    [string]$Dogrula
)
$ErrorActionPreference = 'Stop'
$Depo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Py = if ($env:PEMF_PYTHON) { $env:PEMF_PYTHON } else { Join-Path (Split-Path -Parent $Depo) 'python.exe' }
if (-not (Test-Path $Py)) {
    Write-Host "[HATA] Python yok: $Py. EYLEM: once depo kokunden .\kur.ps1 calistirin (ya da PEMF_PYTHON verin)." -ForegroundColor Red
    exit 1
}
$env:PYTHONIOENCODING = 'utf-8'
$betik = Join-Path $PSScriptRoot 'cevrimdisi_paket.py'
if ($Dogrula) {
    & $Py -I $betik dogrula $Dogrula
    exit $LASTEXITCODE
}
if (-not $Cikti) { Write-Host "[HATA] -Cikti <dizin> ya da -Dogrula <paket dizini> gerekli." -ForegroundColor Red; exit 2 }
$argv = @('uret', '--cikti', $Cikti, '--pip-python', $Py)
if ($Onbellek) { $argv += @('--onbellek', $Onbellek) }
if ($YerelTekerlekler) { $argv += @('--yerel-tekerlekler', $YerelTekerlekler) }
if ($NpmAtla) { $argv += '--npm-atla' }
if ($CargoAtla) { $argv += '--cargo-atla' }
if ($Parcala) { $argv += '--parcala' }
& $Py -I $betik @argv
exit $LASTEXITCODE

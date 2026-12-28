# =============================================================================
# PEMF - YAYIN MUTASYON KAPISI (istem 67 MT2 c / Y326). DIKKAT: YALNIZ ASCII (publish_release.ps1 ile ayni kural - PS 5.1).
# -----------------------------------------------------------------------------
# Guvenlik modullerinin (ACIL DURDUR, guvenlik sinirlari, surum uyumu, AI Pro durdurma) mutasyon skoru tabanin
# (tools/ci/mutasyon_tabani.json) ALTINDAYSA, sonuc yoksa / yarimsa, modulun kaynagi son kosudan beri degistiyse ya da son TAM
# kosu ayda birden eskiyse yayin DURUR (fail-closed). Kosucu depo disinda: DENETIM\araclar\mutasyon\kos.sh (her yayindan ONCE,
# Y30 suitinden SONRA). Cagiranlar: publish_release.ps1 + katmanli_yayin_hazirla.ps1 (CI kapisindan SONRA, kimlik / manifest
# adimindan ONCE). Elle: python tools\ci\mutasyon_kapisi.py
# -Sonuc / -Simdi YALNIZ testler icindir; yayin betikleri bunlari VERMEZ.
# Kapi: tools/ci/tests/test_MT2c_yayin_mutasyon_kapisi.py
# =============================================================================
param(
  [string]$Python = "",
  [string]$Sonuc = "",
  [string]$Simdi = ""
)
$ErrorActionPreference = 'Stop'
$kok = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not $Python) {
  $gomulu = Join-Path (Split-Path -Parent $kok) 'python.exe'   # bu deponun gomulu yorumlayicisi (kokun bir ustu)
  $Python = if (Test-Path -LiteralPath $gomulu) { $gomulu } else { 'python' }
}
$arg = @((Join-Path $kok 'tools\ci\mutasyon_kapisi.py'))
if ($Sonuc) { $arg += @('--sonuc', $Sonuc) }
if ($Simdi) { $arg += @('--simdi', $Simdi) }
$env:PYTHONIOENCODING = 'utf-8'
& $Python @arg
exit $LASTEXITCODE

# =============================================================================
# PEMF - YAYIN CI KAPISI (istem 66 CT2 a / Y326 katman 1). DIKKAT: YALNIZ ASCII (publish_release.ps1 ile ayni kural - PS 5.1).
# -----------------------------------------------------------------------------
# Aday ucun (HEAD ya da farki yalniz manifest / CHANGELOG olan atasi) GitHub TAM kosusunda GEREKLI islerin (tools/ci/ci_contract.json ->
# gerekli_isler) HEPSI yesil degilse, biri kosmadiysa / suruyorsa ya da calisma agaci kirliyse yayin DURUR (hata metni: hangi is +
# baglanti). Gece tam kosusu kirmiziysa UYARI. Durum okunamazsa (gh yok / oturum yok / ag) yine DURUR (fail-closed). Cagiranlar:
# publish_release.ps1 + layered_release_prep.ps1 (oteki kapilarla yan yana, kimlik / manifest adimindan ONCE); ayni soruyu
# make_manifest.py yayin dizinine yazarken kendisi de sorar (Y877). Yayindan once elle: python tools\ci\ci_state.py --dal <dal>
# -Dal: adayin GitHub'daki dal adi (yerel dal adi farkliysa) - yol suzgecli islerin son kosusu orada aranir.
# -ChecksJson / -GeceJson YALNIZ testler icindir (gh yaniti yerine dosya); yayin betikleri bunlari VERMEZ.
# Kapi: tools/ci/tests/test_CT2a_release_CI_gate.py
# =============================================================================
param(
  [string]$Python = "",
  [string]$Sha = "",
  [string]$Dal = "",
  [string]$ChecksJson = "",
  [string]$GeceJson = ""
)
$ErrorActionPreference = 'Stop'
$kok = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not $Python) {
  $gomulu = Join-Path (Split-Path -Parent $kok) 'python.exe'   # bu deponun gomulu yorumlayicisi (kokun bir ustu)
  $Python = if (Test-Path -LiteralPath $gomulu) { $gomulu } else { 'python' }
}
$arg = @((Join-Path $kok 'tools\ci\ci_state.py'))
if ($Sha) { $arg += @('--sha', $Sha) }
if ($Dal) { $arg += @('--dal', $Dal) }
if ($ChecksJson) { $arg += @('--checks-json', $ChecksJson) }
if ($GeceJson) { $arg += @('--gece-json', $GeceJson) }
$env:PYTHONIOENCODING = 'utf-8'
& $Python @arg
exit $LASTEXITCODE

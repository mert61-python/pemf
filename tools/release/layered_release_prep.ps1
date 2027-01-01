# =============================================================================
# PEMF — LAUNCHER KATMANLI YAYIN HAZIRLIĞI (Y30 · 4-A devri #4)
# -----------------------------------------------------------------------------
# Sahip kararı Y30: yayın öncesi zorunlu süit YAYIN BETİĞİNE BAĞLI zorunlu adımdır. D4.10 bunu `publish_release.ps1`'e
# (exe / mobil kanalı) bağladı; launcher KATMANLI yayını (`make_manifest.py` + elle GitHub release) betikli değildi → o
# hatta süit hiç koşmadan manifest üretilip yüklenebiliyordu. Bu betik o kanalın betikli girişidir:
#   (0) KAPILAR, yan yana (run_gates.ps1): yerel süit (Y30 / Y877) · aday ucun GitHub TAM koşusu (CT2 a / Y877) · mutasyon tabanı
#       (MT2 c) · kart tutarlılığı (OF1 f) · paket yol tabanı (C0) · çevrimdışı paket (C1). Biri geçmezse manifest YAZILMAZ, hepsinin
#       nedeni birlikte söylenir. Atlama anahtarı YOK.
#   (1) `tools/release/make_manifest.py <ManifestArgs>` → manifest (yayın dizinine yazarken GitHub'a kendisi de sorar). Düşerse DURUR.
# Yükleme (gh release …) bu betikte YOK — docs/BUILD.md §6 sırasıyla ELLE (Ö.4-Y1: yayın durdurulmuştur; bugün koşturulmaz).
# Kapı: tools/build/tests/test_layered_release_runs_Y30_suite_first_4A_hand4.py
#
# KULLANIM (depo kökünden ya da herhangi bir yerden):
#   pwsh -File tools\release\layered_release_prep.ps1 -ManifestArgs:"--dir,assets\release,--version,<sürüm>,--tag,client-app-v<sürüm>,--repo,mert61-python/pemf-update"
#   ⚠️ İki nokta (`-ManifestArgs:"…"`) ŞART: değer `--` ile başladığı için `pwsh -File` onu yeni bir parametre adı sanar.
# Denetim / sandbox kancaları (yayın makinesinde KULLANILMAZ): -PytestOnek, -Hedef (prerelease_suite.ps1'e aynen geçer).
# ⚠️ 4B-3.4: kancalar yerel süiti daraltır ya da TÜMDEN atlar (ölçüldü: no-op -PytestOnek ile hiç test koşmadan manifest yazıldı) →
# YALNIZ açık denetim bayrağıyla (PEMF_Y30_DENETIM_KANCASI=1) kabul edilir ve çıktı "DAR SUIT" diye damgalanır.
# =============================================================================
param(
  [Parameter(Mandatory = $true)][string[]]$ManifestArgs,
  [string]$Python = "",
  [string[]]$PytestOnek = @(),
  [string]$Hedef = ""   # boş = yerel kümenin TAMAMI (local_suite.py)
)
$ErrorActionPreference = 'Stop'
$kok = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
# `pwsh -File … -X "a,b"` dizi sözdizimini çözmez, TEK dize verir → virgülden böl.
if ($ManifestArgs.Count -eq 1 -and $ManifestArgs[0] -like '*,*') { $ManifestArgs = @($ManifestArgs[0] -split ',') }
if (-not $Python) {
  $gomulu = Join-Path (Split-Path -Parent $kok) 'python.exe'   # bu deponun gömülü yorumlayıcısı (kökün bir üstü)
  $Python = if (Test-Path -LiteralPath $gomulu) { $gomulu } else { 'python' }
}

# --- 0) Y30: YAYIN ÖNCESİ ZORUNLU YEREL SÜİT ---
$kancaVar = ($PytestOnek.Count -gt 0) -or [bool]$Hedef
if ($kancaVar -and $env:PEMF_Y30_DENETIM_KANCASI -ne '1') {
  throw "Y30 denetim kancasi (-PytestOnek / -Hedef) yayinda KULLANILMAZ - zorunlu suit daraltilamaz, manifest YAZILMADI (yalniz denetim: PEMF_Y30_DENETIM_KANCASI=1)."
}
if ($kancaVar) { Write-Host "[KATMANLI-YAYIN] !!! DAR SUIT (denetim kancasi: Hedef=$Hedef) - bu manifest YAYINLANAMAZ !!!" }
. (Join-Path $PSScriptRoot 'run_gates.ps1')
$suitArg = @()
if ($Hedef) { $suitArg += @('-Hedef', $Hedef) }
if ($PytestOnek.Count -gt 0) { $suitArg += @('-PytestOnek', ($PytestOnek -join ',')) }
$kapilar = @(New-BetikKapisi -Ad 'yerel suit' -Betik (Join-Path $PSScriptRoot 'prerelease_suite.ps1') -Argumanlar $suitArg `
    -Hata 'Yayin oncesi yerel suit GECMEDI (cikis={0}) - manifest YAZILMADI, katmanli yayin DURDU (Y30).')

$deger = @{}
for ($i = 0; $i -lt $ManifestArgs.Count - 1; $i++) { $deger[$ManifestArgs[$i]] = $ManifestArgs[$i + 1] }
$kartPaket = if ($deger['--dir']) { $deger['--dir'] } else { 'assets\release' }
if (-not [IO.Path]::IsPathRooted($kartPaket)) { $kartPaket = Join-Path $kok $kartPaket }

if ($kancaVar) {
  # Denetim kancası kipinde (DAR SUIT — bu manifest zaten YAYINLANAMAZ) öteki kapılar atlanır ve damgalanır.
  foreach ($ad in 'CI', 'MUTASYON', 'KART', 'PAKET YOL TABANI', 'CEVRIMDISI PAKET') {
    Write-Host "[KATMANLI-YAYIN] !!! $ad KAPISI ATLANDI (denetim kancasi) - bu manifest YAYINLANAMAZ !!!"
  }
} else {
  # CT2 a (Y326 katman 1) / Y877: aday ucun GitHub TAM koşusu — GEREKLİ işler (tools/ci/ci_contract.json) yeşil değilse / koşmadıysa DUR.
  $ciArg = @('-Python', $Python)
  if ($deger['--dal']) { $ciArg += @('-Dal', $deger['--dal']) }
  $kapilar += New-BetikKapisi -Ad 'GitHub tam kosusu' -Betik (Join-Path $PSScriptRoot 'release_ci_gate.ps1') -Argumanlar $ciArg `
    -Hata 'Aday ucun GitHub TAM kosusu yesil degil (cikis={0}) - manifest YAZILMADI, katmanli yayin DURDU (CT2 a).'

  # MT2 c (istem 67 / Y326): güvenlik modüllerinin MUTASYON skoru tabanın altındaysa / sonuç yok, yarım ya da bayatsa DUR.
  # Taban tools/ci/mutation_base.json · koşu DENETIM\araclar\mutasyon\kos.sh · kapı tools/ci/tests/test_MT2c_release_mutation_gate.py.
  $kapilar += New-BetikKapisi -Ad 'mutasyon' -Betik (Join-Path $PSScriptRoot 'release_mutation.ps1') -Argumanlar @('-Python', $Python) `
    -Hata 'Guvenlik modullerinin mutasyon skoru tabanin altinda ya da sonuc yok / bayat (cikis={0}) - manifest YAZILMADI, katmanli yayin DURDU (MT2 c).'

  # OF1 f (istem 64 · Y322 · Y80 · Y321): KART TUTARLILIĞI — kuralın yayınlanan istemci için istediği en düşük kart sürümü ≤
  # `firmware.stm32` sürümü (değilse sahadaki her makine istemciyi GERİ ALIR, Y16) · girdi pin / sha / banner · base-deps'te paketteki
  # yakıcı. Ağ YOK.
  $kapilar += @{ Ad = 'kart tutarliligi'; Program = $Python
    Argumanlar = @('-X', 'utf8', (Join-Path $PSScriptRoot 'board_consistency_gate.py'), '--istemci', "$($deger['--version'])", '--paket-dizini', $kartPaket)
    Hata = 'Kart tutarlilik kapisi GECMEDI (cikis={0}; bulgu yukarida) - manifest YAZILMADI, katmanli yayin DURDU (OF1 f / Y322).' }

  # C0 (istem 91 · Y364 · PLAN-C §b C0-1): PAKET YOL TABANI — base-app / base-deps yol listeleri + model zip tarifleri + başlatıcı
  # sözleşmesi `tools/ci/package_path_base.json` ile BİREBİR (fark yalnız izin listesiyle). Kaynak taşıması paketin İÇİNİ sessizce
  # değiştirmesin: düşen kaynak, kayan hedef, deps'e geçen app dosyası (sahada her yayında ~1,49 GB).
  # Kapı: tools/ci/tests/test_C0_package_path_base_exact.py
  $kapilar += @{ Ad = 'paket yol tabani'; Program = $Python
    Argumanlar = @('-X', 'utf8', (Join-Path $kok 'tools\ci\package_path_base.py'), 'denetle', '--paket-dizini', $kartPaket)
    Hata = 'Paket yol tabani BIREBIR degil (cikis={0}; fark yukarida) - manifest YAZILMADI, katmanli yayin DURDU (C0).' }

  # C1 (istem 91 · Y365 · PLAN-C §e): ÇEVRİMDIŞI PAKET BAYAT DEĞİL — güncel kilitsha8'in (Python + npm + cargo kilitleri) geliştirici
  # çevrimdışı kurulum paketi SSD'de ya da özel depo sürüm ekinde (cevrimdisi-<kilitsha8>) olmalı; kilit değişip paket yeniden
  # üretilmediyse internetsiz kurulum setup.ps1'de "BAYAT" der. Kapı: tools/ci/tests/test_C1_portability_pack_gate.py
  $kapilar += @{ Ad = 'cevrimdisi paket'; Program = $Python
    Argumanlar = @('-X', 'utf8', (Join-Path $kok 'tools\ci\offline_package_gate.py'), '--kip', 'yayin')
    Hata = 'Cevrimdisi kurulum paketi BAYAT (cikis={0}; EYLEM yukarida) - manifest YAZILMADI, katmanli yayin DURDU (C1).' }
}
Invoke-KapilarYanYana -Kapilar $kapilar -Dizin (Get-Location).Path

# --- 1) MANIFEST ---
Write-Host "[KATMANLI-YAYIN] kapilar GECTI -> manifest uretiliyor: make_manifest.py $($ManifestArgs -join ' ')"
& $Python (Join-Path $kok 'tools\release\make_manifest.py') @ManifestArgs
if ($LASTEXITCODE -ne 0) { throw "make_manifest.py DUSTU (cikis=$LASTEXITCODE) - manifest YAZILMADI." }
Write-Host "[KATMANLI-YAYIN] manifest yazildi. Yukleme (GitHub release) ELLE ve SIRAYLA: docs/BUILD.md bolum 6."

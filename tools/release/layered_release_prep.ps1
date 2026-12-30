# =============================================================================
# PEMF — LAUNCHER KATMANLI YAYIN HAZIRLIĞI (Y30 · 4-A devri #4)
# -----------------------------------------------------------------------------
# Sahip kararı Y30: yayın öncesi zorunlu tam süit YAYIN BETİĞİNE BAĞLI zorunlu adımdır. D4.10 bunu `publish_release.ps1`'e
# (exe / mobil kanalı) bağladı; launcher KATMANLI yayını (`make_manifest.py` + elle GitHub release) betikli değildi → o
# hatta süit hiç koşmadan manifest üretilip yüklenebiliyordu. Bu betik o kanalın betikli girişidir:
#   (0) `prerelease_suite.ps1` (ZORUNLU kip) → geçmezse manifest YAZILMAZ, DURUR. Atlama anahtarı YOK.
#   (1) `tools/release/make_manifest.py <ManifestArgs>` → manifest. Düşerse DURUR.
# Yükleme (gh release …) bu betikte YOK — docs/BUILD.md §6 sırasıyla ELLE (Ö.4-Y1: yayın durdurulmuştur; bugün koşturulmaz).
# Kapı: tools/build/tests/test_layered_release_runs_Y30_suite_first_4A_hand4.py
#
# KULLANIM (depo kökünden ya da herhangi bir yerden):
#   pwsh -File tools\release\layered_release_prep.ps1 -ManifestArgs:"--dir,assets\release,--version,<sürüm>,--tag,client-app-v<sürüm>,--repo,mert61-python/pemf-update"
#   ⚠️ İki nokta (`-ManifestArgs:"…"`) ŞART: değer `--` ile başladığı için `pwsh -File` onu yeni bir parametre adı sanar.
# Denetim / sandbox kancaları (yayın makinesinde KULLANILMAZ): -PytestOnek, -Hedef (prerelease_suite.ps1'e aynen geçer).
# ⚠️ 4B-3.4: kancalar Y30'u daraltır ya da TÜMDEN atlar (ölçüldü: no-op -PytestOnek ile hiç test koşmadan manifest yazıldı) →
# YALNIZ açık denetim bayrağıyla (PEMF_Y30_DENETIM_KANCASI=1) kabul edilir ve çıktı "DAR SUIT" diye damgalanır.
# =============================================================================
param(
  [Parameter(Mandatory = $true)][string[]]$ManifestArgs,
  [string]$Python = "",
  [string[]]$PytestOnek = @(),
  [string]$Hedef = ""   # boş = süitin TAMAMI (pyproject testpaths)
)
$ErrorActionPreference = 'Stop'
$kok = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
# `pwsh -File … -X "a,b"` dizi sözdizimini çözmez, TEK dize verir → virgülden böl.
if ($ManifestArgs.Count -eq 1 -and $ManifestArgs[0] -like '*,*') { $ManifestArgs = @($ManifestArgs[0] -split ',') }
if (-not $Python) {
  $gomulu = Join-Path (Split-Path -Parent $kok) 'python.exe'   # bu deponun gömülü yorumlayıcısı (kökün bir üstü)
  $Python = if (Test-Path -LiteralPath $gomulu) { $gomulu } else { 'python' }
}

# --- 0) Y30: YAYIN ÖNCESİ ZORUNLU TAM SÜİT ---
$kancaVar = ($PytestOnek.Count -gt 0) -or [bool]$Hedef
if ($kancaVar -and $env:PEMF_Y30_DENETIM_KANCASI -ne '1') {
  throw "Y30 denetim kancasi (-PytestOnek / -Hedef) yayinda KULLANILMAZ - tam suit daraltilamaz, manifest YAZILMADI (yalniz denetim: PEMF_Y30_DENETIM_KANCASI=1)."
}
if ($kancaVar) { Write-Host "[KATMANLI-YAYIN] !!! DAR SUIT (denetim kancasi: Hedef=$Hedef) - bu manifest YAYINLANAMAZ !!!" }
# ⚠️ Adlandırılmış parametreler HASHTABLE ile geçirilir (dizi splat'ı "-Ad" dizesini KONUMSAL verir).
$y30 = @{ Hedef = $Hedef }
if ($PytestOnek.Count -gt 0) { $y30.PytestOnek = $PytestOnek }
& (Join-Path $PSScriptRoot 'prerelease_suite.ps1') @y30
if ($LASTEXITCODE -ne 0) {
  throw "Yayin oncesi tam suit GECMEDI (cikis=$LASTEXITCODE) - manifest YAZILMADI, katmanli yayin DURDU (Y30)."
}

# --- 0b) CT2 a (Y326 katman 1): uç commit'in GitHub CI'ı — GEREKLİ işler yeşil değilse / koşmadıysa DUR (tools/ci/ci_contract.json).
# Denetim kancası kipinde (DAR SUIT — bu manifest zaten YAYINLANAMAZ) ağa çıkılmaz: kapı atlanır ve damgalanır.
if ($kancaVar) {
  Write-Host "[KATMANLI-YAYIN] !!! CI KAPISI ATLANDI (denetim kancasi) - bu manifest YAYINLANAMAZ !!!"
} else {
  & (Join-Path $PSScriptRoot 'release_ci_gate.ps1') -Python $Python
  if ($LASTEXITCODE -ne 0) { throw "Uc commit'in GitHub CI'i yesil degil (cikis=$LASTEXITCODE) - manifest YAZILMADI, katmanli yayin DURDU (CT2 a)." }
}

# --- 0b2) MT2 c (istem 67 / Y326): guvenlik modullerinin MUTASYON skoru tabanin altindaysa / sonuc yok, yarim ya da bayatsa DUR.
# Taban tools/ci/mutation_base.json · kosu DENETIM\araclar\mutasyon\kos.sh · kapi tools/ci/tests/test_MT2c_release_mutation_gate.py.
# Denetim kancasi kipinde (DAR SUIT - bu manifest zaten YAYINLANAMAZ) atlanir ve damgalanir.
if ($kancaVar) {
  Write-Host "[KATMANLI-YAYIN] !!! MUTASYON KAPISI ATLANDI (denetim kancasi) - bu manifest YAYINLANAMAZ !!!"
} else {
  & (Join-Path $PSScriptRoot 'release_mutation.ps1') -Python $Python
  if ($LASTEXITCODE -ne 0) { throw "Guvenlik modullerinin mutasyon skoru tabanin altinda ya da sonuc yok / bayat (cikis=$LASTEXITCODE) - manifest YAZILMADI, katmanli yayin DURDU (MT2 c)." }
}

# --- 0c) istem 64 OF1 f (Y322 · Y80 · Y321): KART TUTARLILIĞI — kuralın yayınlanan istemci için istediği en düşük kart sürümü ≤
# `firmware.stm32` sürümü (değilse sahadaki her makine istemciyi GERİ ALIR, Y16) · girdi pin / sha / banner · base-deps'te paketteki
# yakıcı. Aynı ön denetim listesi (tools/ci/ci_contract.json `on_denetim`). Ağ YOK; denetim kancası kipinde CI kapısı gibi damgalanır.
$kartSurum = ''; $kartPaket = Join-Path $kok 'assets\release'
for ($i = 0; $i -lt $ManifestArgs.Count - 1; $i++) {
  if ($ManifestArgs[$i] -eq '--version') { $kartSurum = $ManifestArgs[$i + 1] }
  if ($ManifestArgs[$i] -eq '--dir') { $kartPaket = $ManifestArgs[$i + 1] }
}
if (-not [IO.Path]::IsPathRooted($kartPaket)) { $kartPaket = Join-Path $kok $kartPaket }
if ($kancaVar) {
  Write-Host "[KATMANLI-YAYIN] !!! KART KAPISI ATLANDI (denetim kancasi) - bu manifest YAYINLANAMAZ !!!"
} else {
  & $Python (Join-Path $PSScriptRoot 'board_consistency_gate.py') --istemci $kartSurum --paket-dizini $kartPaket
  if ($LASTEXITCODE -ne 0) { throw "Kart tutarlilik kapisi GECMEDI (cikis=$LASTEXITCODE; bulgu yukarida) - manifest YAZILMADI, katmanli yayin DURDU (OF1 f / Y322)." }
}

# --- 0d) C0 (istem 91 · Y364 · PLAN-C §b C0-1): PAKET YOL TABANI — base-app / base-deps yol listeleri + model zip tarifleri + başlatıcı
# sözleşmesi `tools/ci/package_path_base.json` ile BİREBİR (fark yalnız izin listesiyle). Kaynak taşıması paketin İÇİNİ sessizce
# değiştirmesin: düşen kaynak, kayan hedef, deps'e geçen app dosyası (sahada her yayında ~1,49 GB). Denetim kancası kipinde damgalanır.
# Kapı: tools/ci/tests/test_C0_package_path_base_exact.py
if ($kancaVar) {
  Write-Host "[KATMANLI-YAYIN] !!! PAKET YOL TABANI KAPISI ATLANDI (denetim kancasi) - bu manifest YAYINLANAMAZ !!!"
} else {
  & $Python (Join-Path $kok 'tools\ci\package_path_base.py') denetle --paket-dizini $kartPaket
  if ($LASTEXITCODE -ne 0) { throw "Paket yol tabani BIREBIR degil (cikis=$LASTEXITCODE; fark yukarida) - manifest YAZILMADI, katmanli yayin DURDU (C0)." }
}

# --- 0e) C1 (istem 91 · Y365 · PLAN-C §e): ÇEVRİMDIŞI PAKET BAYAT DEĞİL — güncel kilitsha8'in (Python + npm + cargo kilitleri) geliştirici
# çevrimdışı kurulum paketi SSD'de ya da özel depo sürüm ekinde (cevrimdisi-<kilitsha8>) olmalı; kilit değişip paket yeniden
# üretilmediyse internetsiz kurulum setup.ps1'de "BAYAT" der. Ürünü etkilemez ama yayın onu bekler. Kapı: tools/ci/tests/test_C1_portability_pack_gate.py
if ($kancaVar) {
  Write-Host "[KATMANLI-YAYIN] !!! CEVRIMDISI PAKET KAPISI ATLANDI (denetim kancasi) - bu manifest YAYINLANAMAZ !!!"
} else {
  & $Python (Join-Path $kok 'tools\ci\offline_package_gate.py') --kip yayin
  if ($LASTEXITCODE -ne 0) { throw "Cevrimdisi kurulum paketi BAYAT (cikis=$LASTEXITCODE; EYLEM yukarida) - manifest YAZILMADI, katmanli yayin DURDU (C1)." }
}

# --- 1) MANIFEST ---
Write-Host "[KATMANLI-YAYIN] Y30 GECTI -> manifest uretiliyor: make_manifest.py $($ManifestArgs -join ' ')"
& $Python (Join-Path $kok 'tools\release\make_manifest.py') @ManifestArgs
if ($LASTEXITCODE -ne 0) { throw "make_manifest.py DUSTU (cikis=$LASTEXITCODE) - manifest YAZILMADI." }
Write-Host "[KATMANLI-YAYIN] manifest yazildi. Yukleme (GitHub release) ELLE ve SIRAYLA: docs/BUILD.md bolum 6."

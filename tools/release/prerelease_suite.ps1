# =============================================================================
# PEMF — YAYIN ÖNCESİ ZORUNLU YEREL SÜİT (Y30 · D4.10 · Y877)
# -----------------------------------------------------------------------------
# Tam Python süiti GitHub'da koşar ve manifest onun yeşilini ister (Y877: tools/ci/ci_state.py ← make_manifest.py, release_ci_gate.ps1).
# Bu betik yalnız BU bilgisayarın koşabildiği kümeyi koşar: paket, kurucu (NSIS / Inno), güvenlik duvarı, kimlik kasası testleri ve
# GitHub'ın atladıkları (kurucu EXE, APK, base-deps.zip, sevk ağacı … isteyenler). Kümenin tek kaynağı: local_suite.py + local_suite.json.
# Yayın betiğine BAĞLI zorunlu adımdır (Y30): `publish_release.ps1` ve `layered_release_prep.ps1` öteki kapılarla yan yana koşturur
# (run_gates.ps1); çıkış kodu 0 değilse yayın DURUR.
#
# ZORUNLU kip: eksik eser atlamaya değil KIRMIZIYA döner.
#   PEMF_CAPRAZ_KAYNAK_ZORUNLU=1  → tools/testkit/src/pemf_testkit/cross.py atlamayı BAŞARISIZLIĞA çevirir
#   PEMF_GOLDEN_REQUIRED=1        → AI altın değer / CKD asgari girdi testleri atlanamaz
#   PEMF_YAYIN_MAKINESI=1         → yalnız yayın makinesinde bulunan esere bağlı test (Y sınıfı) atlayamaz
#   -rfEs                         → kırmızılar (FAILED/ERROR) ve kalan her atlama NEDENİYLE kısa özette listelenir
#                                   (⚠️ 4A-4.1: `-r` varsayılan `fE`'nin YERİNE geçer — yalnız `-rs` kırmızıları özetten SİLERDİ)
#
# KULLANIM (depo kökünden ya da herhangi bir yerden):
#   pwsh -File tools\release\prerelease_suite.ps1
# Denetim / sandbox kancaları (yayın makinesinde KULLANILMAZ):
#   -PytestOnek  pytest'i çağıran önek (varsayılan: <Python> -m pytest), ör. bekçili koşucu
#   -Hedef       test hedefi (varsayılan: boş = yerel kümenin TAMAMI)
# Çıkış: pytest'in çıkış kodu (0 = geçti; ≠0 = YAYIN DURUR). Küme kurulamazsa pytest hiç koşmaz, çıkış 2.
# Kapılar: tools/build/tests/test_prerelease_suite_Y30_D410.py · tools/build/tests/test_Y877_local_suite.py
#
# Y312 PARALEL: pytest-xdist KURULUYSA küme `-n <işçi> --dist loadgroup` ile koşar. İşçi = min(8, fiziksel çekirdek, ⌊RAM GB / 5⌋) —
#   PX ölçümü (20-11): 8 işçi RAM'i %99,5'e çıkardı → işçi başına ~5 GB bütçe (31 GB → 6 işçi). Bir dosyanın testleri AYNI işçide kendi
#   sırasıyla (tools/testkit/src/pemf_testkit/xdist_group.py), `xdist_group("seri")` işaretliler tek işçide. İşçi sayısı kümeyi
#   DARALTMAZ. xdist YOKSA küme SERİ koşar + UYARI satırı (yayın DURMAZ).
#   -Isci 0  → elle SERİ (paralelde ortam sorunu çıkarsa geri dönüş) · -Isci <n> → n işçi.
#   Kancalı (denetim) kip SERİ kalır: denetim koşucusunun bekçisi kendi sürecinde kurulur, xdist işçisine GEÇMEZ.
#   Kapı: tools/build/tests/test_prerelease_suite_parallel_Y312.py
# =============================================================================
param(
  [string]$Python = "",
  [string[]]$PytestOnek = @(),
  [string]$Hedef = "",
  [int]$Isci = -1
)
$ErrorActionPreference = 'Stop'
$kok = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
# `pwsh -File … -PytestOnek "a,-m,pytest"` dizi sözdizimini çözmez, TEK dize verir → virgülden böl.
if ($PytestOnek.Count -eq 1 -and $PytestOnek[0] -like '*,*') { $PytestOnek = @($PytestOnek[0] -split ',') }
if (-not $PytestOnek -or $PytestOnek.Count -eq 0) {
  if (-not $Python) {
    $gomulu = Join-Path (Split-Path -Parent $kok) 'python.exe'   # bu deponun gömülü yorumlayıcısı (kökün bir üstü)
    $Python = if (Test-Path -LiteralPath $gomulu) { $gomulu } else { 'python' }
  }
  $PytestOnek = @($Python, '-m', 'pytest')
}

# Y312: paralel argümanları (yalnız kancasız kip; xdist yoksa SERİ + uyarı — yayın DURMAZ).
$paralel = @()
if ($PSBoundParameters.ContainsKey('PytestOnek')) {
  Write-Host "[YAYIN-ONCESI] denetim kancasi: suit SERI (bekci xdist iscisine gecmez - Y312)."
} elseif ($Isci -eq 0) {
  Write-Host "[YAYIN-ONCESI] -Isci 0: suit SERI (elle secildi - Y312)."
} else {
  # stderr'siz yoklama: paket yoksa boş satır basar (5.1'de `2>$null` + Stop yerel komutu istisnaya çevirir). Çıktısız komutun sonucu
  # `[string]` dönüşümünde $null kalır → dize içine gömülür (her zaman dize).
  $xdistSurum = ''
  try {
    $xdistSurum = "$(& $PytestOnek[0] -c "import importlib.util as u; print(u.find_spec('xdist') and u.find_spec('execnet') and __import__('xdist').__version__ or '')")"
  } catch { $xdistSurum = '' }
  $xdistSurum = $xdistSurum.Trim()
  if (-not $xdistSurum) {
    Write-Host "[YAYIN-ONCESI] UYARI: pytest-xdist kurulu degil - suit SERI kosuyor (yavas; yayin DURMAZ). Kurulum: tools/python/pins/requirements-test.txt (Y312)."
  } else {
    $cekirdek = 0
    try { $cekirdek = [int]((Get-CimInstance Win32_Processor -ErrorAction Stop | Measure-Object -Property NumberOfCores -Sum).Sum) } catch { $cekirdek = 0 }
    if ($cekirdek -lt 1) { $cekirdek = [Math]::Max(1, [int][Math]::Floor([Environment]::ProcessorCount / 2)) }
    # Y312 (PX ölçümü): işçi başına ~5 GB RAM bütçesi (8 işçi guii'de %99,5 RAM). Okunamazsa tavan YOK (çekirdek sınırı kalır).
    $ramGb = 0
    try { $ramGb = [int][Math]::Floor((Get-CimInstance Win32_ComputerSystem -ErrorAction Stop).TotalPhysicalMemory / 1GB) } catch { $ramGb = 0 }
    $ramTavan = if ($ramGb -ge 1) { [Math]::Max(1, [int][Math]::Floor($ramGb / 5)) } else { 8 }
    if ($Isci -lt 0) { $Isci = [Math]::Min([Math]::Min(8, $cekirdek), $ramTavan) }
    $paralel = @('-n', "$Isci", '--dist', 'loadgroup')
    Write-Host "[YAYIN-ONCESI] paralel: pytest-xdist $xdistSurum - $Isci isci (fiziksel cekirdek $cekirdek, RAM $ramGb GB), --dist loadgroup (Y312)."
  }
}

$env:PEMF_CAPRAZ_KAYNAK_ZORUNLU = '1'
$env:PEMF_GOLDEN_REQUIRED = '1'
# CT1 c (istem 66 · Y324): YAYIN MAKINESI KIPI - `yalniz_yayin_makinesi` isaretli (Y sinifi: kurucu EXE, APK, base-deps.zip, sevk agaci,
# Tauri NSIS sablonu, gomulu derleme Python'u, TR tabani) test burada ATLARSA KIRMIZI; CI'da gerekceli atlar (tools/ci/ci_skipped_ledger.json).
# Yalniz derleme ciktisinda bulunan iki eser verilmemisse varsayilan yerinden verilir; yoksa ilgili Y testi KIRMIZI = once derleyin.
# Kapi: tools/ci/tests/test_CT1c_ci_skipped_ledger_gate.py
$env:PEMF_YAYIN_MAKINESI = '1'
if (-not $env:PEMF_SEVK_AGACI) {
  $sevkAgaci = Join-Path $kok 'PEMF_BUILD\dist\PEMF_Backend'
  if (Test-Path -LiteralPath $sevkAgaci) { $env:PEMF_SEVK_AGACI = $sevkAgaci }
}
# OF1c (Y347): gercek st-flash testi (Y) — yayin gunu `stlink_pack.py hazirla` depo disi assets\release\stlink'i hazirlar
if (-not $env:PEMF_STFLASH_GERCEK) {
  $stlinkDizini = Join-Path $kok 'assets\release\stlink'
  if (Test-Path -LiteralPath $stlinkDizini) { $env:PEMF_STFLASH_GERCEK = $stlinkDizini }
}
if (-not $env:PEMF_TAURI_NSIS_DIZINI) {
  $nsisSablon = Join-Path $kok 'launcher\target\release\nsis\x64'
  if (Test-Path -LiteralPath $nsisSablon) { $env:PEMF_TAURI_NSIS_DIZINI = $nsisSablon }
}

$komut = $PytestOnek[0]
$argumanlar = @()
if ($PytestOnek.Count -gt 1) { $argumanlar += $PytestOnek[1..($PytestOnek.Count - 1)] }
if ($Hedef) { $testler = @($Hedef) }
else {
  # Y877: yerel küme (ASCII, satır başına bir pytest hedefi). Kurulamazsa DUR: hedefsiz pytest bütün süiti koşardı, boş liste hiçbirini.
  $testler = @(& $komut (Join-Path $PSScriptRoot 'local_suite.py') | Where-Object { $_ })
  if ($LASTEXITCODE -ne 0 -or $testler.Count -eq 0) {
    Write-Host "[YAYIN-ONCESI] yerel kume KURULAMADI (neden yukarida) - YAYIN DURDU (Y877)."
    exit 2
  }
}
$argumanlar += @('-q', '-rfEs', '-p', 'no:cacheprovider') + $paralel

Write-Host "[YAYIN-ONCESI] yerel suit (ZORUNLU=1, GOLDEN_REQUIRED=1), $($testler.Count) hedef: $komut $($argumanlar -join ' ')"
# ⚠️ PSModulePath (ölçüldü, 4-A ZORUNLU koşusu 2026-10-10): pwsh 7 kendi modül dizinlerini süreç PSModulePath'ine ekler;
# pytest'in açtığı powershell.exe (5.1) bunu MİRAS alır, Microsoft.PowerShell.Security'nin 7 sürümünü yükleyemez ve
# "Get-Acl ... module could not be loaded" ile düşer → 9 ACL testi YALANCI KIRMIZI, Y30 her yayını durdururdu. (pwsh
# powershell.exe'yi DOĞRUDAN açınca yolu kendisi ayıklar; araya python girince ayıklama yok.) Süit süresince değişken
# KALDIRILIR — her kabuk kendi varsayılanını kurar — ve sonra AYNEN geri yüklenir (betik `&` ile çağrılır; publish'in
# kalanı etkilenmesin).
# ⚠️ S-4B.3 (4-A inc. A1 S4, ölçüldü 4-B): değişken SİLİNMEZ, BOŞ DİZEYE çekilir. Silinen değişkeni pwsh bir sonraki modül
# (oto)yüklemesinde KENDİ yollarıyla yeniden kurar → python → powershell.exe 5.1 yine düşer (sonda: silme = dokunmama = KIRMIZI,
# boş dize = YEŞİL). Bugün silme ile çağrı arasında otoyükleme yok; araya giren her cmdlet Y30'u sessizce bozardı. Boş dizede
# her kabuk kendi varsayılanını kurar. Kapı: tools/build/tests/test_prerelease_suite_PSMODULEPATH_autoload_robust_S4B3.py
$psModulYolu = $env:PSModulePath
$env:PSModulePath = ''
Push-Location -LiteralPath $kok
try {
  & $komut @argumanlar @testler
  $rc = $LASTEXITCODE
} finally {
  # Önceden YOKSA yine YOK bırak ('' kalmasın — SetEnvironmentVariable($null) değişkeni silmez, "" bırakır).
  if ($null -ne $psModulYolu) { $env:PSModulePath = $psModulYolu }
  else { Remove-Item -LiteralPath 'Env:PSModulePath' -ErrorAction SilentlyContinue }
  Pop-Location
}
if ($null -eq $rc) { $rc = 1 }
if ($rc -ne 0) {
  Write-Host "[YAYIN-ONCESI] YEREL SUIT GECMEDI (cikis=$rc) - YAYIN DURDU (Y30). Kirmizilari (FAILED/ERROR) ve atlama nedenlerini (SKIPPED) kisa ozette okuyun."
  exit $rc
}
Write-Host "[YAYIN-ONCESI] yerel suit GECTI (ZORUNLU kip)."
exit 0

# =============================================================================
# PEMF Vet Mobil — Android APK release build (guii'den tek komut).
# -----------------------------------------------------------------------------
# NEDEN kısa-dizin: Android CMake/ninja, obje dosyası yoluna KAYNAK yolunun
# tamamını gömer (<.cxx>\...\C_\<abs-source-path>\file.cpp.o) → yol ~2 katına
# çıkar. ninja Stat() ANSI Win32 API → 260 sınırını LongPathsEnabled ile bile
# AŞAMAZ. guii derin (58 char) → derleme patlar. Çözüm: kaynağı kısa köke
# (C:\pb, 5 char) AYNALA, orada derle, APK'yı guii'ye geri kopyala.
# KAYNAK guii'de KALIR; C:\pb yalnızca geçici build-scratch'tir.
#
# Kullanım (guii kökünden ya da herhangi bir yerden):
#   .\tools\build\build_apk.ps1                 # C:\pb'ye aynala + assembleRelease + APK'yı geri getir
#   .\tools\build\build_apk.ps1 -Clean          # scratch'i sıfırdan (tam yeniden kopyala)
#   .\tools\build\build_apk.ps1 -ShortDir C:\x  # farklı kısa kök
#   .\tools\build\build_apk.ps1 -RemoveScratch  # build sonrası C:\pb'yi sil (C: temiz kalsın; sonraki build yavaş)
# =============================================================================
param(
    # C1 (B §d-12): `PEMF_APK_KISA_DIZIN` ile değişir. Varsayılan C:\pb KALIR: amaç MAX_PATH (gradle / CMake derin node_modules
    # yolları) — KÖK\is\pb (~50 karakter) bu amacı bozar; C:\pb her Windows makinesinde vardır, kullanıcıya özel değildir.
    [string]$ShortDir = $(if ($env:PEMF_APK_KISA_DIZIN) { $env:PEMF_APK_KISA_DIZIN } else { "C:\pb" }),
    [switch]$Clean,
    [switch]$RemoveScratch
)
$ErrorActionPreference = "Stop"
function Info($m){ Write-Host "[apk] $m" -ForegroundColor Cyan }
function Die($m){ Write-Host "[apk] HATA: $m" -ForegroundColor Red; exit 1 }

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$GuiRoot   = Split-Path -Parent (Split-Path -Parent $ScriptDir)
$Pf        = Join-Path $GuiRoot "frontend/ui"
if (-not (Test-Path (Join-Path $Pf "android\gradlew.bat"))) { Die "frontend/ui\android\gradlew.bat yok: $Pf" }

# Gömülü değer kapısının yorumlayıcısı (adım 3b) — uzun derlemeden ÖNCE aranır. build_backend_exe.ps1 ile aynı sıra: PEMF_PYTHON > KÖK\python.exe
$PY = @($env:PEMF_PYTHON, (Join-Path (Split-Path -Parent $GuiRoot) "python.exe")) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $PY) { Die "Python bulunamadı (APK'nın gömülü değer kapısı için gerekli). EYLEM: PEMF_PYTHON verin ya da depo kökünden .\tools\dev\setup.ps1." }

# TEK KAYNAK: versions.json -> frontend/ui\app.json (version, versionCode, buildNumber).
# Aynalamadan ÖNCE çalışmalı, yoksa C:\pb'ye eski sürüm kopyalanır.
$SyncScript = Join-Path $ScriptDir "sync_versions.ps1"
if (Test-Path $SyncScript) {
    & $SyncScript
    if ($LASTEXITCODE -ne 0) { Die "Sürüm senkronizasyonu başarısız (versions.json)." }
} else {
    Write-Host "[apk] UYARI: sync_versions.ps1 yok; app.json olduğu gibi kullanılacak." -ForegroundColor Yellow
}

# ShortDir yeterince kısa mı (aksi halde anlamsız)
if ($ShortDir.Length -gt 12) { Write-Host "[apk] UYARI: kısa-dizin uzun ($ShortDir); MAX_PATH riski sürebilir." -ForegroundColor Yellow }

if ($Clean -and (Test-Path $ShortDir)) { Info "Scratch sıfırlanıyor: $ShortDir"; cmd /c rmdir /s /q "$ShortDir" 2>$null }

# --- 1. Kaynağı kısa köke AYNALA (robocopy /MIR). Regenere-edilebilir + >260 üreten dizinler HARİÇ:
#        .cxx (CMake obje ağacı — kısa kökte TAZE üretilmeli), .gradle (cache), .transforms (355-char dex),
#        build\intermediates\cxx. node_modules'ün ÖN-DERLENMİŞ 'build' JS'i KORUNUR (sadece .cxx/.transforms/.gradle atılır). ---
Info "Kaynak aynalanıyor: $Pf  ->  $ShortDir  (.cxx/.gradle/.transforms hariç)"
$rc = Start-Process robocopy -ArgumentList @(
    "`"$Pf`"", "`"$ShortDir`"", "/MIR", "/MT:16", "/NFL", "/NDL", "/NJH", "/NJS", "/R:1", "/W:1",
    "/XD", ".cxx", ".gradle", ".transforms", ".idea"
) -NoNewWindow -Wait -PassThru
# robocopy exit: <8 = başarı (0=değişiklik yok, 1=kopyalandı, vb.)
if ($rc.ExitCode -ge 8) { Die "robocopy başarısız (exit $($rc.ExitCode))" }
Info "Aynalama tamam (robocopy exit $($rc.ExitCode))."

# --- 1b. AYNA BÜTÜNLÜK DENETİMİ ---------------------------------------------
# robocopy "basarili" der ama KAYNAK kopyalama sirasinda degisiyorsa sonuc EKSIK kalir ve bunu
# rapor ETMEZ. Somut vaka: build_installer.ps1 / build_backend_exe.ps1 de frontend/ui'de
# `npm ci --legacy-peer-deps` calistirir -> node_modules SILINIP yeniden kurulur. O sirada baslayan
# APK aynalamasi yarim bir agac kopyalar; gradle ise 10 satirlik anlamsiz bir hatayla duser:
#   "settings.gradle line 3: Process 'command 'node'' finished with non-zero exit value 1"
# (gercek sebep: node_modules\react-native\package.json yok). Sessiz bozulmayi burada yakala.
Info "Ayna bütünlüğü doğrulanıyor..."
$mustExist = @(
    "node_modules\react-native\package.json",
    "node_modules\@react-native\gradle-plugin\package.json",
    "node_modules\expo\package.json",
    "android\gradlew.bat"
)
foreach ($rel in $mustExist) {
    if (-not (Test-Path (Join-Path $ShortDir $rel))) {
        Die ("Ayna EKSİK: $rel yok.`n" +
             "       En olası sebep: aynalama sırasında frontend/ui\node_modules başka bir build tarafından`n" +
             "       değiştiriliyordu (build_installer.ps1 / build_backend_exe.ps1 `npm ci` çalıştırır).`n" +
             "       O build BİTTİKTEN SONRA bu scripti tekrar çalıştırın (paralel ÇALIŞTIRMAYIN).")
    }
}
# Kaynak ile hedefteki react-native dosya sayisi kabaca tutmali (yarim kopya erken yakalanir).
$srcRn = @(Get-ChildItem (Join-Path $Pf "node_modules\react-native") -Recurse -File -ErrorAction SilentlyContinue).Count
$dstRn = @(Get-ChildItem (Join-Path $ShortDir "node_modules\react-native") -Recurse -File -ErrorAction SilentlyContinue).Count
if ($srcRn -gt 0 -and $dstRn -lt ($srcRn * 0.9)) {
    Die "Ayna EKSİK: react-native $dstRn/$srcRn dosya. Paralel bir build kaynağı değiştiriyor olabilir."
}
Info "Ayna bütünlüğü OK (react-native $dstRn dosya)."

# --- 2. Kısa kökte assembleRelease ---
$android = Join-Path $ShortDir "android"
$gw = Join-Path $android "gradlew.bat"
Info "assembleRelease çalıştırılıyor: $android"
Push-Location $android
try {
    & $gw --stop 2>&1 | Out-Null
    & $gw assembleRelease --console=plain
    $code = $LASTEXITCODE
} finally { Pop-Location }
if ($code -ne 0) { Die "gradle assembleRelease başarısız (exit $code)" }

$apk = Join-Path $android "app\build\outputs\apk\release\app-release.apk"
if (-not (Test-Path $apk)) { Die "APK üretilemedi: $apk" }

# --- 3. İMZA DENETİMİ (tedarik zinciri) — assets\release'e KOPYALAMADAN ÖNCE ---------------------------------
# build.gradle, release keystore yapılandırılmamışsa DEBUG anahtara düşer ve uyarı basar; ancak
# o uyari 2+ MB'lik gradle ciktisinin icinde kayboluyor. Debug keystore repoda commit'li ve
# parolasi Android'in EVRENSEL varsayilani ('android'/'androiddebugkey') oldugundan, bu anahtarla
# imzalanan bir APK'nin UZERINE ayni anahtarla imzalanmis SAHTE bir APK in-place kurulabilir ve
# uygulama verisini (SecureStore'daki cihaz X-API-Key'i + Supabase oturumu) DEVRALIR.
# 18K K5 · D3.25: denetim eskiden KOPYADAN SONRA koşuyordu ve yalnız 'hata'da duruyordu — debug imzalı APK (yalnız uyarı kutusu)
# ya da apksigner yokken (yalnız uyarı) APK yayın adlarıyla (site + OTA'nın indirdiği) assets\release'te çıkış 0 ile KALIYORDU.
# Artık gradle çıktısında doğrulanır; 'release' DIŞINDAKİ her sonuç (hata / debug / apksigner yok) → Die (çıkış 1), kopya YOK.
#
# YH D4 (D4B-INC §9 #10): `apksigner verify` HATASI (cikis kodu != 0: imzasiz / bozuk / sema uyusmaz APK) eskiden GORULMUYORDU —
# ciktida "CN=Android Debug" gecmeyince akis "release" dalina dusup bos DN uzerinde `.Trim()` cagiriyordu (anlamsiz hata ya da
# "Imza OK"). Karar artik saf fonksiyonda; birim testi onu AST'den cikarip sahte apksigner ile cagirir
# (tools/build/tests/test_YH_D4_apk_sign_exit_code.py). Cikis kodu ONCELIKLI: basarisiz dogrulama, ciktida ne yazarsa yazsin 'hata'dir.
function Test-ApkImzasi {
    param([string]$Apksigner, [string]$Apk)
    $cikti = & $Apksigner verify --print-certs $Apk 2>&1 | Out-String
    $kod = $LASTEXITCODE
    if ($kod -ne 0) { return @{ durum = 'hata'; cikis = $kod; cikti = $cikti } }
    if ($cikti -match "CN=Android Debug") { return @{ durum = 'debug'; cikis = 0; cikti = $cikti } }
    $dn = $cikti -split "`n" | Where-Object { $_ -match "certificate DN" } | Select-Object -First 1
    # "basarili" dedi ama sertifika satiri yok → dogrulanmis SAYILMAZ
    if (-not $dn) { return @{ durum = 'hata'; cikis = 0; cikti = $cikti } }
    return @{ durum = 'release'; cikis = 0; dn = $dn.Trim(); cikti = $cikti }
}

$apksigner = Get-ChildItem "$env:LOCALAPPDATA\Android\Sdk\build-tools\*\apksigner.bat" -ErrorAction SilentlyContinue |
             Sort-Object FullName | Select-Object -Last 1
if (-not $apksigner) {
    Die "apksigner bulunamadi (Android SDK build-tools) - imza DOGRULANAMADI; APK assets\release'e KOPYALANMADI. Android SDK build-tools'u kurun ve yeniden derleyin."
}
$imza = Test-ApkImzasi -Apksigner $apksigner.FullName -Apk $apk
if ($imza.durum -eq 'hata') {
    Write-Host $imza.cikti
    Die "APK imza dogrulamasi BASARISIZ (apksigner cikis=$($imza.cikis)) - APK assets\release'e KOPYALANMADI; YAYINLAMAYIN."
}
if ($imza.durum -eq 'debug') {
    Write-Host ""
    Write-Host "############################################################" -ForegroundColor Red
    Write-Host "#  DIKKAT: APK **DEBUG KEYSTORE** ILE IMZALANDI            #" -ForegroundColor Red
    Write-Host "#  Bu anahtar repoda commit'li ve parolasi herkeste ayni.  #" -ForegroundColor Red
    Write-Host "#  YAYINA CIKARMAYIN / SIDELOAD DAGITMAYIN.                #" -ForegroundColor Red
    Write-Host "#                                                          #" -ForegroundColor Red
    Write-Host "#  Cozum: frontend/ui\android\keystore.properties olusturun:        #" -ForegroundColor Yellow
    Write-Host "#    storeFile=C:\\yol\\pemf-release.p12                     #" -ForegroundColor Yellow
    Write-Host "#    storePassword=...  keyAlias=pemf  keyPassword=...     #" -ForegroundColor Yellow
    Write-Host "############################################################" -ForegroundColor Red
    Die "APK DEBUG keystore ile imzali - assets\release'e KOPYALANMADI. keystore.properties (ya da PEMF_KEYSTORE_FILE) ile yeniden derleyin."
}
Write-Host "[apk] Imza OK (release keystore): $($imza.dn)" -ForegroundColor Green

# --- 3b. GÖMÜLÜ DEĞER KAPISI (GK6 YENİ-A1): APK'nın içindeki sürüm, sürüm kodu, app.json ve sunucu adresi kaynakla aynı mı. Farklıysa kopya YOK. ---
& $PY (Join-Path $GuiRoot "tools\build\embedded_values_gate.py") apk --apk $apk
if ($LASTEXITCODE -ne 0) { Die "APK'ya gömülen değerler kaynakla aynı değil - assets\release'e KOPYALANMADI (tools\build\embedded_values_gate.py). -Clean ile yeniden derleyin." }

# --- 4. APK'yı guii\assets\release'e geri getir (YALNIZ imza ve gömülü değerler doğrulandıktan SONRA) ---
$destDir = Join-Path $GuiRoot "assets\release"
if (-not (Test-Path $destDir)) { New-Item -ItemType Directory -Path $destDir | Out-Null }
$dest = Join-Path $destDir "PEMF_Vet_Mobil.apk"
Copy-Item $apk $dest -Force

# --- 4b. SÜRÜMLÜ KOPYA (site bu adı bekler) ---------------------------------
# ⚠️ DENETİM 2026-08-23 (Y1): betik YALNIZ sürümsüz adı üretiyordu. Sürümsüz ad OTA/manifest
# içindir; SİTE adı sürümden TÜRETİR (`config.ts::androidAsset` → PEMF_Vet_Mobil-<sürüm>.apk).
# Sürümlü kopyayı "yayınlarken elle yap" adımına bırakmak iki kez 404'e yol açtı (2026-08-22'de
# APK, aynı gün EXE). Kopya artık DERLEMENİN parçası: elle atlanacak bir adım kalmıyor.
# Sürüm versions.json'dan okunur (tek kaynak; APK'nın kendi manifestiyle aynı olduğu
# `frontend/web/tests/test_site_download_asset_produced.py` tarafından ayrıca doğrulanır).
$surumler = Get-Content (Join-Path $GuiRoot "tools\version\versions.json") -Raw | ConvertFrom-Json
$mobilSurum = $surumler.mobile.name
if (-not $mobilSurum) { Die "versions.json icinde mobile.name yok — surumlu kopya uretilemez" }
$destSurumlu = Join-Path $destDir "PEMF_Vet_Mobil-$mobilSurum.apk"
Copy-Item $apk $destSurumlu -Force

$mb = [math]::Round((Get-Item $dest).Length/1MB,1)
Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "  APK HAZIR ($mb MB)" -ForegroundColor Green
Write-Host "  $dest" -ForegroundColor White
Write-Host "  $destSurumlu  (site bu adi indirir)" -ForegroundColor White
Write-Host "============================================" -ForegroundColor Green

if ($RemoveScratch) { Info "Scratch siliniyor (C: temiz): $ShortDir"; cmd /c rmdir /s /q "$ShortDir" 2>$null }
else { Info "Scratch korundu ($ShortDir) — sonraki build hızlı (incremental). Silmek için -RemoveScratch." }

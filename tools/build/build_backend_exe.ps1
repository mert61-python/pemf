# =============================================================================
# PEMF HEADLESS BACKEND — PyInstaller EXE build runner.  Faz 4.
# -----------------------------------------------------------------------------
# Mevcut, kanıtlanmış build ortamına (build_onedir_exe.ps1) uyumlu:
#   * Yorumlayıcı   : -Python > PEMF_PYTHON > embeddable (KÖK\python.exe — setup.ps1 kurar; FRESH venv KURMAZ, indirme YOK)
#   * İzolasyon     : PYTHONNOUSERSITE=1 + PYTHONPATH=""  (Conda/Roaming sızıntısı yok)
#   * Çıktı yolu    : guii\PEMF_BUILD (VARSAYILAN, tek-yer + taşınabilir).
#                     En uzun yol ~238<260 + LongPathsEnabled=1. Derin hedefte
#                     MAX_PATH riski olursa: -BuildRoot C:\PEMF_BUILD (kısa) ile override.
#   * Guard         : önce check_headless_imports.py (KIRMIZI ise build YOK)
#
# Kullanım:
#   .\tools\build\build_backend_exe.ps1                 # embeddable otomatik, çıktı guii\PEMF_BUILD
#   .\tools\build\build_backend_exe.ps1 -Python "...\python.exe"
#   .\tools\build\build_backend_exe.ps1 -BuildRoot C:\PEMF_BUILD   # MAX_PATH kaçışı (derin/uzun hedef)
# Çıktı: <BuildRoot>\dist\PEMF_Backend\PEMF_Backend.exe  (varsayılan guii\PEMF_BUILD\...)
# =============================================================================
param(
    [string]$Python    = "",
    [string]$BuildRoot = "",
    [switch]$SkipGuard,
    [switch]$SkipWeb,
    # Kod korumasını (.pyd derleme) ATLA — YALNIZ hata ayıklama için.
    # make_base_zip.py korumasız paketi zaten REDDEDER, bu yüzden yayına sızamaz.
    [switch]$SkipProtect,
    # AI hazırlık kapısını ATLA (üretilen EXE'de her AI modülünün gerçekten import
    # edilebildiğini doğrular — saha bulgusu 2026-08-27). Yalnız acil durumda kullanın:
    # kapı kapalıyken ölü-doğmuş bir modül yayına çıkabilir.
    [switch]$SkipAiGate
)
$ErrorActionPreference = "Stop"
function Info($m) { Write-Host "[build] $m" -ForegroundColor Cyan }
function Warn($m) { Write-Host "[build] UYARI: $m" -ForegroundColor Yellow }
function Die($m)  { Write-Host "[build] HATA: $m" -ForegroundColor Red; exit 1 }
# YH D5 · S-YH.9: AI kapısının portu — işletim sisteminin verdiği BOŞ loopback portu. Sahip / kurulu uygulama portları
# (8000 / 8100 / 1883 / 5173 / 8177 / 8200) asla seçilmez. Kapı: backend/server/tests/test_YH_D5_build_AI_gate_loopback_free_port.py
function Get-BosLoopbackPortu {
    $yasak = @(8000, 8100, 1883, 5173, 8177, 8200)
    foreach ($deneme in 1..20) {
        $dinleyici = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
        $dinleyici.Start()
        try { $port = $dinleyici.LocalEndpoint.Port } finally { $dinleyici.Stop() }
        if ($yasak -notcontains $port) { return $port }
    }
    Die "AI kapısı için boş loopback portu bulunamadı (20 deneme)."
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$GuiRoot   = Split-Path -Parent (Split-Path -Parent $ScriptDir)
$EmbRoot   = Split-Path -Parent $GuiRoot     # embeddable python kökü (guii'nin üstü)

# --- Çıktı kökü: boşsa guii\PEMF_BUILD (tek-yer + taşınabilir). Derin hedefte -BuildRoot ile kısa yol verilebilir. ---
if (-not $BuildRoot) { $BuildRoot = Join-Path $GuiRoot "PEMF_BUILD" }
Info "Build kökü: $BuildRoot"

# --- 0) Sürüm senkronu (2. tur denetimi [5.4], 2026-08-20): versions.json → VERSION +
#     docs/version_info.txt. Bu çağrı OLMADAN spec'in EXE'ye gömdüğü dosya-özellikleri sürümü
#     DONUYORDU (üç yayın boyunca 1.9.14 kaldı — yalnız kapalı Inno kanalı yeniliyordu).
#     build_installer.ps1:104 / build_apk.ps1:33 ile aynı desen. ---
$SyncScript = Join-Path $GuiRoot "tools\build\sync_versions.ps1"
if (Test-Path $SyncScript) {
    & $SyncScript
    if ($LASTEXITCODE -ne 0) { Die "Surum senkronizasyonu basarisiz (versions.json)." }
} else {
    Warn "sync_versions.ps1 yok; VERSION/version_info.txt oldugu gibi kullanilacak."
}

# --- 1. Yorumlayıcı seç: -Python > PEMF_PYTHON > embeddable (KÖK\python.exe, Y355) ---
# C1 (B §d-7..9): `myenv` adayları ÖLÜYDÜ (myenv 2026-08-01'de silindi) — kaldırıldı. Sessiz düşüş yok: hiçbiri yoksa EYLEM'le durur.
$cands = @()
if ($Python) { $cands += $Python }
if ($env:PEMF_PYTHON) { $cands += $env:PEMF_PYTHON }
$cands += (Join-Path $EmbRoot "python.exe")          # embeddable
$PY = $cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $PY) { Die "Build için Python bulunamadı ($EmbRoot\python.exe). EYLEM: depo kökünden .\tools\dev\setup.ps1 ya da -Python / PEMF_PYTHON verin." }
Info "Yorumlayıcı: $PY"
& $PY --version

# --- 2. İzolasyon (build_onedir_exe.ps1 ile aynı) ---
$env:PYTHONNOUSERSITE = "1"
$env:PYTHONPATH       = ""
# ⚠️ PAKET BELİRLENİMCİLİĞİ (2026-08-21, ölçülerek bulundu). PyInstaller `base_library.zip`
# içindeki stdlib .pyc'lerini bu süreçte derler. Marshal, `frozenset` sabitlerini KÜMENİN
# YİNELEME SIRASINA göre yazar; o sıra da string hash'lerine, yani `PYTHONHASHSEED`e bağlıdır.
# Sonuç: her build'de `_collections_abc.pyc` AYNI BOYUTTA ama FARKLI baytlarda çıkıyordu →
# `base-deps.zip` sha'sı değişiyor → yayında hiçbir bağımlılık değişmediği hâlde
# HER KLİNİK 1,4 GB'ı yeniden indiriyordu (katmanlı paketin varlık sebebini yok eder).
# Ölçüm: aynı kaynağı rastgele tohumla 5 kez derlemek 5 farklı marshal çıktısı verdi;
# PYTHONHASHSEED=0 ile 3/3 birebir aynı. Kilit: tools/build/tests/test_package_determinism_seed.py
$env:PYTHONHASHSEED   = "0"
# Python 3.11 her bytecode komutuna SÜTUN bilgisi yazar (yalnız hata dökümündeki `^^^` işareti kullanır). Ölçüldü (H3, 27-12): aynı
# 11.018 modülle PEMF_Backend.exe 57 → 85 MB; exe uygulama katmanında, her küçük güncellemede iner. Kapatınca satır numarası kalır,
# büyümenin ~3/4'ü geri gelir. 3.10 bu değişkeni yok sayar.
$env:PYTHONNODEBUGRANGES = "1"

Set-Location $GuiRoot

# --- 3. Guard-check (Qt sızıntısı) ---
if (-not $SkipGuard) {
    Info "Headless guard-check çalıştırılıyor..."
    & $PY "tools\build\check_headless_imports.py"
    if ($LASTEXITCODE -ne 0) { Die "Guard KIRMIZI — backend'e Qt sızmış. Build durduruldu." }
    Info "Guard YEŞİL — backend Qt-free."
}

# --- 3b. D3.44 (B-10.64): derleme yorumlayıcısı ↔ sabitler (tools/python/pins/requirements.txt + kurtarma kilidi tools\build\myenv-requirements.txt).
#     Paket BU yorumlayıcının kurulu sürümleriyle toplanır; sabitten sapma (ör. zeroconf 0.148 / cryptography 46) sessizce sahaya giderdi. ---
& $PY "tools\ci\lock_check.py" --ortam
if ($LASTEXITCODE -ne 0) { Die "Derleme ortamı sabitlerden sapmış (tools\ci\lock_check.py --ortam) — kurulu sürümleri tools/python/pins/requirements.txt / tools\build\myenv-requirements.txt ile hizalayın (onnx / torch pinleri SABİT)." }

# --- 4. PyInstaller var mı? ---
& $PY -c "import PyInstaller" 2>$null
if ($LASTEXITCODE -ne 0) {
    Info "PyInstaller yok, kuruluyor (küçük)..."
    & $PY -m pip install pyinstaller
    if ($LASTEXITCODE -ne 0) { Die "PyInstaller kurulamadı." }
}

# --- 4.5. React (Expo) WEB EXPORT — backend EXE'sinin sunacağı web UI'yi TAZE üret ---
# Spec (PEMF_Backend_onedir.spec) frontend\ui\dist'i _internal\frontend\dist'e bundle'lar
# ve FastAPI '/' kökünden serve eder. build_installer.ps1 OLMADAN bu script ile build edilince
# web export TAZE üretilmezse EXE eski/eksik web içerir → STM takip web'de açılmaz (sessiz bug).
# Bu adım, build_installer.ps1'deki 'React Frontend Web Export' bölümünü REPLİKE eder. C6: çıktı YALNIZ frontend\ui\dist (kök
# frontend\dist aynası kalktı — spec, kaynaktan koşan sunucu ve -SkipWeb aynı yeri okur).
# === PEMF-WEB-CIKTISI-BASI === (test çıpası: tools/build/tests/test_installer_frontend_mirror.py)
$PfDir = Join-Path $GuiRoot "frontend/ui"
$PfDist = Join-Path $PfDir "dist"
if ($SkipWeb) {
    $FrontendIndex = Join-Path $PfDist "index.html"
    if (-not (Test-Path $FrontendIndex)) {
        Die "-SkipWeb verildi ama mevcut web export yok ($FrontendIndex). Önce -SkipWeb'siz çalıştırın."
    }
    Info "Web export ATLANDI (-SkipWeb) — mevcut frontend\ui\dist kullanılacak."
} else {
    Info "React (Expo) web export üretiliyor (backend bunu localhost:8000'de sunacak)..."

    # ⚠️ DENETİM 2026-08-04 (P1): burada export KAYNAĞI `guii\frontend\` idi. O dizin (o günkü) `pf\`'in
    # 27 Temmuz'da DONMUŞ bir KOPYASIDIR (45 dosya fark) ve içinde
    # `src/components/ui/GlobalEmergencyStop.tsx` (AppShell'de HER ekrana basılan kayan ACİL DURDUR)
    # ile `hooks/useTeardownGuard.ts` HİÇ YOKTUR. Yani bu script'le üretilen base.zip, aynı sürüm
    # numarasıyla, ACİL DURDUR'u ekranların çoğunda OLMAYAN bir web UI sevk ediyordu —
    # build_installer.ps1 ile üretilen Inno kurulumunda ise buton VARDI (iki farklı UI, tek sürüm).
    # TEK KAYNAK = `frontend/ui\` (README: "Web/mobil UI'yi frontend/ui/'te düzenle").
    if (-not (Test-Path (Join-Path $PfDir "package.json"))) { Die "frontend/ui\ (web-UI kaynağı) bulunamadı: $PfDir" }

    # İKİNCİ-KAYNAK NÖBETİ: `frontend\` KÖKÜ bir Expo projesi olamaz (kaynaklar ui\ · web\ · dema-simulator\ altında). Kökte
    # package.json duruyorsa bu bug bir daha oluşabilir → gürültülü uyar.
    if (Test-Path (Join-Path $GuiRoot "frontend\package.json")) {
        Warn "frontend\package.json VAR — bu bayat ikinci UI kaynağıdır ve karışıklığa yol açar. Kök package.json / src SİLİN; tek kaynak frontend\ui\."
    }

    # npm / npx zorunlu (web build edilemezse GÜR-sesle fail)
    $npmCmd = Get-Command npm -ErrorAction SilentlyContinue
    if (-not $npmCmd) { Die "npm bulunamadı. React web export için Node.js/npm gerekli (web zorunlu)." }
    $npxCmd = Get-Command npx -ErrorAction SilentlyContinue
    if (-not $npxCmd) { Die "npx bulunamadı. Expo web export için npx gerekli (web zorunlu)." }

    Push-Location $PfDir
    try {
        # Idempotent: eski frontend/ui\dist'i temizle ki bayat dosya kalmasın
        if (Test-Path $PfDist) {
            Info "Eski frontend/ui\dist temizleniyor..."
            Remove-Item $PfDist -Recurse -Force
        }

        # Bağımlılık kurulumu (build_installer.ps1 ile aynı: ci varsa ci, yoksa install)
        if (Test-Path "package-lock.json") {
            Info "Frontend bağımlılıkları yükleniyor (npm ci --legacy-peer-deps)..."
            & npm ci --legacy-peer-deps
        } else {
            Info "package-lock.json yok; npm install --legacy-peer-deps kullanılıyor."
            & npm install --legacy-peer-deps
        }
        if ($LASTEXITCODE -ne 0) { Die "Frontend npm bağımlılık kurulumu başarısız!" }

        Info "Typecheck çalıştırılıyor (npm run typecheck)..."
        & npm run typecheck
        if ($LASTEXITCODE -ne 0) { Die "npm run typecheck başarısız! (TypeScript hatalarını düzeltin)" }

        # `npm run export:web` = expo export + postexport-web patcher. Ham `npx expo export`
        # patcher'ı ATLAR → build_installer.ps1 ile ÇIKTI FARKI oluşur. Aynı komutu kullan.
        Info "Expo web export alınıyor (npm run export:web)..."
        $env:EXPO_ROUTER_DISABLE_RN_NAVIGATION_CHECK = "1"
        & npm run export:web
        if ($LASTEXITCODE -ne 0) { Die "Expo web export (npm run export:web) başarısız!" }
    } finally {
        Pop-Location
    }

    # DOĞRULAMA: spec'in topladığı tam yol (frontend\ui\dist) üretilmiş mi?
    $FrontendIndex = Join-Path $PfDist "index.html"
    if (-not (Test-Path $FrontendIndex)) {
        Die "frontend\ui\dist\index.html üretilemedi! React web export hatalı."
    }
    $FrontendJsDir = Join-Path $PfDist "_expo\static\js\web"
    $FrontendJsFiles = @()
    if (Test-Path $FrontendJsDir) {
        $FrontendJsFiles = Get-ChildItem $FrontendJsDir -Filter "*.js" -File -ErrorAction SilentlyContinue
    }
    if ($FrontendJsFiles.Count -eq 0) {
        Die "frontend\ui\dist\_expo\static\js\web altında JS bundle yok! React export eksik."
    }

    # C6: eski aynaya yazılan `version.json` KALKTI (okuyanı yoktu; pakete girmiyordu — frontend\ui\dist'e yazılsaydı base-app'e
    # yeni bir dosya olarak GİRERDİ).
    $VersionFile = Join-Path $GuiRoot "tools\version\VERSION"
    $AppVersion = if (Test-Path $VersionFile) { (Get-Content -Path $VersionFile -Raw).Trim() } else { "0.0.0" }
    Info "Web export tamamlandı ve doğrulandı → frontend\ui\dist (sürüm $AppVersion)."
}
# === PEMF-WEB-CIKTISI-SONU ===

# --- 4.5a GÖMÜLÜ DEĞER KAPISI (GK6 YENİ-A1): web çıktısına gömülen sürüm, app.json ve EXPO_PUBLIC_* kaynakla aynı mı. 29-12'de Metro
# önbelleği 2.4.4 paketine 2.4.3 gömmüştü; dosyalar doğru olduğu için hiçbir kapı görmüyordu. -SkipWeb'in hazır çıktısı da denetlenir. ---
& $PY "tools\build\embedded_values_gate.py" web --dist $PfDist
if ($LASTEXITCODE -ne 0) { Die "Web çıktısına gömülen değerler kaynakla aynı değil (tools\build\embedded_values_gate.py). Çıktıyı yeniden alın: npm run export:web." }

# --- 4.5 E-stop bulut aynasi provizyonu (git'e girmez). 18K K4 · Y38 (sahip): artik PAKETE GOMULMEZ — spec eklemez,
# paket sir taramasi gorurse FAIL. Dosya yalniz sir yedegi ve ESP donusunde kurulumda ayri saglama (A-04) icin uretilir.
# Yerel ESP Secrets.h'tan uretir; kaynak placeholder ise UYARIR ama build'i DURDURMAZ.
& $PY "tools\build\make_cloud_provision.py"
if ($LASTEXITCODE -ne 0) {
    # ⚠️ BAYAT-DOSYA KAPISI (denetim kalemi C7, 2026-09-13).
    # Uretim basarisizken ESKI dosya diskte kalirsa PyInstaller onu PAKETE GOMER ve
    # asagidaki "BULUT-AYNASIZ cikacak" uyarisi YALAN olur: paket, artik uretilemeyen
    # (muhtemelen rotasyona ugramis / placeholder'a donmus) BAYAT bir kimlikle sevk edilir.
    # Sessiz-bayat sir, yoklugundan daha tehlikelidir. Mesaji DOGRU yapmanin tek yolu
    # dosyayi gercekten kaldirmaktir.
    $provizyon = Join-Path $GuiRoot "data\cloud_mqtt_provision.json"
    if (Test-Path $provizyon) {
        Remove-Item $provizyon -Force -ErrorAction SilentlyContinue
        Warn "cloud_mqtt_provision uretilemedi -> BAYAT dosya SILINDI (sessizce sevk edilmesin)."
    }
    Warn "cloud_mqtt_provision uretilemedi -> paket BULUT-AYNASIZ cikacak (yerel E-stop etkilenmez)."
}

# --- 5. Build — KISA yola (260-karakter sınırı) ---
$dist = Join-Path $BuildRoot "dist"
$work = Join-Path $BuildRoot "build"
if (-not (Test-Path $BuildRoot)) { New-Item -ItemType Directory -Path $BuildRoot | Out-Null }

# ⚠️ YAPI AĞACINDAN ÇALIŞAN YETİM SÜREÇLERİ TEMİZLE — YOKSA BU BUILD DÜŞER.
# Ölçüldü 2026-09-13: aşağıdaki AI-hazırlık kapısı EXE'yi ayağa kaldırıyor, EXE de
# `_internal\bin\mosquitto\mosquitto.exe`i başlatıyor. Kapının `finally`si yalnız backend'i
# öldürüyordu; broker YETİM kalıyor ve `libcrypto-3-x64.dll` üzerinde kilit tutuyordu. Bir
# SONRAKİ build eski `dist`i silemiyor → PyInstaller PermissionError → build başarısız, üstelik
# çıkış kodu 0 dönüyor ve `dist` SİLİNMİŞ kalıyor. Yani her başarılı build bir sonrakini
# zehirliyordu. Yalnız YAPI AĞACINDAN çalışanlar öldürülür; kurulu runtime'a DOKUNULMAZ.
# ⚠️ D5.46: önek DİZİN SINIRIYLA karşılaştırılır (`<BuildRoot>\`). Çıplak `StartsWith($BuildRoot)` kardeş dizini de
# (`PEMF_BUILD_eski\…`, `PEMF_BUILD2\…`) "yapı ağacı" sayıp oradan çalışan ilgisiz süreci öldürüyordu (ölçüldü, gölge koşum).
# Kapı: tools/build/tests/test_build_protect_blocks_behavior_D5_46.py
$yapiOneki = $BuildRoot.TrimEnd('\', '/') + '\'
$yetim = @(Get-Process -EA 0 | Where-Object { $_.Path -and $_.Path.StartsWith($yapiOneki, [StringComparison]::OrdinalIgnoreCase) })
foreach ($y in $yetim) {
    Warn "Yapı ağacından çalışan yetim süreç durduruluyor: $($y.ProcessName) (PID $($y.Id))"
    try { Stop-Process -Id $y.Id -Force -EA Stop } catch { Warn "  durdurulamadı: $($_.Exception.Message)" }
}
if ($yetim.Count -gt 0) { Start-Sleep -Seconds 2 }

Info "PyInstaller build → $dist"
$t0 = Get-Date
& $PY -m PyInstaller "tools\build\PEMF_Backend_onedir.spec" --noconfirm --distpath $dist --workpath $work
if ($LASTEXITCODE -ne 0) { Die "PyInstaller build başarısız (log'a bakın)." }
# D3.41 (B-9.11): sevk edilen her dağıtım kurtarma kilidinde ve AYNI sürümde mi (kilitten kurtarma aynı paketi üretsin); zeroconf ≥ pin.
& $PY "tools\ci\lock_check.py" --sevk "$dist\PEMF_Backend"
if ($LASTEXITCODE -ne 0) { Die "Sevk ağacı kurtarma kilidiyle ayrışmış (tools\ci\lock_check.py --sevk) — tools\build\myenv-requirements.txt'i sevk edilen sürümlerle güncelleyin." }
$dt = (Get-Date) - $t0

$exe = Join-Path $dist "PEMF_Backend\PEMF_Backend.exe"

# ── KOD KORUMASI (2026-08-08, sahip ilkesi: "onefile da olsa onedir de olsa client de olsa
# pyd olmalı") — build'in AYRILMAZ parçası. Eskiden ayrı elle çalıştırılıyordu; unutulunca
# pemf_ai kaynağı DÜZ .py olarak dağıtılıyordu ve bu ancak sahada fark edilirdi.
# `-SkipProtect` yalnız hata ayıklama içindir; make_base_zip zaten korumasız paketi REDDEDER.
if (-not $SkipProtect -and (Test-Path $exe)) {
    # C0 (PLAN-C §b C0-3): korumalı paketin adı TEK sabitten (`tools/build/package_contract.py` KORUMALI_PAKET) — eskiden bu betikte
    # literal `ai_hub` idi; ad bir yerde değişip burada unutulsaydı `$kalan` boş dizini sayıp 0 der, koruma sessizce atlanırdı.
    $kp = (& $PY "$GuiRoot\tools\build\package_contract.py" korumali-paket | Select-Object -Last 1)
    if ($LASTEXITCODE -ne 0 -or -not $kp) { Die "package_contract.py korumalı paket adını veremedi (çıkış $LASTEXITCODE)." }
    $kp = "$kp".Trim()
    if (-not (Test-Path -LiteralPath "$dist\PEMF_Backend\_internal\$kp" -PathType Container)) {
        Die "Korumalı paket hedefi YOK: $dist\PEMF_Backend\_internal\$kp — spec paketlemedi ya da ad yanlış (boş hedef koruma SAYILMAZ)."
    }
    Info "Kod koruması: $kp .py -> .pyd (Cython) derleniyor..."
    $vcv = Get-ChildItem "${env:ProgramFiles(x86)}\Microsoft Visual Studio\*\*\VC\Auxiliary\Build\vcvarsall.bat",
                         "$env:ProgramFiles\Microsoft Visual Studio\*\*\VC\Auxiliary\Build\vcvarsall.bat" -EA 0 |
           Select-Object -First 1
    if (-not $vcv) {
        Warn "MSVC (vcvarsall.bat) bulunamadı → .pyd derlenemedi. Paket KORUMASIZ kalır;"
        Warn "make_base_zip bunu reddedecektir. Çözüm: .\tools\dev\bootstrap.ps1 ile MSVC Build Tools kurun."
    } else {
        $protLog = Join-Path $BuildRoot "compile_pyd.log"
        $c = "call `"$($vcv.FullName)`" x64 >nul 2>&1 && set DISTUTILS_USE_SDK=1&& set MSSdk=1&& " +
             "set PYTHONIOENCODING=utf-8&& set PYTHONPATH=$GuiRoot&& " +
             "`"$PY`" `"$GuiRoot\tools\build\compile_pyd.py`" --dist `"$dist\PEMF_Backend`" > `"$protLog`" 2>&1"
        cmd /c $c
        $ozet = (Select-String -Path $protLog -Pattern "^Derlendi|^Başarısız" -EA 0 | ForEach-Object { $_.Line }) -join "  "
        if ($ozet) { Info "Kod koruması: $ozet" } else { Warn "Kod koruması çıktısı okunamadı → $protLog" }
        $kalan = @(Get-ChildItem "$dist\PEMF_Backend\_internal\$kp" -Recurse -Filter *.py -EA 0 |
                   Where-Object { $_.Name -ne "__init__.py" }).Count
        if ($kalan -gt 0) {
            Warn "$kalan modül derlenemedi → şifreleme uygulanıyor (yedek katman)..."
            & $PY "$GuiRoot\tools\build\encrypt_sources.py" --dist "$dist\PEMF_Backend" --verify
        }
    }

    # ── 5. KAPI: PYZ ARŞİVİNDE pemf_ai VAR MI? (denetim 2026-08-28 #07) ──────────
    # ⚠️ Yukarıdaki dört kapının DÖRDÜ DE "DİSKTE düz .py kaldı mı" diye soruyordu ve
    # dördü de YEŞİL yanıyordu. Ölçüldü: sevk edilen EXE'nin PYZ arşivinde 87 pemf_ai girişi
    # okunabilir bytecode olarak duruyordu; çalışan süreçte yüklü pemf_ai .pyd sayısı 1/65 idi
    # (o tek modül de PYZ'de ikizi olmayan tek modül). Cython katmanının katkısı SIFIRDI.
    # PYZ'de pemf_ai kalırsa import diskteki .pyd'yi ATLAR — koruma etkisizdir.
    # C0: korumalı paket hedefi DOLU mu (.pyd / .pyenc > 0) ve düz .py yok mu — boş hedef KIRMIZI (PLAN-C §b C0-3).
    Info "Koruma kapısı: _internal\$kp dolu ve korumalı mı?"
    & $PY "$GuiRoot\tools\build\package_contract.py" koruma-denetle "$dist\PEMF_Backend"
    if ($LASTEXITCODE -ne 0) {
        Die ("KORUMA KAPISI KIRMIZI: _internal\$kp yok, boş ya da düz .py taşıyor (package_contract.py koruma-denetle). " +
             "Boş hedef koruma SAYILMAZ: KORUMALI_PAKET ile spec / compile_pyd hedefi aynı mı?")
    }

    Info "Koruma kapısı: EXE'nin PYZ arşivinde $kp var mı?"
    & $PY "$GuiRoot\tools\build\pyz_protect_gate.py" $exe --paket $kp --duz-py-de-kontrol "$dist\PEMF_Backend"
    if ($LASTEXITCODE -ne 0) {
        Die ("KOD KORUMASI KAPISI KIRMIZI: pemf_ai PYZ arşivinde (ya da diskte düz .py olarak) " +
             "duruyor. Bu EXE'de Cython koruması ETKİSİZDİR — import .pyd'yi atlar. " +
             "spec'te `a.pure[:] = [... != _ps.KORUMALI_PAKET]` satırı PYZ(a.pure)'dan ÖNCE olmalı.")
    }

    # ── 6. KAPI: kaynak pemf_ai'nin TAMAMI sevk ağacında mı? ───────────────────────
    # ⚠️ Bu kapı bir SESSİZ ÖLÜM kapısıdır, koruma kapısı değil. Ölçülen arıza: spec'teki
    # yol-çıpasız torch filtresi `backend/ai/src/pemf_ai/xai_tabular/ig_torch.py`yi yiyordu (adında "torch"
    # geçiyor) → modül sevk ağacına HİÇ girmiyor, yalnız PYZ'de yaşıyordu. PYZ temizlenince
    # (5. kapının gerektirdiği düzeltme) RNA gen-katkısı açıklaması sessizce ölecekti.
    Info "Sevk ağacı kapısı: kaynak pemf_ai modüllerinin hepsi pakette mi?"
    & $PY "$GuiRoot\tools\build\ship_tree_ai_hub_gate.py" "$dist\PEMF_Backend"
    if ($LASTEXITCODE -ne 0) {
        Die ("SEVK AĞACI KAPISI KIRMIZI: kaynaktaki bir pemf_ai modülü pakete GİRMEMİŞ. " +
             "Lazy import edilen bir modülse ilgili özellik sahada sessizce ölür ve başka " +
             "hiçbir kapı bunu görmez. Genellikle sebep spec'teki yol-çıpasız bir datas filtresidir.")
    }
}

# ── AI HAZIRLIK KAPISI (2026-08-27, saha bulgusu) ────────────────────────────────
# NEDEN: "Yara kapanma modeli bu kurulumda hazır değil" sahada, model paketi KURULUYKEN
# çıktı. Sebep bir bağımlılığın frozen EXE'de import EDİLEMEMESİYDİ — build yeşil, testler
# yeşil, paket yeşil; yalnız ÜRÜN ölüydü. Hiçbir kapı bunu görmüyordu çünkü tüm testler
# frozen OLMAYAN ortamda koşuyor (orada her bağımlılık pip'ten gelir ve hep vardır).
# ⚠️ SINIF: her yeni AI modülü aynı şekilde sessizce ölü doğabilir. Kapı, ÜRETİLEN EXE'yi
# ayağa kaldırıp `/api/ai/hazirlik?derin=1` ile GERÇEK import'u zorlar; bir modül ölüyse
# build KIRMIZI olur ve o EXE yayına çıkmaz. -SkipAiGate ile atlanabilir (acil durum).
if ((Test-Path $exe) -and -not $SkipAiGate) {
    Info "AI hazırlık kapısı: üretilen EXE'de tüm AI modülleri gerçekten import ediliyor mu?"
    # ⚠️ YH D5 · S-YH.9: eskiden SABİT 8177 ve EXE varsayılan host'la (0.0.0.0) açılıyordu: (1) 8177 bu makinede sahibin
    # portu — doluysa kapı "yabancı süreç" diye YANLIŞ düşer ya da isteği başka bir backend'e gönderirdi; (2) 0.0.0.0 build
    # makinesinde LAN'a açık port + her yeni EXE yolu için güvenlik duvarı uyarısı (GÖRÜNÜR pencere) demekti. Artık boş
    # loopback portu ve yalnız 127.0.0.1 (PEMF_API_HOST, aşağıda).
    $gatePort = Get-BosLoopbackPortu
    $gateLog = Join-Path $BuildRoot "ai_hazirlik_kapisi.log"
    # ⚠️ D0Ö.03 (D-9.3) — GATE EXE FİRMWARE YAKAMAZ, GERÇEK STM'E BAĞLANAMAZ. Eskiden yalnız
    # PEMF_SIMULATE=1 veriliyordu; o bayrak `stm_bagli`yı ETKİLEMEZ: build makinesinde STM takılıysa
    # gate EXE COM10'a bağlanıp oto-firmware (varsayılan AÇIK) ile yakmaya ulaşabilirdi — yakma, bobin
    # sürülürken MCU'yu resetler. 'SIM' gerçek bir port değil; otomatik taramaya DÜŞMEZ.
    # Değerler blok bitince ESKİ hâline döner. Kapı: backend/server/tests/test_exe_gate_firmware_off.py
    # ⚠️ D0Ö.06 (B-10.66) — GATE EXE BUILD'İN KENDİ SCRATCH KÖKÜNDE AÇILIR. Eskiden geri kalan ortam build
    # makinesininkiydi: her build GERÇEK veri kökünde göç/ACL yapıyor, gerçek ProgramData cihaz sırrını
    # okuyup yazıyor, gömülü Supabase adresiyle buluta cihaz kaydı gönderiyor, depo içindeki provizyonla
    # bulut MQTT'ye bağlanabiliyordu. Kök her build'de SIFIRDAN açılır ve blok sonunda silinir (açılış,
    # eski `~/.pemf_gui` anahtar dosyalarını buraya KOPYALAR — build ağacında kalmasın).
    # Kapı: tools/build/tests/test_build_gate_isolation.py
    $gateKok = Join-Path $BuildRoot "ai_kapisi_kok"
    Remove-Item -LiteralPath $gateKok -Recurse -Force -EA 0
    # ⚠️ D4.28 (B-10.92) — YANIT KENDİ SÜRECİMİZDEN Mİ? Kapı eskiden yalnız "portta HTTP 200 + rapor" bakıyordu: üretilen
    # EXE açılır açılmaz ölse bile aynı portu tutan BAŞKA bir backend (yetim, elle açılmış, başka BuildRoot) tam-yeşil rapor
    # veriyor, ölü EXE "hazır" diye paketleniyordu. Launcher'ın çözümü (system_router.py `launcherNonce`, yalnız loopback):
    # EXE'ye tek-seferlik nonce verilir, sağlık yanıtı onu YANSITMADIKÇA kapı kendi sürecine ulaşmış sayılmaz; süreç
    # ölürse (`HasExited`) beklenmez. Kapı: tools/build/tests/test_build_AI_gate_tied_to_own_process_and_gate_terms_D428.py
    $gateNonce = [guid]::NewGuid().ToString('N')
    $gateOrtam = [ordered]@{
        PEMF_HEALTH_NONCE         = $gateNonce
        PEMF_API_HOST             = "127.0.0.1"   # S-YH.9: yalnız loopback (LAN'a açık port / güvenlik duvarı uyarısı YOK)
        PEMF_SIMULATE             = "1"
        PEMF_FW_AUTO_UPDATE       = "0"
        PEMF_FW_MANIFEST_AG       = "0"   # CY2 c2 · Y353-7: STM 20 sn bağlanmazsa uyum varlığı için GitHub'a ÇIKMAZ (İG-9.48)
        PEMF_STM_PORT             = "SIM"
        PEMF_HOTSPOT              = "0"
        PEMF_ESP_ENABLED          = "0"   # build ortamında 1 olsa bile MQTT/ESP yolu AÇILMAZ
        PEMF_DATA_DIR             = (Join-Path $gateKok "veri")
        APPDATA                   = (Join-Path $gateKok "AppData\Roaming")
        LOCALAPPDATA              = (Join-Path $gateKok "AppData\Local")
        PROGRAMDATA               = (Join-Path $gateKok "ProgramData")
        PEMF_DEVICE_IDENTITY_DIR  = (Join-Path $gateKok "kimlik")
        SUPABASE_URL              = "http://127.0.0.1:9"   # kara-delik (discard portu): cihaz kaydı GİTMEZ
        PEMF_CLOUD_PROVISION_PATH = (Join-Path $gateKok "YOK_cloud_mqtt_provision.json")
        # ⚠️ Kasa: ürünün eski-kaynak okuyucuları önce keyring'e bakar → gate EXE sahibin GERÇEK Windows
        # kimlik kasasındaki PEMF_GUI anahtarlarını okuyup scratch köke göçürüyordu. Null arka uç pakette.
        PYTHON_KEYRING_BACKEND    = "keyring.backends.null.Keyring"
    }
    # ⚠️ İZİN LİSTESİ (bağımsız inceleme): tabloda OLMAYAN her PEMF_*/SUPABASE_* değişkeni build makinesinden
    # miras kalırdı — ör. PEMF_BACKUP_DIR tanımlıysa gate EXE'nin ilk yedek turu kurtarma zarfını GERÇEK
    # off-site dizindeki aynı adlı zarfın ÜZERİNE yazar; PEMF_MQTT_CLOUD_*, PEMF_SENTRY_DSN, PEMF_LOG_DIR,
    # PEMF_ENABLE_TUNNEL gerçek dış kaynaklara uzanır. Blok süresince KALDIRILIR, bitince geri gelir.
    $gateOnceki = @{}
    $proc = $null
    try {
        foreach ($d in @(Get-ChildItem Env: | Where-Object {
                    ($_.Name -like 'PEMF_*' -or $_.Name -like 'SUPABASE_*') -and ($gateOrtam.Keys -notcontains $_.Name) })) {
            $gateOnceki[$d.Name] = $d.Value
            Remove-Item "Env:$($d.Name)" -EA 0
        }
        foreach ($ad in $gateOrtam.Keys) {
            $gateOnceki[$ad] = [Environment]::GetEnvironmentVariable($ad, 'Process')
            [Environment]::SetEnvironmentVariable($ad, $gateOrtam[$ad], 'Process')
        }
        # ⚠️ --no-mosquitto-ensure: kapı yalnız HTTP uçlarını kullanıyor. Broker'ı başlatırsa,
        # aşağıdaki `finally` yalnız backend'i öldürdüğü için YETİM kalır ve SONRAKİ build'i
        # DLL kilidiyle düşürür (bkz. build başındaki yetim temizliği).
        # ⚠️ İG-9.48 (D5, kara kutu ölçümü): --no-headless-services. Kapı başsız destek servislerini (mDNS, UDP keşif,
        # ağ durumu izleyicisi, broker denetçisi) KULLANMAZ; açılınca build makinesinde LAN'a 0.0.0.0:5051 / :5353 dinleyici
        # (her yeni EXE yolu için güvenlik duvarı uyarısı = GÖRÜNÜR pencere; LAN'a sahte "PEMF cihazı" ilanı), genel DNS
        # sunucularına TCP yoklaması (8.8.8.8:53 …), sahibin 1883 portuna yoklama ve sc / tasklist / powershell / mosquitto
        # alt süreçleri başlatıyordu (ölçüldü). product_cases.py aynı bayrağı zaten veriyor.
        # Kapı: tools/build/tests/test_exe_gate_black_box_isolation_IG948.py
        $proc = Start-Process -FilePath $exe -ArgumentList "--port", "$gatePort", "--no-mosquitto-ensure", "--no-headless-services" `
            -RedirectStandardOutput $gateLog -RedirectStandardError "$gateLog.err" -PassThru -WindowStyle Hidden
        # Tutamaç önbelleğe alınmazsa Start-Process nesnesinin ExitCode'u süreç bitince boş kalır.
        try { $null = $proc.Handle } catch { }
        $hazir = $false
        $yabanci = $false
        # ⚠️ 4B-1.1: pwsh 7 HTTP(S)_PROXY'yi 127.0.0.1 için de kullanır (ölçüldü) → istek kendi EXE'mize değil VEKİLE gider;
        # vekil hedefe ulaşamaz ya da X-Forwarded-For ekler → nonce yansımaz → sağlam EXE "açılmadı/yabancı" sayılıp build
        # YANLIŞ durur. Windows PowerShell 5.1'de -NoProxy yok (ortam vekilini zaten okumaz; sistem vekili loopback'i atlar).
        $vekilsiz = @{}
        if ($PSVersionTable.PSVersion.Major -ge 6) { $vekilsiz['NoProxy'] = $true }
        foreach ($i in 1..90) {
            Start-Sleep -Seconds 2
            if ($proc.HasExited) { break }   # ölü EXE için 3 dakika yoklama YOK
            try {
                $saglik = Invoke-RestMethod "http://127.0.0.1:$gatePort/api/health" -TimeoutSec 3 @vekilsiz
                if ($saglik.launcherNonce -eq $gateNonce) { $hazir = $true; break }
                $yabanci = $true   # portta yanıt veren süreç nonce'umuzu bilmiyor → bizim EXE DEĞİL
            } catch { }
        }
        # ⚠️ D4.19 (B-10.74): EXE sağlık ucuna ULAŞILAMAZSA derleme DURUR. Eskiden `Warn "… kapı ATLANDI"` deyip devam ediyor,
        # betik "✓ Headless backend EXE hazır" ve ÇIKIŞ 0 ile bitiyordu → hiç açılmayan (ölü doğmuş) EXE paketlemeye geçebilirdi;
        # AI hazırlık, XAI zinciri, pip yasağı ve çalışma-anı kod koruması denetimleri BİRLİKTE düşüyordu. Bilinçli geçiş yalnız
        # açık `-SkipAiGate` ile. (`Die` = exit 1; `finally` ortamı geri yükler ve kapı kökünü siler.)
        # Kapı: tools/build/tests/test_build_AI_gate_EXE_not_open_stops_D419.py
        if (-not $hazir) {
            $neden = ""
            if ($proc.HasExited) { $neden += " Süreç KAPANDI (çıkış kodu $($proc.ExitCode))." }
            if ($yabanci) {
                $neden += " Portta BAŞKA bir süreç yanıt veriyor (PEMF_HEALTH_NONCE yansımadı) — yetim/elle açılmış backend'i kapatın."
            }
            Die ("AI KAPISI: üretilen EXE $gatePort portunda AÇILMADI — bu EXE yayına ÇIKAMAZ.$neden (log: $gateLog, $gateLog.err). " +
                 "Kapıyı bilinçli geçmek için -SkipAiGate (yalnız acil durum).")
        }
        else {
            # derin=1: find_spec DEĞİL, GERÇEK import — ölü-doğmuş modülü yakalayan tek mod.
            $rapor = Invoke-RestMethod "http://127.0.0.1:$gatePort/api/ai/hazirlik?derin=1" -TimeoutSec 600 @vekilsiz
            Info "AI hazırlık: $($rapor.hazir)/$($rapor.toplam) modül hazır."
            if ($rapor.eksik.Count -gt 0) {
                foreach ($m in $rapor.moduller) {
                    if (-not $m.hazir) { Write-Host "   ✗ $($m.modul): kod=$($m.kod) model=$($m.model) — $($m.sebep)" -ForegroundColor Red }
                }
                Die ("AI HAZIRLIK KAPISI KIRMIZI: $($rapor.eksik -join ', ') modülü ÜRETİLEN EXE'de çalışmıyor. " +
                     "Bu EXE yayına çıkarsa kullanıcı 'model paketi gerekli' yanlış teşhisini görür " +
                     "(saha bulgusu 2026-08-27). Eksik bağımlılığı spec'e ekleyin ya da -SkipAiGate ile bilinçli geçin.")
            }

            # ⚠️ DENETİM 2026-08-28 #03/#10 — kapının KENDİSİ kördü: model sütunu dosyaya bakmadan
            # "gomulu" diyordu ve XAI zinciri (lazy import) hiç görünmüyordu. Uç artık ikisini de
            # raporluyor; build de ikisini KONTROL ETMELİ, yoksa kapı yine boş çalışır.
            if ($null -eq $rapor.xai) {
                Die "AI HAZIRLIK: yanıtta 'xai' bölümü yok — derin sorgu XAI zincirini ölçmüyor (denetim #03(b))."
            }
            if (-not $rapor.xai.hazir) {
                Write-Host "   ✗ XAI: grad_cam=$($rapor.xai.grad_cam) pytorch_grad_cam=$($rapor.xai.pytorch_grad_cam) shap=$($rapor.xai.shap) captum=$($rapor.xai.captum) ttach=$($rapor.xai.ttach) ckd=$($rapor.xai.ckd_xai_referansi)" -ForegroundColor Red
                # Y369 (sahip 04-12): hocanın EM doz modelleri ve EM referans istatistikleri (`em_ref_stats_eksik`) SİLİNDİ.
                Die ("XAI ZİNCİRİ KIRMIZI: açıklanabilirlik kütüphaneleri ya da CKD açıklama referansı " +
                     "üretilen EXE'de eksik. Bu tam olarak 1.9.25'te yaşanan sessiz " +
                     "ölümdür (.npz spec'te yoktu, açıklama üretimde ölüydü, hiçbir kapı görmedi).")
            }
            Info "XAI zinciri: grad_cam=$($rapor.xai.grad_cam), shap=$($rapor.xai.shap), captum=$($rapor.xai.captum), ttach=$($rapor.xai.ttach), ckd=$($rapor.xai.ckd_xai_referansi)."

            if ($null -eq $rapor.pip_yasagi -or -not $rapor.pip_yasagi.etkin) {
                Die ("ÇALIŞMA-ANI PİP YASAĞI ETKİN DEĞİL: üretilen EXE çalışırken kendine paket " +
                     "kurmaya kalkabilir (denetim #10 — ürün kendi EXE'sini `-m pip install` ile " +
                     "alt-süreç olarak başlatıyordu). backend/server/src/pemf_backend/common/runtime_guards.py giriş noktasında çağrılmalı.")
            }
            Info "Çalışma-anı pip yasağı: etkin."

            # ⚠️ DENETİM 2026-08-28 #07 — KORUMANIN ÇALIŞMA-ANI KANITI. Statik kapılar
            # (PYZ/disk) "korumasız dosya var mı" der; bu kontrol modüllerin GERÇEKTEN
            # nereden yüklendiğini ölçer. `.pyenc` MEŞRU sayılır: build_installer.ps1:574 ve
            # make_base_zip.py::_korumasiz_ai_hub() sahip ölçütü "düz .py YOK mu" — .pyd
            # zorunluluğu AYRI bir sahip kararıdır, buradan sessizce dayatılmaz.
            # `-SkipProtect` / MSVC-yok build'lerinde bu blok hiç çalışmaz (aşağıdaki koşul).
            if (-not $SkipProtect) {
                $korumasiz = @($rapor.moduller | Where-Object { $_.yukleme -notin @('pyd', 'pyenc') })
                if ($korumasiz.Count -gt 0) {
                    foreach ($m in $korumasiz) {
                        Write-Host "   ✗ $($m.modul): yukleme=$($m.yukleme)" -ForegroundColor Red
                    }
                    Die ("KOD KORUMASI ÇALIŞMA-ANINDA ETKİSİZ: $($korumasiz.Count)/$($rapor.toplam) modül " +
                         ".pyd/.pyenc DIŞINDAN yükleniyor ('pyz' = PYZ arşivinden, 'py' = diskteki düz " +
                         "kaynaktan). Sevk edilen 1.9.31'de bu oran 64/65'ti ve dört kapı da yeşildi.")
                }
                Info "Kod koruması (çalışma-anı): $($rapor.toplam)/$($rapor.toplam) modül .pyd/.pyenc'ten yükleniyor."
            }
        }
    } finally {
        # ⚠️ ÖNCE ORTAM, kendi try'ında: aşağıdaki temizlik düşse de build sürecine (ve betiği `.\` ile
        # çağıran etkileşimli oturuma) scratch/kara-delik değerleri SIZMAZ.
        try {
            foreach ($ad in $gateOnceki.Keys) {
                # ⚠️ $null'ı SetEnvironmentVariable'a VERME: PowerShell onu "" yapar ve değişken BOŞ olarak
                # build sürecinde KALIR (ölçüldü). Blok öncesinde yoksa SİL.
                if ($null -eq $gateOnceki[$ad]) { Remove-Item "Env:$ad" -EA 0 }
                else { [Environment]::SetEnvironmentVariable($ad, $gateOnceki[$ad], 'Process') }
            }
        } catch { Warn "Kapı ortamı geri yüklenemedi: $_" }
        if ($proc) {
            try { Stop-Process -Id $proc.Id -Force -EA 0 } catch { }
            # Kill asenkron: açık log/SQLite dosyaları kök silinirken kilitli kalmasın.
            try { Wait-Process -Id $proc.Id -Timeout 10 -EA 0 } catch { }
        }
        # ⚠️ ÇOCUKLARI DA TOPLA: backend'i öldürmek onun başlattığı yardımcıları öldürmez.
        # Yetim broker DLL kilidi tutup SONRAKİ build'i düşürüyordu.
        # D5.46: önek DİZİN SINIRIYLA (`<dist>\`) — kardeş `dist_eski\…` altındaki ilgisiz süreç öldürülmez.
        $distOneki = $dist.TrimEnd('\', '/') + '\'
        foreach ($c in @(Get-Process -EA 0 | Where-Object { $_.Path -and $_.Path.StartsWith($distOneki, [StringComparison]::OrdinalIgnoreCase) })) {
            Warn "Kapı sonrası yetim süreç durduruluyor: $($c.ProcessName) (PID $($c.Id))"
            try { Stop-Process -Id $c.Id -Force -EA 0 } catch { }
        }
        Remove-Item -LiteralPath $gateKok -Recurse -Force -EA 0
        if (Test-Path -LiteralPath $gateKok) { Warn "Kapı scratch kökü silinemedi (kilitli dosya?): $gateKok" }
    }
}

if (Test-Path $exe) {
    $mb = [math]::Round((Get-Item $exe).Length / 1MB, 1)
    Write-Host ""
    Write-Host "============================================" -ForegroundColor Green
    Write-Host "  ✓ Headless backend EXE hazır ($($dt.Minutes)dk $($dt.Seconds)sn)" -ForegroundColor Green
    Write-Host "============================================" -ForegroundColor Green
    Write-Host "  $exe  ($mb MB)" -ForegroundColor White
    Write-Host ""
    Write-Host "Test (Python'suz çalışmalı):  $exe --port 8000" -ForegroundColor Cyan
    Write-Host "Servis: install_backend_service.ps1 bu yolu otomatik bulur." -ForegroundColor Cyan
} else {
    Die "Build bitti ama EXE yok: $exe"
}

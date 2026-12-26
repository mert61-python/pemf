# =============================================================================
# PEMF Gateway — Mosquitto Kurulum ve Yapılandırma Scripti
# =============================================================================
# ⛔ KULLANIMDAN KALKTI (Y205 · S-D5.15, 2026-10-28) — eski "ağ geçidi" broker kurulumu. Desteklenen kurulum yolu başlatıcıdır
#    (launcher; bkz. backend/server/scripts/README.md "Servis kurulumu"); bu betiği hiçbir desteklenen yol çağırmaz (D5 H-2 kapısı). Dosya SİLİNMEDİ:
#    sahada eskiden koşturulmuşsa bıraktığı izlerin (ör. uzak adresi Any olan "Mosquitto MQTT" güvenlik duvarı kuralı) temizliği
#    sahibin işidir. Yeni kurulumda ÇALIŞTIRMAYIN.
# LattePanda üzerinde Mosquitto MQTT broker'ı kurar ve yapılandırır.
# Kullanım: PowerShell -ExecutionPolicy Bypass -File install_mosquitto.ps1
# =============================================================================

param(
    [switch]$SkipDownload,
    [string]$MosquittoVersion = "2.0.18"
)

$ErrorActionPreference = "Stop"

# --- PATHS ---
$MOSQUITTO_INSTALL_DIR = "C:\Program Files\mosquitto"
$MOSQUITTO_DATA_DIR    = "C:\ProgramData\mosquitto"
$MOSQUITTO_CONF_DIR    = "$MOSQUITTO_DATA_DIR\conf.d"
$MOSQUITTO_LOG_DIR     = "$MOSQUITTO_DATA_DIR\log"
$MOSQUITTO_PERSIST_DIR = "$MOSQUITTO_DATA_DIR\data"
$MOSQUITTO_CERTS_DIR   = "$MOSQUITTO_DATA_DIR\certs"

# Proje config dizini (depo kökü config/mosquitto; C5: betik backend/server/scripts altında)
$SCRIPT_DIR = Split-Path -Parent $MyInvocation.MyCommand.Path
$PROJECT_ROOT = if ($SCRIPT_DIR -match '[\\/]backend[\\/]server[\\/]scripts$') { Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $SCRIPT_DIR)) } else { Split-Path -Parent $SCRIPT_DIR }
$PROJECT_CONFIG_DIR = Join-Path $PROJECT_ROOT "config\mosquitto"

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  PEMF Gateway - Mosquitto Kurulumu" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# --- 1. Admin Kontrolü ---
$currentPrincipal = New-Object System.Security.Principal.WindowsPrincipal([System.Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $currentPrincipal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "[HATA] Bu script Administrator olarak çalıştırılmalıdır!" -ForegroundColor Red
    Write-Host "PowerShell'i Yönetici olarak açıp tekrar deneyin." -ForegroundColor Yellow
    exit 1
}

# --- 2. Mosquitto Kurulumu Kontrolü ---
$mosquittoExe = Join-Path $MOSQUITTO_INSTALL_DIR "mosquitto.exe"
if (Test-Path $mosquittoExe) {
    Write-Host "[✓] Mosquitto zaten kurulu: $mosquittoExe" -ForegroundColor Green
} else {
    if (-not $SkipDownload) {
        Write-Host "[*] Mosquitto indiriliyor (v$MosquittoVersion)..." -ForegroundColor Yellow

        $downloadUrl = "https://mosquitto.org/files/binary/win64/mosquitto-$MosquittoVersion-install-windows-x64.exe"
        $installerPath = "$env:TEMP\mosquitto-installer.exe"

        try {
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Invoke-WebRequest -Uri $downloadUrl -OutFile $installerPath -UseBasicParsing
            Write-Host "[✓] İndirme tamamlandı." -ForegroundColor Green
        } catch {
            Write-Host "[HATA] İndirme başarısız: $_" -ForegroundColor Red
            Write-Host "Manuel olarak indirin: https://mosquitto.org/download/" -ForegroundColor Yellow
            exit 1
        }

        Write-Host "[*] Mosquitto kuruluyor (silent)..." -ForegroundColor Yellow
        Start-Process -FilePath $installerPath -ArgumentList "/S" -Wait

        if (Test-Path $mosquittoExe) {
            Write-Host "[✓] Mosquitto kurulumu tamamlandı." -ForegroundColor Green
        } else {
            Write-Host "[HATA] Kurulum başarısız oldu." -ForegroundColor Red
            exit 1
        }

        Remove-Item $installerPath -Force -ErrorAction SilentlyContinue
    } else {
        Write-Host "[HATA] Mosquitto bulunamadı ve -SkipDownload belirtildi." -ForegroundColor Red
        exit 1
    }
}

# --- 3. Dizinler Oluştur ---
Write-Host "[*] Dizinler oluşturuluyor..." -ForegroundColor Yellow
@($MOSQUITTO_DATA_DIR, $MOSQUITTO_CONF_DIR, $MOSQUITTO_LOG_DIR, $MOSQUITTO_PERSIST_DIR, $MOSQUITTO_CERTS_DIR) | ForEach-Object {
    if (-not (Test-Path $_)) {
        New-Item -ItemType Directory -Path $_ -Force | Out-Null
        Write-Host "  Oluşturuldu: $_" -ForegroundColor Gray
    }
}
# ⚠️ 1-G §8 #11 (1-H): config/mosquitto/mosquitto.conf SONDA `include_dir C:/ProgramData/mosquitto/conf.d` içerir — BOŞ
# include_dir'de mosquitto 2.0.18 (Windows) AÇILMAZ ("Unable to open include_dir"; deponun kendi yapılandırmasıyla ölçüldü).
# Hazırlanmamış ağ geçidinde dizin boş kalırdı → broker hiç açılmaz, ESP'ler bağlanamaz. Yalnız yorumdan oluşan yer tutucu
# (install_mosquitto_service.ps1 / setup_services.ps1 ile aynı); kimlik parçası (`--mqtt-kimlik hazirla --broker-dizini
# C:/ProgramData/mosquitto`) yanına `pemf_kimlik.conf` olarak yazılır.
$TabanParca = Join-Path $MOSQUITTO_CONF_DIR "00_pemf_taban.conf"
if (-not (Test-Path $TabanParca)) {
    Set-Content -Path $TabanParca -Value "# PEMF: include_dir bos kalmasin (mosquitto Windows'ta bos dizinde ACILMAZ). Kimlik parcasi: pemf_kimlik.conf" -Encoding ASCII
}

# --- 4. Config Dosyalarını Kopyala ---
Write-Host "[*] Yapılandırma dosyaları kopyalanıyor..." -ForegroundColor Yellow

# Ana config
$mainConf = Join-Path $PROJECT_CONFIG_DIR "mosquitto.conf"
if (Test-Path $mainConf) {
    Copy-Item $mainConf -Destination (Join-Path $MOSQUITTO_INSTALL_DIR "mosquitto.conf") -Force
    Write-Host "  [✓] mosquitto.conf kopyalandı" -ForegroundColor Green
} else {
    Write-Host "  [!] mosquitto.conf bulunamadı: $mainConf" -ForegroundColor Yellow
}

# Bridge config KALDIRILDI (2026-06-28): HiveMQ cloud bridge yok → yerel-mosquitto-only.

# --- 5. Windows Firewall Kuralı ---
Write-Host "[*] Firewall kuralı ekleniyor (port 1883)..." -ForegroundColor Yellow

$firewallRule = Get-NetFirewallRule -DisplayName "Mosquitto MQTT" -ErrorAction SilentlyContinue
if ($firewallRule) {
    Write-Host "  [✓] Firewall kuralı zaten mevcut." -ForegroundColor Green
} else {
    # DENETİM P2 (yetkisiz bobin sürme): kural -Profile Any ile TÜM ağ profillerine (Public
    # dahil) açılıyordu. Broker yapılandırması allow_anonymous=true olduğundan, kliniğin
    # misafir/halka açık WiFi'sindeki HERHANGİ bir cihaz pemf/coil/{6,7,8}/control konusuna
    # publish edip ESP bobinlerini kimliksiz sürebilirdi. ESP bobinleri yalnız yerel hotspot/
    # LAN üzerinden bağlanır → Private profil yeterlidir; Public'e açmanın meşru gerekçesi yok.
    # Kapsam ayrıca yerel alt ağlarla sınırlandırıldı (RFC1918 + hotspot 192.168.137.0/24).
    New-NetFirewallRule `
        -DisplayName "Mosquitto MQTT" `
        -Direction Inbound `
        -Protocol TCP `
        -LocalPort 1883 `
        -Action Allow `
        -Profile Private,Domain `
        -RemoteAddress LocalSubnet,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16 `
        -Description "PEMF Gateway - ESP32 cihazlarindan MQTT (yalniz yerel ag; Public profil KAPALI)" | Out-Null
    Write-Host "  [✓] Firewall kuralı eklendi." -ForegroundColor Green
}

# --- 6. Mosquitto Servisini Yapılandır ---
Write-Host "[*] Mosquitto servisi yapılandırılıyor..." -ForegroundColor Yellow

$service = Get-Service -Name "mosquitto" -ErrorAction SilentlyContinue
if ($service) {
    # Servisi durdur, yeniden yapılandır
    if ($service.Status -eq "Running") {
        Stop-Service -Name "mosquitto" -Force
        Start-Sleep -Seconds 2
    }

    # Otomatik başlatma ayarla
    Set-Service -Name "mosquitto" -StartupType Automatic

    # Servisi başlat
    Start-Service -Name "mosquitto"
    Write-Host "  [✓] Mosquitto servisi çalışıyor (Otomatik Başlatma)." -ForegroundColor Green
} else {
    # Servis olarak kaydet
    Write-Host "  [*] Servis olarak kaydediliyor..." -ForegroundColor Yellow
    $configPath = Join-Path $MOSQUITTO_INSTALL_DIR "mosquitto.conf"
    & "$mosquittoExe" install --config "$configPath"
    Start-Sleep -Seconds 2

    Set-Service -Name "mosquitto" -StartupType Automatic
    Start-Service -Name "mosquitto"
    Write-Host "  [✓] Mosquitto servisi kaydedildi ve başlatıldı." -ForegroundColor Green
}

# --- 7. Doğrulama ---
Write-Host ""
Write-Host "[*] Kurulum doğrulanıyor..." -ForegroundColor Yellow
Start-Sleep -Seconds 3

$service = Get-Service -Name "mosquitto" -ErrorAction SilentlyContinue
if ($service -and $service.Status -eq "Running") {
    Write-Host ""
    Write-Host "============================================" -ForegroundColor Green
    Write-Host "  ✓ Mosquitto Kurulumu Başarılı!" -ForegroundColor Green
    Write-Host "============================================" -ForegroundColor Green
    Write-Host "  Broker: localhost:1883" -ForegroundColor White
    Write-Host "  Servis: Otomatik Başlatma" -ForegroundColor White
    Write-Host "  Bridge: HiveMQ Cloud (internet varsa)" -ForegroundColor White
    Write-Host "  Log: $MOSQUITTO_LOG_DIR\mosquitto.log" -ForegroundColor White
    Write-Host "============================================" -ForegroundColor Green
} else {
    Write-Host "[HATA] Mosquitto servisi başlatılamadı!" -ForegroundColor Red
    Write-Host "Manuel kontrol: services.msc → mosquitto" -ForegroundColor Yellow
    exit 1
}

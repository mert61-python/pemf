# =============================================================================
# PEMF — PEMF-Gateway Windows Mobile Hotspot başlatıcı (ESP bobinleri buna bağlanır).
# -----------------------------------------------------------------------------
# Windows Mobile Hotspot API KULLANICI OTURUMU ister (LocalSystem servisi/session-0
# başlatamaz). Bu yüzden setup_services.ps1 bunu (1) logon Scheduled Task'a kaydeder
# (her açılışta kullanıcı oturumunda çalışır) + (2) kurulumda bir kez çalıştırır.
# HU-242.1 (Y538): parola CİHAZ BAŞINA, ilk açılışta üretilir (aşağıdaki ÇÖZÜMLEME notu) — kodda açık değer YOK.
# =============================================================================
param(
    [string]$Ssid,
    [string]$Pass,
    # Yalniz durum tespiti yap (sahip/istemci/yok), hotspot'a DOKUNMA — tani + test icin.
    [switch]$Kontrol,
    # Zamanlanmis gorevin (PEMF-Hotspot, logon + her 3 dk) kipi: hotspot YALNIZ PEMF backend calisirken acik tutulur.
    [switch]$BekciKipi,
    # Baslaticinin backend'i DURDURDUKTAN sonra cagirdigi kip: PEMF'in hotspot'unu (SSID eslesirse) KAPATIR.
    [switch]$Kapat
)
$ErrorActionPreference = "Continue"

# ── SSID/PAROLA ÇÖZÜMLEMESİ — HU-242.1 (Y538, sahip 17-12): parola CİHAZ BAŞINA ──────────────────────
# Eskiden (sahip 2026-08-04) her kurulumda AYNI sabit parola kodda açıktı (ESP bobinleri 6-8 firmware'lerinde aynısını taşıdığı
# için). ESP alt sistemi KAPALI (7 bobin STM üzerinden; ESP kodu SİLİNMEDİ) → Y538: parola ilk açılışta kriptografik RASTGELE
# üretilir ve hotspot.json'a yazılır; kodda / depoda açık değer YOK. Telefonlar parolayı CİHAZ EKRANINDAN okur (Ayarlar → Cihaz
# Wi-Fi'si; yalnız cihazın kendi ekranı). ESP yeniden açılırsa hotspot.json'daki parola ESP firmware'ine yazılmalı (TEZGÂH).
# Çözümleme: parametre → ortam değişkeni → hotspot.json (ProgramData, yazılamazsa kullanıcının LOCALAPPDATA'sı) → ÜRET + kaydet.
$VarsayilanSsid = "PEMF-Gateway"
$HotspotConf = Join-Path $env:ProgramData 'PEMF_System\hotspot.json'
$HotspotConfKullanici = Join-Path $env:LOCALAPPDATA 'PEMF_System\hotspot.json'
# R4b-F.1 (a): açık erişim noktası PEMF'in değilse (kullanıcı kendi adıyla açmış) adı buraya — cihaz ekranı okur (system_router). Parola YAZILMAZ.
$HotspotDurumDosyalari = @((Join-Path $env:ProgramData 'PEMF_System\hotspot_durum.json'), (Join-Path $env:LOCALAPPDATA 'PEMF_System\hotspot_durum.json'))

# Sessiz calisma (endustri-standardi): konsola HICBIR SEY yazma — bu script logon'da + her 3dk
# calistigi icin konsola yazmak gorunur/flash pencereye yol acardi. Tani icin dosyaya logla (rotasyonlu).
$LogDir  = Join-Path $env:LOCALAPPDATA 'PEMF_System'
$LogFile = Join-Path $LogDir 'hotspot.log'
function Log([string]$m) {
    try {
        if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
        if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 524288) { Clear-Content -LiteralPath $LogFile -ErrorAction SilentlyContinue }
        "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m" | Add-Content -LiteralPath $LogFile -Encoding UTF8 -ErrorAction SilentlyContinue
    } catch {}
}

# D6.58 (B-10.204): basari gunlugu ISTENEN degeri ($Ssid) degil, Windows'un UYGULADIGI SSID ve bandi yazar. Eskiden AP yapilandirmasi
# hata verse de (bos catch) "Hotspot AKTIF: PEMF-Gateway (2.4GHz)" yaziliyordu; hotspot eski SSID / 5 GHz ile acilip ESP bobini
# baglanamiyordu ve gunluk bunu GIZLIYORDU. Kapi: tests/test_start_hotspot_AP_hatasi_GUNLUGE_ve_UYGULANAN_SSID_D6_58.py
function Get-PemfUygulananAp($Yonetici) {
    try {
        $c = $Yonetici.GetCurrentAccessPointConfiguration()
        $bant = 'bilinmiyor'
        try { if ($null -ne $c.Band) { $bant = "$($c.Band)" } } catch { $bant = "bilinmiyor ($_)" }
        return "SSID=$($c.Ssid), bant=$bant"
    } catch { return "uygulanan SSID/bant OKUNAMADI ($_)" }
}

# ── HOTSPOT YALNIZ PEMF ACIKKEN (sahip 2026-11-04) ──────────────────────────
# ARIZA (sahip makinesinde gozlendi): PEMF kapatilinca hotspot KAPANMIYORDU. PEMF-Hotspot gorevi logon + her 3 dk bu betigi
# PEMF'in calisip calismadigina BAKMADAN kosturuyordu → elle kapatilan hotspot bile 3 dk icinde geri geliyordu; kapatan yol yoktu.
# Artik: gorev `-BekciKipi` ile cagirir (backend yoksa DOKUNMAZ) ve baslatici backend'i durdurduktan sonra `-Kapat` cagirir.
# Backend sureci adi = PyInstaller exe'si (`runtime\PEMF_Backend\PEMF_Backend.exe`; servis kurulumunda da ayni ad).
# Kapilar: tests/test_start_hotspot_YALNIZ_PEMF_ACIKKEN_kapat_ve_bekci.py · launcher/core/src/flow.rs `hotspot_kapat`.
function Test-PemfBackendCalisiyor {
    return (@(Get-Process -Name 'PEMF_Backend' -ErrorAction SilentlyContinue).Count -gt 0)
}

# Yonetici = NetworkOperatorTetheringManager (testte sahte nesne) · Bekle = IAsyncOperation'i sonuca ceviren betik blogu.
# YALNIZ PEMF'in SSID'siyle acik hotspot kapatilir — kullanicinin baska adla actigi hotspot'a dokunulmaz.
function Stop-PemfHotspot($Yonetici, [string]$Ssid, [scriptblock]$Bekle) {
    if ("$($Yonetici.TetheringOperationalState)" -ne 'On') { return 'zaten kapali' }
    try { $uygulanan = [string]$Yonetici.GetCurrentAccessPointConfiguration().Ssid } catch { return "SSID okunamadi ($_) — dokunulmadi" }
    if ($uygulanan -ne $Ssid) { return "baska SSID ($uygulanan) — dokunulmadi" }
    $r = & $Bekle ($Yonetici.StopTetheringAsync())
    if ("$($r.Status)" -eq 'Success') { return "kapatildi (SSID=$uygulanan)" }
    return "kapatilamadi: $($r.Status) $($r.AdditionalErrorMessage)"
}

# ── R4b-F.1 (a): AÇIK ERİŞİM NOKTASI PEMF'İN Mİ? ────────────────────────────────────────────────────────────────────────────
# Kullanıcı Windows'ta KENDİ adıyla hotspot açmışsa betik "zaten aktif" deyip çıkar (parola üretmez / uygulamaz), kapanışta `-Kapat`
# "baska SSID — dokunulmadi" der. Eskiden cihaz ekranı bu ağ için PEMF parolasını ya da sonuç vermeyen "kapatıp yeniden açın"ı
# gösteriyordu. Artık açık AP'nin adı YALNIZ OKUNUR (yapılandırma / başlatma YOK) ve PEMF'in adı değilse hotspot_durum.json'a yazılır;
# PEMF'in adıysa dosya silinir; ad okunamadıysa dokunulmaz. Kapı: tests/test_R4bF1_hotspot_PEMF_acmadiysa_uc_durum_AYRI.py
function Get-PemfHotspotYoneticisi {
    try {
        Add-Type -AssemblyName System.Runtime.WindowsRuntime
        [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime] | Out-Null
        [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime] | Out-Null
        $cp = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
        if (-not $cp) { $cp = ([Windows.Networking.Connectivity.NetworkInformation]::GetConnectionProfiles() | Select-Object -First 1) }
        if (-not $cp) { return $null }
        return [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($cp)
    } catch { Log "Acik AP adi icin hotspot yoneticisi kurulamadi ($($_.Exception.GetType().Name))."; return $null }
}

function Get-PemfAcikSsid($Yonetici) {
    if ($null -eq $Yonetici) { return '' }
    try { return [string]$Yonetici.GetCurrentAccessPointConfiguration().Ssid } catch { return '' }
}

# Dönüş: 'pemf' (dosya silindi) | 'yabanci' (yazıldı) | 'yabanci-yazilamadi' | 'bilinmiyor' (ad okunamadı — dokunulmadı).
function Set-PemfAcikAgDurumu([string]$AcikSsid, [string]$Ssid, [string[]]$Dosyalar) {
    if (-not $AcikSsid) { return 'bilinmiyor' }
    if ($AcikSsid -ceq $Ssid) {
        foreach ($d in $Dosyalar) { Remove-Item -LiteralPath $d -Force -ErrorAction SilentlyContinue }
        return 'pemf'
    }
    foreach ($d in $Dosyalar) {
        try {
            $klasor = Split-Path -Parent $d
            if (-not (Test-Path -LiteralPath $klasor)) { New-Item -ItemType Directory -Path $klasor -Force -ErrorAction Stop | Out-Null }
            (@{ yabanciSsid = $AcikSsid } | ConvertTo-Json -Compress) | Set-Content -LiteralPath $d -Encoding UTF8 -ErrorAction Stop
            return 'yabanci'
        } catch { Log "hotspot_durum.json yazilamadi ($d): $($_.Exception.GetType().Name)" }
    }
    return 'yabanci-yazilamadi'
}

if ($BekciKipi -and -not (Test-PemfBackendCalisiyor)) {
    Log "Bekci: PEMF backend calismiyor — hotspot ACILMADI (yalniz PEMF acikken acik tutulur)."
    exit 0
}

# HU-242.1 (Y538): cihaz başına hotspot parolası — 16 karakter, karışmayan harf + rakam (56 simge, ~92 bit), kriptografik RNG.
function New-PemfHotspotParolasi {
    $abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
    $b = New-Object byte[] 16
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($b) } finally { $rng.Dispose() }
    return (-join ($b | ForEach-Object { $abc[[int]$_ % $abc.Length] }))
}

# HU-242.1: kimlik çözümü — parametre → ortam → hotspot.json (sırayla `Dosyalar`) → (`Uret` ise) ÜRET + ilk yazılabilir dosyaya kaydet.
# Dönüş @{ Ssid; Pass; Kaynak } (parametre | ortam | dosya | uretildi | uretildi-kaydedilemedi | yok). Parola GÜNLÜĞE ASLA yazılmaz.
function Get-PemfHotspotKimligi([string]$Ssid, [string]$Pass, [string[]]$Dosyalar, [string]$VarsayilanSsid, [switch]$Uret) {
    $kaynak = $(if ($Pass) { 'parametre' } else { '' })
    if (-not $Ssid -and $env:PEMF_HOTSPOT_SSID) { $Ssid = $env:PEMF_HOTSPOT_SSID }
    if (-not $Pass -and $env:PEMF_HOTSPOT_PASS) { $Pass = $env:PEMF_HOTSPOT_PASS; $kaynak = 'ortam' }
    foreach ($d in $Dosyalar) {
        if ($Ssid -and $Pass) { break }
        if (-not (Test-Path -LiteralPath $d)) { continue }
        try {
            $hc = Get-Content -LiteralPath $d -Raw -Encoding UTF8 | ConvertFrom-Json
            if (-not $Ssid -and $hc.ssid) { $Ssid = [string]$hc.ssid }
            if (-not $Pass -and $hc.pass) { $Pass = [string]$hc.pass; $kaynak = 'dosya' }
        } catch { Log "hotspot.json okunamadi ($d): $($_.Exception.GetType().Name)" }
    }
    if (-not $Ssid) { $Ssid = $VarsayilanSsid }
    if (-not $Pass -and $Uret) {
        $Pass = New-PemfHotspotParolasi
        $kaynak = 'uretildi-kaydedilemedi'
        foreach ($d in $Dosyalar) {
            try {
                $klasor = Split-Path -Parent $d
                if (-not (Test-Path -LiteralPath $klasor)) { New-Item -ItemType Directory -Path $klasor -Force -ErrorAction Stop | Out-Null }
                (@{ ssid = $Ssid; pass = $Pass } | ConvertTo-Json -Compress) | Set-Content -LiteralPath $d -Encoding UTF8 -ErrorAction Stop
                $kaynak = 'uretildi'
                Log "Hotspot parolasi: cihaz basina URETILDI ve kaydedildi ($d) - telefonlar parolayi cihaz ekranindan okur."
                break
            } catch { Log "hotspot.json yazilamadi ($d): $($_.Exception.GetType().Name)" }
        }
        if ($kaynak -ne 'uretildi') { Log "UYARI: hotspot parolasi KAYDEDILEMEDI - bu acilis icin gecici (her acilista degisir)." }
    }
    if (-not $kaynak) { $kaynak = 'yok' }
    return @{ Ssid = $Ssid; Pass = $Pass; Kaynak = $kaynak }
}

# ── Hotspot bizde mi? ────────────────────────────────────────────────────────
# SAHA 2026-09-08: iki klinik makinesi AYNI SSID'yi yayinlar (sahip karari — ESP firmware sabit).
# Ikinci makine, Windows'un kayitli "PEMF-Gateway" istemci profiliyle BIRINCININ hotspot'una
# katilinca 192.168.137.x'i DHCP'DEN alir; eski kontrol ("192.168.137.* var mi") bunu KENDI
# hotspot'u sanip atliyordu -> o makinenin bobinleri oteki makineye bagalaniyor, mDNS adi
# cakisiyordu ("mDNS adi cakisti" uyarisi). Hotspot'un BIZDE oldugunun kaniti YALNIZ ICS ana
# bilgisayar adresidir: 192.168.137.1 ve DHCP-DISI (Manual/WellKnown) kaynak. DHCP kaynakli
# 192.168.137.x = bu makine baska bir PEMF-Gateway'e ISTEMCI. Kapi: tests/test_hotspot_kardes_istemci_tespiti.py
function Test-PemfHotspotDurumu {
    $adresler = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -like '192.168.137.*' })
    $sahip = @($adresler | Where-Object { $_.IPAddress -eq '192.168.137.1' -and "$($_.PrefixOrigin)" -ne 'Dhcp' })
    if ($sahip.Count -gt 0) { return [pscustomobject]@{ Durum = 'sahip'; Ip = [string]$sahip[0].IPAddress; Arayuz = "$($sahip[0].InterfaceAlias)" } }
    $istemci = @($adresler | Where-Object { "$($_.PrefixOrigin)" -eq 'Dhcp' })
    if ($istemci.Count -gt 0) { return [pscustomobject]@{ Durum = 'istemci'; Ip = [string]$istemci[0].IPAddress; Arayuz = "$($istemci[0].InterfaceAlias)" } }
    return [pscustomobject]@{ Durum = 'yok'; Ip = ''; Arayuz = '' }
}
# R4-A.1: parola çözümünden ÖNCE ve TEK KEZ ölçülür (üretim ile uygulama aynı ölçüme bakar). -Kapat duruma bakmaz.
$durum = $(if ($Kapat) { $null } else { Test-PemfHotspotDurumu })

# ── SSID/parola çözümle (HU-242.1; bkz. başlık) — KAPAT / KONTROL parola ÜRETMEZ (yalnız SSID'ye bakar) ──────────────────
# R4-A.1: hotspot BİZDE açıkken de ÜRETİLMEZ. Açık AP aşağıda atlanır (yeniden yapılandırılmaz); güncelleme eski parolayla açık hotspot
# bırakabilir → üretilseydi cihaz ekranı ÇALIŞMAYAN parolayı gösterirdi. Hotspot kapanınca (PEMF kapanışı / boşta kalma) sonraki koşu
# üretir ve AYNI koşuda uygular; ekran o ana dek nedeni söyler (`/api/gateway/status` hotspotParolaBekliyor).
# Kapı: tests/test_R242R4_A1_acik_hotspotta_parola_URETILMEZ_PS51.py
$parolaUret = -not ($Kapat -or $Kontrol) -and $durum.Durum -ne 'sahip'
$kimlik = Get-PemfHotspotKimligi -Ssid $Ssid -Pass $Pass -Dosyalar @($HotspotConf, $HotspotConfKullanici) `
    -VarsayilanSsid $VarsayilanSsid -Uret:$parolaUret
$Ssid = $kimlik.Ssid
$Pass = $kimlik.Pass
Log "Hotspot kimligi: SSID=$Ssid, parola kaynagi=$($kimlik.Kaynak)"
# WPA2 asgari uzunluk (8) — kisa parola ConfigureAccessPointAsync'i sessizce dusurur.
if ($Pass -and $Pass.Length -lt 8) { Log "UYARI: parola 8 karakterden kisa; WPA2 reddedebilir."; }

# ── KAPAT (baslatici backend'i durdurduktan sonra; bkz. "HOTSPOT YALNIZ PEMF ACIKKEN") ─────────────
# Baska bir PEMF backend'i hala calisiyorsa (ikinci baslatici / servis kurulumu) hotspot ONUNDUR → acik kalir.
if ($Kapat) {
    if (Test-PemfBackendCalisiyor) { Log "Kapat: PEMF backend hala calisiyor — hotspot ACIK birakildi."; exit 0 }
    try {
        Add-Type -AssemblyName System.Runtime.WindowsRuntime
        $asTaskKapat = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
            $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
        [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime] | Out-Null
        [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime] | Out-Null
        $sonucTuru = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]
        $cp = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
        if (-not $cp) { $cp = ([Windows.Networking.Connectivity.NetworkInformation]::GetConnectionProfiles() | Select-Object -First 1) }
        if (-not $cp) { Log "Kapat: ag profili yok — hotspot yoneticisi kurulamadi, dokunulmadi."; exit 0 }
        $mgr = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($cp)
        $bekle = { param($t) $nt = $asTaskKapat.MakeGenericMethod($sonucTuru).Invoke($null, @($t)); $nt.Wait(-1) | Out-Null; $nt.Result }
        Log "Kapat: $(Stop-PemfHotspot $mgr $Ssid $bekle)"
    } catch {
        # Acilisin netsh yedegiyle (eski surucu) acilmis olabilir → ayni yolla kapat (zararsiz: calismiyorsa yalniz bilgi doner).
        Log "Kapat: Mobile Hotspot API hatasi ($_) → netsh denenecek."
        $res = (netsh wlan stop hostednetwork 2>&1) -join ' '
        Log "Kapat: netsh hostednetwork: $res"
    }
    exit 0
}

# ── Zaten aktif mi? (ölçüm yukarıda, parola çözümünden önce) ──────────────────
if ($durum.Durum -eq 'sahip') {
    Log "Hotspot zaten aktif ($($durum.Ip)) — atlandı."
    if (-not $Pass) { Log "Cihaza ozel parola henuz URETILMEDI: acik hotspot onceki parolasiyla surer; kapandiktan sonraki acilista uretilir ve uygulanir." }
    # R4b-F.1 (a): açık AP'nin adı YALNIZ OKUNUR (Kontrol kipi yalnız tespit — dosyaya da yazmaz).
    if (-not $Kontrol) {
        $acikSsid = Get-PemfAcikSsid (Get-PemfHotspotYoneticisi)
        $agDurumu = Set-PemfAcikAgDurumu -AcikSsid $acikSsid -Ssid $Ssid -Dosyalar $HotspotDurumDosyalari
        Log "Acik erisim noktasi: $agDurumu$(if ($agDurumu -like 'yabanci*') { " (SSID=$acikSsid) - PEMF parolasi bu agda GECMEZ; cihaz ekrani nedenini soyler" })"
    }
    if ($Kontrol) { Write-Output "DURUM=sahip" }
    exit 0
}
if ($durum.Durum -eq 'istemci') {
    Log "UYARI: bu makine BASKA bir PEMF-Gateway hotspot'una ISTEMCI olarak bagli ($($durum.Ip), arayuz: $($durum.Arayuz)) — kendi hotspot'u yine de baslatiliyor. Bobinlerin BU makineye baglanmasi icin oteki agdan ayrilin (netsh wlan disconnect) ya da istemci profilini silin (netsh wlan delete profile name=$Ssid). Otomatik yeniden katilim kapatiliyor (connectionmode=manual)."
    # Gateway makinesi kardesinin SSID'sine bir daha KENDILIGINDEN katilmasin (mevcut baglantiyi KOPARMAZ).
    # -Kontrol yalniz tespit: hicbir sey degistirmez.
    if (-not $Kontrol) { try { netsh wlan set profileparameter name="$Ssid" connectionmode=manual 2>&1 | Out-Null } catch {} }
}
if ($Kontrol) { Write-Output "DURUM=$($durum.Durum)"; exit 0 }

$useNetsh = $false
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    $asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
    function AwaitResult($t, $rt) { $at = $asTaskGeneric.MakeGenericMethod($rt); $nt = $at.Invoke($null, @($t)); $nt.Wait(-1) | Out-Null; $nt.Result }
    function AwaitAction($t) { $nt = $asTaskAction.Invoke($null, @($t)); $nt.Wait(-1) | Out-Null }

    [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime] | Out-Null
    [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime] | Out-Null

    $cp = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
    if (-not $cp) { $cp = ([Windows.Networking.Connectivity.NetworkInformation]::GetConnectionProfiles() | Select-Object -First 1) }
    if (-not $cp) { Log "Ağ profili yok → netsh denenecek."; $useNetsh = $true }
    else {
        $mgr = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($cp)
        try {
            $cfg = $mgr.GetCurrentAccessPointConfiguration()
            # DENETİM 2026-08-04: AP yapılandırması KOŞULSUZ yeniden yazılıyordu → operatörün
            # Windows Ayarlar'dan koyduğu cihaza-özel parola, ilk boşta-kalma (ICS ~4 dk) döngüsünde
            # sessizce eski değere DÖNÜYORDU. Artık yalnız GERÇEKTEN farklıysa yaz.
            # DENETIM 2026-08-04 (P2): band zorlamasi `if ($needCfg)` BLOGUNUN ICINDEYDI. SSID+parola
            # zaten esitse (ilk basarili yapilandirmadan SONRAKI HER kosu = kararli durum) 2.4GHz
            # zorlamasi HIC calismiyordu. Band disaridan degisebiliyor (Ayarlar > Mobil erisim
            # noktasi > Band, ya da surucu/Windows Update sonrasi AP konfigurasyonunun sifirlanmasi)
            # ve 5 GHz'e dusen AP'ye ESP32 bobinleri (6-8) BAGLANAMAZ — yalniz 2.4GHz destekler.
            # Band artik KARSILASTIRMAYA dahil; property yoksa (eski WinRT) karsilastirma atlanir.
            $wantBand = $null
            try { $wantBand = [Windows.Networking.NetworkOperators.TetheringWiFiBand]::TwoPointFourGigahertz } catch {}
            $bandYanlis = $false
            if ($null -ne $wantBand) {
                try { $bandYanlis = ($cfg.Band -ne $wantBand) } catch { $bandYanlis = $false }
            }
            $needCfg = ($cfg.Ssid -ne $Ssid) -or ($cfg.Passphrase -ne $Pass) -or $bandYanlis
            if ($needCfg) {
                $cfg.Ssid = $Ssid
                $cfg.Passphrase = $Pass
                if ($null -ne $wantBand) { try { $cfg.Band = $wantBand } catch {} }  # ESP32 = 2.4GHz
                AwaitAction ($mgr.ConfigureAccessPointAsync($cfg))
                Log "AP yapilandirmasi guncellendi (SSID=$Ssid, band-duzeltme=$bandYanlis)."
            } else { Log "AP yapilandirmasi zaten dogru — dokunulmadi." }
        } catch {
            # D6.58: eskiden BOS catch — hata kayboluyor, hotspot Windows'taki eski SSID / bantla aciliyordu.
            Log "UYARI: AP yapilandirmasi okunamadi / uygulanamadi ($_) — hotspot Windows'taki MEVCUT SSID / bantla acilacak; ESP bobini baglanamayabilir. Elle: Ayarlar > Ag ve Internet > Mobil erisim noktasi (SSID=$Ssid, bant 2.4 GHz)."
        }
        if ($mgr.TetheringOperationalState -ne 'On') {
            # LattePanda 3 = Intel AX201 → WinRT TEK yol (hosted-network YOK). Radyo init / internet-profili
            # gecikmesinde StartTetheringAsync ilk denemede non-Success dönebilir (özellikle offline klinikte
            # GetInternetConnectionProfile null) → birkaç kez dene ki AP yine de açılsın.
            $ok = $false
            for ($try = 1; $try -le 4 -and -not $ok; $try++) {
                $r = AwaitResult ($mgr.StartTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
                if ($r.Status -eq 'Success') { Log "Hotspot AKTİF: $(Get-PemfUygulananAp $mgr)"; $ok = $true }
                else { Log "Deneme $try/4 — durum: $($r.Status) $($r.AdditionalErrorMessage)"; Start-Sleep 3 }
            }
            if (-not $ok) { Log "WinRT 4 denemede başlatamadı → netsh fallback (AX201'de desteklenmez)"; $useNetsh = $true }
        }
        else { Log "Hotspot zaten On: $(Get-PemfUygulananAp $mgr)" }
        # R4b-F.1 (a): yapılandırma uygulanamadıysa (D6.58) AP Windows'taki BAŞKA adla açılmış olabilir → ekran PEMF parolasını göstermesin.
        if (-not $useNetsh) { Log "Acik erisim noktasi: $(Set-PemfAcikAgDurumu -AcikSsid (Get-PemfAcikSsid $mgr) -Ssid $Ssid -Dosyalar $HotspotDurumDosyalari)" }
    }
}
catch { Log "Mobile Hotspot API hatası: $_ → netsh denenecek."; $useNetsh = $true }

# Eski WiFi sürücüleri için HostedNetwork fallback (modern sürücülerde desteklenmeyebilir)
if ($useNetsh) {
    netsh wlan set hostednetwork mode=allow ssid="$Ssid" key="$Pass" | Out-Null
    $res = (netsh wlan start hostednetwork 2>&1) -join ' '
    Log "netsh hostednetwork: $res"
    # R4b-F.1 (a): barındırılan ağ PEMF'in adıyla kurulur → önceki "başka ad" kaydı kalkar.
    [void](Set-PemfAcikAgDurumu -AcikSsid $Ssid -Ssid $Ssid -Dosyalar $HotspotDurumDosyalari)
}

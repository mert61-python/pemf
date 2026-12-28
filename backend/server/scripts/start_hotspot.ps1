# =============================================================================
# PEMF — PEMF-Gateway Windows Mobile Hotspot başlatıcı (ESP bobinleri buna bağlanır).
# -----------------------------------------------------------------------------
# Windows Mobile Hotspot API KULLANICI OTURUMU ister (LocalSystem servisi/session-0
# başlatamaz). Bu yüzden setup_services.ps1 bunu (1) logon Scheduled Task'a kaydeder
# (her açılışta kullanıcı oturumunda çalışır) + (2) kurulumda bir kez çalıştırır.
# HU-242.1 (Y538): parola CİHAZ BAŞINA, ilk açılışta üretilir (aşağıdaki ÇÖZÜMLEME notu) — kodda açık değer YOK.
# SHP-4: parola OKUNUR (5 sık kelime + 2 rakam; New-PemfHotspotParolasi); telefon cihaz ekranındaki karekodu okutur (parola yazılmaz).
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

# DS-09 (K-e35): betiğin TOPLAM süresi — kilit beklemesi + bütün Windows (WinRT) beklemeleri + yeniden denemeler. Arka uç açılışta betiği
# 120 sn'de keser (`backend_service._start_hotspot_safe`); tek tek sınırların toplamı ~172 sn'ye çıkabiliyordu. Kalan ~20 sn: kabuk açılışı + netsh.
$ToplamButceMs = 100000
$PemfSaat = [System.Diagnostics.Stopwatch]::StartNew()
# Y782: süre doldu ama açma sürüyor (Windows'un isteği ya da kilidi tutan öteki koşu) → HATA değil, "hâlâ açılıyor"
# (`pemf_backend.network.hotspot_opening`). Çıkış: 0 = açık / yapılacak yok · 1 = açılamadı · bu kod = hâlâ açılıyor.
$HalaAciliyorKodu = 3
function Get-PemfKalanMs { return [int][Math]::Max(0, $ToplamButceMs - $PemfSaat.ElapsedMilliseconds) }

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
# baglanamiyordu ve gunluk bunu GIZLIYORDU. Kapi: backend/server/tests/test_start_hotspot_AP_hatasi_GUNLUGE_ve_UYGULANAN_SSID_D6_58.py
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
# Kapilar: backend/server/tests/test_start_hotspot_YALNIZ_PEMF_ACIKKEN_kapat_ve_bekci.py · launcher/core/src/flow.rs `hotspot_kapat`.
function Test-PemfBackendCalisiyor {
    return (@(Get-Process -Name 'PEMF_Backend' -ErrorAction SilentlyContinue).Count -gt 0)
}
# DS-09 (GY-1): koşu BAŞLARKEN çalışan backend bu arada kapandı mı? Kilit beklerken ya da ağ açılırken PEMF kapanırsa ağ açılmaz / geri kapatılır.
# Backend'siz başlayan koşu (kurulum betiği, elle çalıştırma) bu denetime girmez.
$ArkaUcVardi = Test-PemfBackendCalisiyor
function Test-PemfArkaUcKapandi { return $ArkaUcVardi -and -not (Test-PemfBackendCalisiyor) }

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
# PEMF'in adıysa dosya silinir; ad okunamadıysa dokunulmaz. Kapı: backend/server/tests/test_R4bF1_hotspot_PEMF_acmadiysa_uc_durum_AYRI.py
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

# Dönüş: 'pemf' (dosya silindi) | 'pemf-eski-kayit-silinemedi' | 'yabanci' (yazıldı) | 'yabanci-yazilamadi' | 'bilinmiyor' (ad okunamadı — dokunulmadı).
# INC-E-8 (G4a-3): başka Windows hesabının ProgramData'ya yazdığı kayıt bu hesaptan SİLİNEMEZ (oluşturan sahip; Users yalnız okur) ve hata
# sessizdi → ekran PEMF'in kendi ağı açıkken de "başka erişim noktası açık" diyordu. Artık silme sonucu denetlenir; kalan varsa kullanıcı
# kopyasına (LOCALAPPDATA) DAHA YENİ bir "yabancı yok" işareti yazılır — cihaz ekranı (system_router) kayıtların EN YENİSİNE bakar.
function Set-PemfAcikAgDurumu([string]$AcikSsid, [string]$Ssid, [string[]]$Dosyalar) {
    if (-not $AcikSsid) { return 'bilinmiyor' }
    if ($AcikSsid -ceq $Ssid) {
        $kalan = @()
        foreach ($d in $Dosyalar) {
            if (-not (Test-Path -LiteralPath $d)) { continue }
            try { Remove-Item -LiteralPath $d -Force -ErrorAction Stop }
            catch { $kalan += $d; Log "hotspot_durum.json silinemedi ($d): $($_.Exception.GetType().Name)" }
        }
        if ($kalan.Count -eq 0) { return 'pemf' }
        $isaret = $Dosyalar[-1]
        try {
            $klasor = Split-Path -Parent $isaret
            if (-not (Test-Path -LiteralPath $klasor)) { New-Item -ItemType Directory -Path $klasor -Force -ErrorAction Stop | Out-Null }
            '{"yabanciSsid":null}' | Set-Content -LiteralPath $isaret -Encoding UTF8 -ErrorAction Stop
        } catch { Log "hotspot_durum.json isareti yazilamadi ($isaret): $($_.Exception.GetType().Name)" }
        return 'pemf-eski-kayit-silinemedi'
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

# DS-09 (K-e35): açık PEMF ağının GERÇEK parolası dosyadakiyle (= cihaz ekranında görünenle) aynı mı? $true | $false | $null (okunamadı —
# iddia yok). Parola GÜNLÜĞE yazılmaz.
function Test-PemfParolaUygulandi($Yonetici, [string]$Ssid, [string]$Pass) {
    try { $c = $Yonetici.GetCurrentAccessPointConfiguration() } catch { return $null }
    if (-not $c.Passphrase) { return $null }
    return ([string]$c.Ssid -ceq $Ssid) -and ([string]$c.Passphrase -ceq $Pass)
}
# Aynı DEĞİLSE (ayar süresinde bitmedi / uygulanamadı) kayda işaret konur: ekran çalışmayan parolayı ve karekodunu göstermez, "önceki
# parolasıyla açık, kapatıp yeniden açın" der (`hotspotParolaBekliyor`). İşareti sonraki doğru açılış kaldırır (`Set-PemfAcikAgDurumu`).
function Set-PemfParolaIsareti($Yonetici, [string]$Ssid, [string]$Pass, [string[]]$Dosyalar) {
    if (-not $Pass -or (Test-PemfParolaUygulandi $Yonetici $Ssid $Pass) -ne $false) { return }
    Log "UYARI: PEMF agi dosyadakinden FARKLI bir parolayla acik - cihaz ekrani parola gostermez; ag kapanip yeniden acilinca dogrusu uygulanir."
    foreach ($d in $Dosyalar) {
        try {
            '{"yabanciSsid":null,"parolaUyusmuyor":true}' | Set-Content -LiteralPath $d -Encoding UTF8 -ErrorAction Stop
            return
        } catch { Log "hotspot_durum.json isareti yazilamadi ($d): $($_.Exception.GetType().Name)" }
    }
}

if ($BekciKipi -and -not (Test-PemfBackendCalisiyor)) {
    Log "Bekci: PEMF backend calismiyor — hotspot ACILMADI (yalniz PEMF acikken acik tutulur)."
    exit 0
}

# INC-E-8 (G4a-1): `PEMF_HOTSPOT=0` (operatörün belgelenen kapatma yolu — backend `_start_hotspot_safe` AYNI kural: kırpılmış değer "0" / "false" /
# "False", büyük / küçük harfe DUYARLI) bekçi görevinde de geçerli. Eskiden bekçi değişkeni okumuyor, PEMF-Gateway'i PEMF'in parolasıyla
# açmayı sürdürüyordu; ekran ise "bu kurulumda PEMF açmıyor" diyordu. Görev kullanıcı ortamıyla koşar; `setx` ile sonradan konan değer yeni
# oturuma dek süreç ortamında olmayabilir → kullanıcı, sonra makine ortamı da okunur (Get-ItemProperty).
function Test-PemfHotspotKapali {
    $deger = $env:PEMF_HOTSPOT
    if ($null -eq $deger) {
        foreach ($k in 'HKCU:\Environment', 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment') {
            try { $v = (Get-ItemProperty -LiteralPath $k -Name 'PEMF_HOTSPOT' -ErrorAction Stop).PEMF_HOTSPOT } catch { $v = $null }
            if ($null -ne $v) { $deger = [string]$v; break }
        }
    }
    return ($null -ne $deger) -and ($deger.Trim() -cin @('0', 'false', 'False'))
}
if ($BekciKipi -and (Test-PemfHotspotKapali)) {
    Log "Bekci: PEMF_HOTSPOT kapali — hotspot ACILMADI (bu kurulumda PEMF cihaz Wi-Fi'sini acmaz)."
    exit 0
}

# HU-242.1 (Y538): cihaz başına hotspot parolası, kriptografik RNG. SHP-4 (sahip 21-12: "bu şifre ne Allah aşkına, hiç kullanıcı dostu
# değil"): 2.4.2'nin 16 karakterlik rastgele parolası yerine OKUNUR parola — 5 sık Türkçe kelime (Türkçe karaktersiz, küçük harf; 1024
# kelimelik liste = kelime başına 10 bit) + 2 rakam, tireyle: ör. "kedi-limon-bulut-elma-defne-47". Birincil yol karekod (parola yazılmaz,
# cihaz ekranı "Telefonu bu Wi-Fi'ye bağla"); okunur biçim elle yazmak içindir. UZUNLUK WPA2 ÇEVRİMDIŞI KIRMA HESABIYLA: yakalanan el
# sıkışması / PMKID ile her deneme PBKDF2-SHA1 4096 tur; tek üst düzey GPU ≈ 2,5 milyon deneme / sn (2^21,3). 1024^5 × 100 = 2^56,6
# olasılık → tam tarama ~1430, ortalama ~710 GPU-yılı. YETMEYENLER (tam tarama; bu ağda düz HTTP LAN trafiği var): 8 haneli rakam 2^26,6
# (~40 sn) · 3 kelime + 2 rakam 2^36,6 (~12 sa) · 4 kelime + 2 rakam 2^46,6 (~1,4 GPU-yılı; 100 GPU ile ~5 gün). Seçim YANSIZ: kelime = 2 bayt % 1024 (65536 tam
# bölünür), rakam = bayt < 200 reddederek örnekleme. Kapı: backend/server/tests/test_SHP4_hotspot_okunur_parola_ve_karekod.py
function New-PemfHotspotParolasi {
    $kelimeler = @(@'
abajur abant abla ada adana adres aerobik afyon ahenk ahtapot ahududu aile akasya akbaba akdeniz akik akordeon akraba aksaray
alageyik alanya albatros alev alfabe alp alpaka amasra amasya amazon ambar amber amca ametist ampul anahtar ananas anka ankara
anne antalya anten antik antilop ardahan armut aroma arp artvin asa asil aslan assos asteroit astronot atina atlas atmaca avize
avlu avokado avukat ayder ayna ayran ayva baba badem bahar bakkal bakla baklava bal bale balina balkon balon bambu bamya banjo
banka banyo barbunya bardak basit basket batman bavul bayburt bayrak bayram bebek bej benzin berber bere berjer berlin bern
berrak beste besteci beton beyaz beyzbol bez bezelye biber biberiye bilardo bilecik bilet bilezik bilge bilgi bilim bilmece
bilye bitlis bizon bodrum boks bolu bora borazan bordo bornoz bostan bot boya boza brokoli bronz buhar bulgur bulut bulutlu
bulvar burdur bursa burun buz buzlu buzul cadde cam ceket cenevre cevap ceviz ceyhan ceylan cezve cin cips cirit civciv cuma
daire dakika dal dalga dama dana dans dantel dar darbuka dart davet davul dede define defne defter delta demir demirci demlik
denge dengeli deniz denizci denizli depo dere derece dereotu dergi deri derin ders destan deterjan dev deve dicle dil diploma
divan dokuma dolap dolma dolu domates dondurma dost dostluk dublin duman durak dut duvar ebru eczane edirne efe efes eflatun
efsane ege egzotik ejderha ekim ekmek ekran ekvator elbise eldiven elma elmas emek enerji enginar erciyes erik erzincan erzurum
eski eskrim espri etek etiket ezgi ezogelin fabrika far fare fasulye fayans fener feribot fermuar festival fethiye fidan fikir
fil file filiz film fincan firuze fiskiye flama flamingo fok fren frezya frizbi futbol galaksi gar garson gaz gazete gazoz gece
gediz gelincik gemi gergedan geyik gezegen gezi giresun gitar gizli gofret gol golf gong grafit gram granit greyfurt gri hacivat
hafif hafta hakem haki hakim hala halat halay hamak hamam hamsi hamur han hareket harf harika harita harran hat hatay havlu
havuz hayal hazine haziran hece hedef hediye helva hentbol hesap heykel hikaye himalaya hindi horon horoz hortum hurma ibrik
iguana ihlamur iklim iletki ilgaz ilham ilkbahar imbat ince incelik inci incir inek ipek iplik iris iskele iskender ispanak
isparta ispinoz istakoz istanbul istasyon itfaiye ivme izmir jaguar judo kabak kablo kadeh kadife kafe kahire kahkaha kahraman
kahve kaju kakao kalamar kalay kale kalem kalfa kalkan kamelya kamera kamp kamyon kanal kanarya kanca kanepe kanguru kano kantar
kanun kanyon kaplan kaptan kar karaca karaman karanfil karate karayel karbon kardelen kare karga karides karnaval karne karpuz
kars kart kartal karton kasaba kase kasiyer katmer kavak kaval kavanoz kavun kavurma kaya kayak kaykay kaymak kaynak kayseri kaz
kazak kazma kebap kedi kefal kefir kehribar kek kekik keklik kelebek kelime keman kemer kent kereviz kermes kervan kese kesir
keskin kestane keten kevgir keyif kibar kibrit kil kilim kilis kilit kimyon kiraz kiremit kirpi kitap kivi klarnet klavye koala
kocaeli koku kolay kolon kolonya koltuk kolye komodin komposto konak koni konser konsol konya kor korna koro kova koy koyun
kraker kravat krem krep kriket kristal krom kubbe kukla kule kum kumbara kumlu kumpir kumru kumsal kunduz kupa kurabiye kurdele
kurt kutlama kutu kutup kuvars kuvvet kuyumcu kuzen kuzgun kuzu labirent lacivert ladin lahana lahmacun lale lama lamba lastik
lav lavanta leblebi leopar levrek leylak leylek lezzet lila liman limon limonata litre lizbon lodos lokanta lokum londra lor
losyon lotus macera madalya madenci madrid mahalle makara makarna makas malatya manav manda mandolin mango manisa manolya mantar
marangoz maraton mardin marimba market marmara marmaris marmelat mars mart marul masa masal mat matara matkap mavi maya maymun
mektup melodi meltem memur menderes mendil menemen menzil merak mercan mercek mercimek merdane merdiven mermer mersin meteor
metre metro mevsim mey meydan meyve mezgit midyat midye milano mimar mimoza minder minik misket mizah model modern mont mor
morina mors moskova motor mozaik mum muson mutfak mutlu muz nadir nakarat nane napoli nar nazik nebula nehir nemrut nergis net
ney nezaket nikel nil nine nisan nohut nokta nota numara ocak oda oduncu oklava okul okyanus olgun olta omlet opal opera orak
oran ordu orka orkestra orkide orkinos orman ortanca oslo osmaniye otel otlak otopark otoyol ova oyun oyuncak oyuncu paket
palamut palmiye palto pamuk pancar panda pantolon papatya para paris park parke parlak pasta patates paten patika pazar pekin
pekmez pelikan pembe pencere penguen pense perde pergel peri pervane peynir pide pijama piknik pil pilates pilav pilot piramit
piyano pizza plan plastik platin polis polka polo porselen porsuk portakal posta postane poyraz prag pratik priz prizma proje
puding puf pul puma pusula radar radyo raf rakam raket rakun rehber rende renk renkli resim ressam revani reyhan ringa ritim
rize robot roka roket roma roman rota rozet rumba saat sabah sabit sabun sade safir safran sahan sahil sahne sahra sakarya sakin
salam salata salep salon salsa samba samsun samur sanat sancak sandal sandalet sandalye saniye sansar santur sapanca saray
sardalya sardunya sarma saten saz sazan sebze sedir sehpa sekreter semaver sepet sera seramik sergi serin sert servi ses sessiz
sevgi sevgili sevilla sevimli seyhan side sihir sihirbaz siirt silecek silgi silindir simit sincap sinema sinop sirk sirke sis
sistem sivas sivri siyah soda sofra sokak solo solucan somon somun sonar sonbahar soru soylu sporcu stadyum sucuk susam tabak
tablo tabure tahin taht tahta taksi takvim talih tan tanbur tango tantuni tarak tarhana tarih tarla tat tatil tava tavan tavla
tavuk tavus tay tayfun taze tef teke tekerlek tekne telefon teleskop temel temiz temmuz tencere tenis tepe tepsi terazi tere
terlik terminal termos terzi testere testi teyze tilki timsah titan tiyatro tohum toka tokat tokyo tombul ton top topaz toplama
toprak torba tornado toros torun tost tozlu trabzon tramvay tren trompet tropik truva tuba tulum tulumba tuna turkuaz turna turp
turuncu tutulma tuval tuz tuzlu ufuk ulu umut uskumru uslu usta uydu uyum uzay uzun vadi vaha valiz vals van vanilya vapur vasak
vazo venedik vida vites vitrin viyana viyola voleybol volga volkan yakut yalova yapboz yaprak yarasa yasemin yat yatak yay yayla
yaz yazar yelek yelken yem yeni yetkin yoga yol yolculuk yorgan yosun yozgat yumurta yunus yuvarlak zafer zambak zar zarafet
zarf zarif zebra zeka zeki zemin zencefil zengin zeplin zevk zeybek zeytin zil zincir zinde zirve zurna
'@ -split '\s+' | Where-Object { $_ })
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $parca = New-Object System.Collections.Generic.List[string]
        $b = New-Object byte[] 2
        for ($i = 0; $i -lt 5; $i++) {
            $rng.GetBytes($b)
            $parca.Add($kelimeler[((([int]$b[0]) -shl 8) -bor [int]$b[1]) % $kelimeler.Count])
        }
        $r = New-Object byte[] 1
        do { $rng.GetBytes($r) } while ($r[0] -ge 200)
        $parca.Add(('{0:D2}' -f ([int]$r[0] % 100)))
    } finally { $rng.Dispose() }
    return ($parca -join '-')
}

# HU-242.1: kimlik çözümü — parametre → ortam → hotspot.json (sırayla `Dosyalar`) → (`Uret` ise) ÜRET + ilk yazılabilir dosyaya kaydet.
# Dönüş @{ Ssid; Pass; Kaynak } (parametre | ortam | dosya | goc | uretildi | uretildi-kaydedilemedi | yok). Parola GÜNLÜĞE ASLA yazılmaz.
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
            if (-not $Pass -and $hc.pass) { $Pass = [string]$hc.pass; $kaynak = 'dosya'; $parolaDosyasi = $d; $dosyaSsid = [string]$hc.ssid }
        } catch { Log "hotspot.json okunamadi ($d): $($_.Exception.GetType().Name)" }
    }
    if (-not $Ssid) { $Ssid = $VarsayilanSsid }
    # SHP-4 GÖÇÜ: 2.4.2'nin rastgele parolası (16 karakter, karışmayan harf + rakam) BİR KEZ okunur biçime çevrilir — YALNIZ üretim izni
    # varken (hotspot bizde açık DEĞİL — R4-A.1; Kapat / Kontrol değil) ve parola DOSYADAN geldiyse (parametre / ortam / başka biçimdeki
    # elle konmuş parolaya dokunulmaz). Yeni parola AYNI koşuda uygulanır (ana akış); bağlı telefonların Wi-Fi'si bir kez düşer, karekodla
    # yeniden bağlanırlar (sürüm notu, K6). Kaydedilemezse eski parola SÜRER (her açılışta değişen geçici parola daha kötü). Parola GÜNLÜĞE yazılmaz.
    # INC-E-7 (E:G4a erken incelemesi G4a-2): yeni parola dosyaya AP'ye UYGULANDIKTAN SONRA yazılır (`Save-PemfHotspotGocu`) — eskiden önce
    # yazılıyordu; ConfigureAccessPointAsync düşerse (D6.58) AP eski parolayla açılır, ekran / karekod ÇALIŞMAYAN yeni parolayı verirdi. Burada
    # yalnız dosyanın YAZILABİLİR olduğu yoklanır (değişmez); yazılamazsa göç hiç başlamaz (eski parola sürer).
    $goc = $null
    if ($kaynak -eq 'dosya' -and $Uret -and $Pass -cmatch '^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789]{16}$') {
        try {
            $akis = [System.IO.File]::Open($parolaDosyasi, 'Open', 'ReadWrite')
            $akis.Dispose()
            $dSsid = $(if ($dosyaSsid) { $dosyaSsid } else { $Ssid })
            $goc = @{ Dosya = $parolaDosyasi; Ssid = $dSsid; EskiPass = $Pass }
            $Pass = New-PemfHotspotParolasi
            $kaynak = 'goc'
        } catch { Log "UYARI: hotspot parolasi okunur bicime CEVRILEMEDI ($parolaDosyasi): $($_.Exception.GetType().Name) - eski parola surer." }
    }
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
    return @{ Ssid = $Ssid; Pass = $Pass; Kaynak = $kaynak; Goc = $goc }
}

# INC-E-7: göçün yeni parolası AP'ye UYGULANDIKTAN sonra dosyaya yazılır (bir kez). Yazılamazsa AP yeni parolada kalır → uyarı (dosya yoklandığı
# için nadir; sonraki koşu göçü yeniden dener ve dosyayla AP'yi eşitler). Parola GÜNLÜĞE yazılmaz.
function Save-PemfHotspotGocu($Kimlik) {
    $g = $Kimlik.Goc
    if (-not $g -or $g.Kaydedildi) { return }
    try {
        (@{ ssid = $g.Ssid; pass = $Kimlik.Pass } | ConvertTo-Json -Compress) | Set-Content -LiteralPath $g.Dosya -Encoding UTF8 -ErrorAction Stop
        $g.Kaydedildi = $true
        Log "Hotspot parolasi: 2.4.2 bicimi OKUNUR bicime cevrildi (bir kez; $($g.Dosya)) - bagli telefonlar karekodla yeniden baglanir."
    } catch { Log "UYARI: okunur parola AP'ye uygulandi ama dosyaya YAZILAMADI ($($g.Dosya)): $($_.Exception.GetType().Name)." }
}

# ── Hotspot bizde mi? ────────────────────────────────────────────────────────
# SAHA 2026-09-08: iki klinik makinesi AYNI SSID'yi yayinlar (sahip karari — ESP firmware sabit).
# Ikinci makine, Windows'un kayitli "PEMF-Gateway" istemci profiliyle BIRINCININ hotspot'una
# katilinca 192.168.137.x'i DHCP'DEN alir; eski kontrol ("192.168.137.* var mi") bunu KENDI
# hotspot'u sanip atliyordu -> o makinenin bobinleri oteki makineye bagalaniyor, mDNS adi
# cakisiyordu ("mDNS adi cakisti" uyarisi). Hotspot'un BIZDE oldugunun kaniti YALNIZ ICS ana
# bilgisayar adresidir: 192.168.137.1 ve DHCP-DISI (Manual/WellKnown) kaynak. DHCP kaynakli
# 192.168.137.x = bu makine baska bir PEMF-Gateway'e ISTEMCI. Kapi: backend/server/tests/test_hotspot_kardes_istemci_tespiti.py
function Test-PemfHotspotDurumu {
    $adresler = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -like '192.168.137.*' })
    $sahip = @($adresler | Where-Object { $_.IPAddress -eq '192.168.137.1' -and "$($_.PrefixOrigin)" -ne 'Dhcp' })
    if ($sahip.Count -gt 0) { return [pscustomobject]@{ Durum = 'sahip'; Ip = [string]$sahip[0].IPAddress; Arayuz = "$($sahip[0].InterfaceAlias)" } }
    $istemci = @($adresler | Where-Object { "$($_.PrefixOrigin)" -eq 'Dhcp' })
    if ($istemci.Count -gt 0) { return [pscustomobject]@{ Durum = 'istemci'; Ip = [string]$istemci[0].IPAddress; Arayuz = "$($istemci[0].InterfaceAlias)" } }
    return [pscustomobject]@{ Durum = 'yok'; Ip = ''; Arayuz = '' }
}
# INC-E-7: bekçi (3 dk) ile açılış koşusu AYNI ANDA dosyayı okuyup iki ayrı parola üretmesin / AP'yi çapraz yapılandırmasın — aynı
# hotspot.json için TEK koşu (adlandırılmış mutex; ad dosya yolundan). Kontrol (yalnız tespit) almaz. Süreç bitince işletim sistemi
# bırakır (terk edilmiş mutex sonraki koşuda alınmış sayılır). INC-E-21 (R4a-4 GY-3): 60 sn'de alınamazsa bu koşu atlanır (eskiden 130 sn —
# backend'in açılış koşusu için 120 sn'lik bütçesini bekleyerek tüketiyordu); kilit İÇİNDEKİ WinRT beklemeleri de üst sınırlı (`Wait-PemfGorev`)
# → asılı bir koşu kilidi süresiz tutamaz (2.4.2'de kilit yoktu, sonraki koşu kendini onarıyordu).
# INC-E-16 (E-G4b-7): Kapat da ALIR — eskiden süren bekçi / açılış koşusu, başlatıcının kapanış çağrısı AP'yi kapattıktan hemen sonra yeniden
# açabiliyordu (başlatıcı Kapat'ı BEKLEMEZ → kapanış gecikmez).
$KilitBeklemeMs = 60000
$script:WinRtBeklemeMs = 20000
# INC-E-21: WinRT görevini en çok `WinRtBeklemeMs` bekler; bitmezse istisna (çağıranın hata kolu — WinRT → netsh yedeği / "API hatası" günlüğü).
# DS-09: hiçbir bekleme betiğin TOPLAM süresini aşmaz. İstisna türü ayrı (TimeoutException): süresi dolan istek Windows'ta SÜRER.
function Wait-PemfGorev($nt) {
    $sinirMs = [Math]::Min($script:WinRtBeklemeMs, (Get-PemfKalanMs))
    if (-not $nt.Wait($sinirMs)) { throw [System.TimeoutException]::new("WinRT islemi $([int]($sinirMs / 1000)) sn'de bitmedi") }
}
if (-not $Kontrol) {
    $kilitOzeti = [BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash(
        [System.Text.Encoding]::UTF8.GetBytes($HotspotConf.ToLowerInvariant()))).Replace('-', '').Substring(0, 16)
    $script:HotspotKilidi = New-Object System.Threading.Mutex($false, "Local\PEMF-Hotspot-$kilitOzeti")
    $alindi = $false
    try { $alindi = $script:HotspotKilidi.WaitOne($KilitBeklemeMs) } catch [System.Threading.AbandonedMutexException] { $alindi = $true }
    # DS-09 (GY-1): Kapat ATLANMAZ — PEMF kapandı; ağ kapatılmazsa bağlı telefon varken bir sonraki PEMF kapanışına dek açık kalırdı. Kapat yalnız
    # PEMF'in ağını kapatır, dosya / parola yazmaz (kilitsiz koşması parola yarışı açmaz).
    if (-not $alindi -and $Kapat) { Log "Kapat: baska bir hotspot kosusu $([int]($KilitBeklemeMs / 1000)) sn'dir suruyor - kilit beklenmeden kapatiliyor." }
    elseif (-not $alindi) { Log "Baska bir hotspot kosusu $([int]($KilitBeklemeMs / 1000)) sn'dir suruyor - bu kosu atlandi."; exit $HalaAciliyorKodu }
    if (-not $Kapat -and (Test-PemfArkaUcKapandi)) { Log "PEMF bu arada kapandi — hotspot ACILMADI (yalniz PEMF acikken acik tutulur)."; exit 0 }
}
# R4-A.1: parola çözümünden ÖNCE ve TEK KEZ ölçülür (üretim ile uygulama aynı ölçüme bakar). -Kapat duruma bakmaz.
$durum = $(if ($Kapat) { $null } else { Test-PemfHotspotDurumu })

# ── SSID/parola çözümle (HU-242.1; bkz. başlık) — KAPAT / KONTROL parola ÜRETMEZ (yalnız SSID'ye bakar) ──────────────────
# R4-A.1: hotspot BİZDE açıkken de ÜRETİLMEZ. Açık AP aşağıda atlanır (yeniden yapılandırılmaz); güncelleme eski parolayla açık hotspot
# bırakabilir → üretilseydi cihaz ekranı ÇALIŞMAYAN parolayı gösterirdi. Hotspot kapanınca (PEMF kapanışı / boşta kalma) sonraki koşu
# üretir ve AYNI koşuda uygular; ekran o ana dek nedeni söyler (`/api/gateway/status` hotspotParolaBekliyor).
# Kapı: backend/server/tests/test_R242R4_A1_acik_hotspotta_parola_URETILMEZ_PS51.py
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
        $bekle = { param($t) $nt = $asTaskKapat.MakeGenericMethod($sonucTuru).Invoke($null, @($t)); Wait-PemfGorev $nt; $nt.Result }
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
        $acikYonetici = Get-PemfHotspotYoneticisi
        $acikSsid = Get-PemfAcikSsid $acikYonetici
        $agDurumu = Set-PemfAcikAgDurumu -AcikSsid $acikSsid -Ssid $Ssid -Dosyalar $HotspotDurumDosyalari
        Log "Acik erisim noktasi: $agDurumu$(if ($agDurumu -like 'yabanci*') { " (SSID=$acikSsid) - PEMF parolasi bu agda GECMEZ; cihaz ekrani nedenini soyler" })"
        if ($acikSsid -ceq $Ssid) { Set-PemfParolaIsareti $acikYonetici $Ssid $Pass $HotspotDurumDosyalari }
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
$bekleyen = $null
$suruyor = $false  # Y782: son açma isteği süresinde bitmedi (Windows'ta sürüyor)
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    $asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
    function AwaitResult($t, $rt) { $at = $asTaskGeneric.MakeGenericMethod($rt); $nt = $at.Invoke($null, @($t)); Wait-PemfGorev $nt; $nt.Result }
    function AwaitAction($t) { $nt = $asTaskAction.Invoke($null, @($t)); Wait-PemfGorev $nt }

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
                Save-PemfHotspotGocu $kimlik
            } else { Log "AP yapilandirmasi zaten dogru — dokunulmadi." }
        } catch {
            # D6.58: eskiden BOS catch — hata kayboluyor, hotspot Windows'taki eski SSID / bantla aciliyordu.
            Log "UYARI: AP yapilandirmasi okunamadi / uygulanamadi ($_) — hotspot Windows'taki MEVCUT SSID / bantla acilacak; ESP bobini baglanamayabilir. Elle: Ayarlar > Ag ve Internet > Mobil erisim noktasi (SSID=$Ssid, bant 2.4 GHz)."
            # INC-E-7: göçün yeni parolası UYGULANAMADI → dosya ESKİ parolada kalır (yazılmadı), bu koşu da eskisiyle sürer (netsh yedeği dahil).
            # DS-09: süresi dolan ayar arkada tamamlanmış olabilir → ağın GERÇEK parolası okunur; yeniyse dosyaya o yazılır. Daha da geç
            # uygulanırsa ağ açıldıktan sonra bir kez daha bakılır (`$bekleyen`).
            if ($kimlik.Goc -and (Test-PemfParolaUygulandi $mgr $Ssid $Pass)) { Save-PemfHotspotGocu $kimlik }
            if ($kimlik.Goc -and -not $kimlik.Goc.Kaydedildi) {
                $bekleyen = @{ Goc = $kimlik.Goc; Pass = $Pass }
                $Pass = $kimlik.Goc.EskiPass
                $kimlik.Pass = $Pass
                $kimlik.Goc = $null
                Log "UYARI: okunur parola AP'ye UYGULANAMADI - eski parola surer (dosya degismedi); sonraki acilista yeniden denenir."
            }
        }
        if ($mgr.TetheringOperationalState -ne 'On') {
            # LattePanda 3 = Intel AX201 → WinRT TEK yol (hosted-network YOK). Radyo init / internet-profili
            # gecikmesinde StartTetheringAsync ilk denemede non-Success dönebilir (özellikle offline klinikte
            # GetInternetConnectionProfile null) → birkaç kez dene ki AP yine de açılsın.
            $ok = $false
            for ($try = 1; $try -le 4 -and -not $ok; $try++) {
                if ((Get-PemfKalanMs) -eq 0) { Log "Hotspot: toplam sure siniri ($([int]($ToplamButceMs / 1000)) sn) doldu — yeniden denenmiyor."; $suruyor = $true; break }
                # DS-09: süresi dolan başlatma BİR başarısız denemedir (eskiden döngüyü kırıp doğrudan netsh'e düşüyordu); istek Windows'ta sürer,
                # ağ arkada açılmış olabilir → durum da okunur.
                try {
                    $r = AwaitResult ($mgr.StartTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
                    $sonuc = "$($r.Status) $($r.AdditionalErrorMessage)"
                    $ok = "$($r.Status)" -eq 'Success'
                    $suruyor = $false
                } catch [System.TimeoutException] {
                    $suruyor = $true
                    $sonuc = $_.Exception.Message
                    $ok = "$($mgr.TetheringOperationalState)" -eq 'On'
                }
                if ($ok) { Log "Hotspot AKTİF: $(Get-PemfUygulananAp $mgr)"; break }
                Log "Deneme $try/4 — durum: $sonuc"
                if (Test-PemfArkaUcKapandi) { Log "PEMF bu arada kapandi — hotspot acma denemesi birakildi."; exit 0 }
                Start-Sleep 3
            }
            if (-not $ok) { Log "WinRT başlatamadı → netsh fallback (AX201'de desteklenmez)"; $useNetsh = $true }
            elseif (Test-PemfArkaUcKapandi) {
                $durdur = { param($t) AwaitResult $t ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]) }
                Log "PEMF ag acilirken kapandi — hotspot geri kapatiliyor: $(Stop-PemfHotspot $mgr $Ssid $durdur)"
                exit 0
            }
        }
        else { Log "Hotspot zaten On: $(Get-PemfUygulananAp $mgr)" }
        # R4b-F.1 (a): yapılandırma uygulanamadıysa (D6.58) AP Windows'taki BAŞKA adla açılmış olabilir → ekran PEMF parolasını göstermesin.
        if (-not $useNetsh) { Log "Acik erisim noktasi: $(Set-PemfAcikAgDurumu -AcikSsid (Get-PemfAcikSsid $mgr) -Ssid $Ssid -Dosyalar $HotspotDurumDosyalari)" }
        # DS-09: ekrandaki parola ağın GERÇEK parolasıyla uzlaştırılır (geç uygulanan göç dosyaya yazılır; uyuşmazsa ekran parola göstermez).
        if (-not $useNetsh) {
            if ($bekleyen -and (Test-PemfParolaUygulandi $mgr $Ssid $bekleyen.Pass)) {
                $Pass = $kimlik.Pass = $bekleyen.Pass
                $kimlik.Goc = $bekleyen.Goc
                Save-PemfHotspotGocu $kimlik
            }
            if ((Get-PemfAcikSsid $mgr) -ceq $Ssid) { Set-PemfParolaIsareti $mgr $Ssid $Pass $HotspotDurumDosyalari }
        }
    }
}
catch { Log "Mobile Hotspot API hatası: $_ → netsh denenecek."; $useNetsh = $true }

# Eski WiFi sürücüleri için HostedNetwork fallback (modern sürücülerde desteklenmeyebilir)
if ($useNetsh) {
    netsh wlan set hostednetwork mode=allow ssid="$Ssid" key="$Pass" | Out-Null
    # INC-E-16 (E-G4b-3 / 6): sonuç DENETLENİR — eskiden barındırılan ağı desteklemeyen sürücüde de göç parolası dosyaya yazılıyordu
    # (dosya YENİ, ağ ESKİ parolada → cihaz ekranı çalışmayan parolayı / karekodu gösterirdi).
    $kuruldu = ($LASTEXITCODE -eq 0)
    if ($kuruldu) { Save-PemfHotspotGocu $kimlik }  # INC-E-7: barındırılan ağ yeni parolayla kuruldu → dosyaya yaz
    else { Log "UYARI: netsh barindirilan ag kurulamadi (cikis $LASTEXITCODE) - parola dosyasi DEGISMEDI." }
    $res = (netsh wlan start hostednetwork 2>&1) -join ' '
    $basladi = ($LASTEXITCODE -eq 0)
    Log "netsh hostednetwork: $res"
    # R4b-F.1 (a): barındırılan ağ PEMF'in adıyla kurulur → önceki "başka ad" kaydı kalkar — YALNIZ PEMF'in adıyla KURULUP BAŞLADIYSA
    # (INC-E-16; kurulamadıysa başlayan ağ önceki yapılandırmadır, adı bilinmez).
    if ($kuruldu -and $basladi) { [void](Set-PemfAcikAgDurumu -AcikSsid $Ssid -Ssid $Ssid -Dosyalar $HotspotDurumDosyalari) }
    else { Log "UYARI: netsh barindirilan ag PEMF adiyla acilamadi (kuruldu=$kuruldu, basladi=$basladi) - acik ag kaydi DEGISMEDI." }
    if (-not $basladi -and $suruyor) {
        Log "Cihaz Wi-Fi'si HALA ACILIYOR: Windows'un acma istegi suruyor; bekci 3 dakikada bir yeniden dener."
        exit $HalaAciliyorKodu
    }
    if (-not $basladi) { exit 1 }
}
exit 0

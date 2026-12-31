; ============================================================================
; PEMF Medical Backend (HEADLESS) - Inno Setup Kurulum Scripti
; ============================================================================
; GUI YOK. Backend EXE'sini kurar + Mosquitto ve Backend'i Windows SERVISI yapar.
; (PEMF_Setup.iss'in headless karsiligi; o GUI baslatir, bu servis kurar.)
;
; KULLANIM:
;   1. Headless EXE build et:  cd guii  &&  .\tools\build\build_backend_exe.ps1
;      Build ciktisi guii\PEMF_BUILD\dist\PEMF_Backend olusur (KORUMALI agac; -BuildRoot ile degisir).
;      Bu installer varsayilan olarak "..\..\PEMF_BUILD\dist\PEMF_Backend" bekler (asagidaki BuildOutput):
;        -> Baska bir cikti yolu icin ISCC "/DBuildOutput=<yol>" verin (build_installer.ps1 bunu yapar).
;   2. iscc.exe PEMF_Backend_Setup.iss     (veya Inno Setup IDE: Build > Compile)
; CIKTI: tools\build\Output\PEMFBackendSetup_{ModeName}_v{VERSION}.exe (+ DiskSpanning .bin dilimleri)
;
; ⚠️ SURUM ETIKETI — CIPLAK ISCC KORIDORU ([BLD-6], denetim 2026-08-24)
; Yukaridaki adim 2 (ciplak iscc.exe / Inno Setup IDE) build_installer.ps1'i ATLAR. O betikteki
; Sync-ReleaseVersion, asagidaki MyAppVersion'i guii\tools\version\VERSION dosyasindan YENIDEN YAZAN TEK yerdir.
; Bu koridordan derlenen kurulum, kodu yeni olsa bile ESKI surum etiketini tasir: "Program
; Ekle/Kaldir"da yanlis surum, yanlis OutputBaseFilename, yanlis destek kaydi.
; ⚠️ CIPLAK ISCC KULLANACAKSANIZ: once guii\tools\version\VERSION degerini asagiya yazin, sonra derleyin.
; Kapi: tools/build/tests/test_iss_version_sync.py — iki deger ayrisirsa KIRMIZI olur (olculdu: 1.9.33
; vs 1.9.50, yani 17 surum sessizce ayrismisti).
; ============================================================================

#define MyAppName      "PEMF Medical Backend"
; ⚠️ guii\tools\version\VERSION ile AYNI olmak ZORUNDA — yukaridaki nota bakin.
#define MyAppVersion   "2.4.5"
#define MyAppPublisher "İBİA Teknoloji Ltd. Şti."
; ⚠️ pemfvet.com KULLANILMIYOR (2026-08-18): alan adı Vercel'e hiç bağlanmadı, kayıt
; firmasının park sayfasını gösteriyor. "Program Ekle/Kaldır"daki yayımcı linki oraya
; gitmesin diye canlı site adresi yazıldı. Alan adı ileride bağlanırsa burayı geri çevir.
#define MyAppURL       "https://pemf-vet-web.vercel.app"
#define ProjectRoot    "..\.."
; BuildOutput ve ModeName komut satirindan /D ile override edilebilir:
;   ISCC "/DBuildOutput=C:\PEMF_BUILD\dist\PEMF_Backend" PEMF_Backend_Setup.iss            (device)
;   ISCC "/DBuildOutput=C:\PEMF_BUILD\dist\PEMF_Backend" "/DModeName=server" ...           (server)
#ifndef BuildOutput
  ; ⚠️ DENETIM 2026-08-17: varsayilan ESKIDEN "..\dist\PEMF_Backend" idi — yani KORUMASIZ
  ; PyInstaller cikti agaci (olculdu: 62 duz .py / 0 .pyd). `build_installer.ps1` ISCC'yi
  ; /DBuildOutput VERMEDEN cagirdigi icin installer o agaci paketliyordu: ayni surum numarasi
  ; altinda IKI FARKLI yazilim. Varsayilan artik KORUMALI agac; boylece ciplak `iscc` ve
  ; Inno IDE Build yollari da dogru agaci hedefler. /D ile override YETENEGI korunuyor.
  #define BuildOutput  "..\..\PEMF_BUILD\dist\PEMF_Backend"
#endif
#ifndef ModeName
  #define ModeName     "device"
#endif

[Setup]
; GUI installer'dan FARKLI AppId -> yan yana kurulabilir, cakismaz.
AppId={{B7A1C2D3-E4F5-4061-8273-A1B2C3D4E5F6}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion} ({#ModeName})
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
DefaultDirName={autopf}\PEMF Backend
DefaultGroupName={#MyAppName}
UninstallDisplayName={#MyAppName} v{#MyAppVersion}
OutputDir=Output
OutputBaseFilename=PEMFBackendSetup_{#ModeName}_v{#MyAppVersion}
Compression=lzma2/ultra64
SolidCompression=yes
; UX: 3.5GB tek imzasiz exe'yi Windows Defender, exe calismadan ONCE tam tarar -> ~20sn siyah ekran
; ("acilmiyor mu?" suphesi). DiskSpanning = kucuk launcher exe (~birkac MB) + ayri .bin veri dosyalari ->
; kucuk exe aninda taranir, Inno sihirbazi 1-2sn'de acilir. exe + .bin AYNI klasorde birlikte dagitilir.
DiskSpanning=yes
DiskSliceSize=2100000000
PrivilegesRequired=admin
MinVersion=6.1sp1
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
SetupIconFile={#ProjectRoot}\assets\brand\icons\pemf_heart_emf_icon.ico
ShowLanguageDialog=no

[Languages]
Name: "turkish"; MessagesFile: "compiler:Languages\Turkish.isl"

[CustomMessages]
turkish.InstallingVC=Microsoft Visual C++ Redistributable kuruluyor...
turkish.InstallingServices=PEMF arka plan servisleri (Mosquitto + Backend) kuruluyor...

[Files]
; Headless backend (PyInstaller onedir): EXE + _internal (frontend, mosquitto, ML stack, ...)
Source: "{#BuildOutput}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
; Servis kurulum scripti (installer bunu calistirir)
Source: "{#ProjectRoot}\backend\server\scripts\setup_services.ps1"; DestDir: "{app}"; Flags: ignoreversion
; Hotspot baslatici (PEMF-Gateway WiFi â€” ESP bobinleri icin; logon-task + kurulumda bir kez calisir)
Source: "{#ProjectRoot}\backend\server\scripts\start_hotspot.ps1"; DestDir: "{app}"; Flags: ignoreversion
; BIRLESIK TEARDOWN (Faz 2): setup_services.ps1 -Uninstall bunlara delege eder; pemf_uninstall_all.ps1
; standalone tam-kaldirici (destek/sifirlama + KVKK "tum veriyi sildim" raporu). UCU ayni {app}'te.
Source: "{#ProjectRoot}\backend\server\scripts\pemf_footprint.ps1";     DestDir: "{app}"; Flags: ignoreversion
Source: "{#ProjectRoot}\backend\server\scripts\pemf_teardown.ps1";      DestDir: "{app}"; Flags: ignoreversion
Source: "{#ProjectRoot}\backend\server\scripts\pemf_uninstall_all.ps1"; DestDir: "{app}"; Flags: ignoreversion
; AI MODELLERI (OFFLINE, ~640MB): YOLO/XGBoost/segmentation/thermal vb. -> ProgramData. Servis (LocalSystem)
; bunlari find_installed_model ile candidate-root #1'de (C:\ProgramData\PEMF_GUI\ai_models) bulur -> HF token
; ve internet GEREKMEZ. (Eskiden model HF'den indiriliyordu; LocalSystem kullanici-env token'ini goremedigi
; icin indirme 401 -> TUM AI endpoint'leri 500 veriyordu. Bundle bunu kokten cozer; offline klinik calisir.)
Source: "{#ProjectRoot}\assets\models\ai_models\*"; DestDir: "{commonappdata}\PEMF_GUI\ai_models"; Flags: ignoreversion recursesubdirs createallsubdirs
; VC++ Redistributable (gecici; torch/onnx/opencv MSVC runtime gerektirir)
; skipifsourcedoesntexist KALDIRILDI â€” redist yoksa ISCC compile FAIL etsin (sessiz-eksik installer Ã¼retilmesin;
; aksi halde taze klinikte VCRUNTIME140.dll eksik â†’ torch/onnx/cv2 yÃ¼klÃ¼ EXE aÃ§Ä±lmaz, sessiz baÅŸarÄ±sÄ±zlÄ±k).
Source: "{#ProjectRoot}\lattekurulum\VC_redist.x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[INI]
; Web arayuzu icin gercek internet kisayolu (.url) olustur
Filename: "{app}\PEMF Web UI.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:8000"
; MASAUSTU kisayolu: React web arayuzunu (localhost:8000) tarayicida acar; ikon = backend EXE (kalp ikonu)
Filename: "{commondesktop}\PEMF Web Arayuzu.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:8000"
Filename: "{commondesktop}\PEMF Web Arayuzu.url"; Section: "InternetShortcut"; Key: "IconFile"; String: "{app}\PEMF_Backend.exe"
Filename: "{commondesktop}\PEMF Web Arayuzu.url"; Section: "InternetShortcut"; Key: "IconIndex"; String: "0"

[Icons]
; GUI yok; Baslat Menusu kisayolu web arayuzunu (tarayicida) acar.
Name: "{group}\PEMF Backend - Web Arayuzu"; Filename: "{app}\PEMF Web UI.url"
Name: "{group}\PEMF Backend Kaldir"; Filename: "{uninstallexe}"

[Run]
; 1. VC++ Redistributable (gerekirse, sessiz)
Filename: "{tmp}\VC_redist.x64.exe"; Parameters: "/install /quiet /norestart"; \
  StatusMsg: "{cm:InstallingVC}"; Flags: waituntilterminated runhidden; \
  Check: VCRedistNeedsInstall and FileExists(ExpandConstant('{tmp}\VC_redist.x64.exe'))
; 2. Mosquitto + Backend servislerini kur ve baslat
Filename: "powershell.exe"; \
  Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\setup_services.ps1"" -AppDir ""{app}"" -Mode {#ModeName}"; \
  StatusMsg: "{cm:InstallingServices}"; Flags: waituntilterminated runhidden
; 3. Web arayuzunu ac (opsiyonel, sessiz kurulumda atlanir)
Filename: "http://localhost:8000"; Description: "Web arayuzunu simdi ac"; \
  Flags: postinstall shellexec skipifsilent nowait

; NOT: Servis/hotspot/firewall kaldirma [UninstallRun]'dan [Code]'a (CurUninstallStepChanged)
; tasindi -> operatore "hasta verilerini de sil?" ONAYI sorulup yanita gore
; setup_services.ps1'e kosullu -PurgeData gecilebilsin ([UninstallRun] parametreleri
; statiktir; kosullu bayrak orada mumkun degil). KVKK: varsayilan KORU.

[UninstallDelete]
Type: files; Name: "{commondesktop}\PEMF Web Arayuzu.url"
Type: filesandordirs; Name: "{app}"
; DENETIM 2026-08-04 (P1): burada `{commonappdata}\PEMF_System` KOKU siliniyordu.
; O agac uretim profilinin VERI KOKUDUR (infra/deploy/device.env: PEMF_DATA_DIR=C:\ProgramData\PEMF_System)
; ve altinda `PEMF_GUI\` = patients.db + tedavi gecmisi + .sqlcipher_key + pemf_secrets.json bulunur.
; [UninstallDelete] usPostUninstall'da, yani asagidaki CurUninstallStepChanged onayindan SONRA ve
; ONDAN BAGIMSIZ calisir -> operator "HAYIR, hasta verisi KORUNSUN" dese bile veri SILINIYORDU.
; Artik yalnizca hasta-verisi OLMAYAN alt dizinler silinir; veri kokunun silinmesi tek yetkili
; yere birakildi: setup_services.ps1 -Uninstall -PurgeData (yalnizca acik onayla).
Type: filesandordirs; Name: "{commonappdata}\PEMF_System\logs"
Type: filesandordirs; Name: "{commonappdata}\PEMF_System\mosquitto"
Type: files;          Name: "{commonappdata}\PEMF_System\hotspot.json"
Type: files;          Name: "{commonappdata}\PEMF_System\hotspot_durum.json"
Type: filesandordirs; Name: "{commonappdata}\PEMF_GUI\ai_models"

[Registry]
Root: HKLM; Subkey: "SOFTWARE\{#MyAppPublisher}\PEMF Backend"; ValueType: string; ValueName: "InstallPath"; ValueData: "{app}"; Flags: uninsdeletekey
Root: HKLM; Subkey: "SOFTWARE\{#MyAppPublisher}\PEMF Backend"; ValueType: string; ValueName: "Version"; ValueData: "{#MyAppVersion}"

[Code]
// == DENETIM 2026-08-04 (P2): DiskSpanning + OTA UYUSMAZLIGI ==============================
// [Setup] DiskSpanning=yes -> kurulum UC dosyaya bolunur: setup.exe (~2.7 MB) + "-1.bin" +
// "-2.bin". UCU DE AYNI KLASORDE olmak ZORUNDADIR. Oysa OTA kanali
// (update/update_manager.py::apply_update) TEK dosya indirir: manifest'teki `installerUrl`
// -> setup.exe -> Popen(/VERYSILENT). Dilimleri indirecek kod YOKTUR; publish_release.ps1 de
// tek `-AssetPath` alir.
// ESKI DAVRANIS (tehlikeli): eksik dilim ancak DOSYA CIKARMA sirasinda anlasiliyordu; oysa
// CurStepChanged(ssInstall) ondan ONCE calisip `taskkill /F PEMF_Backend.exe` +
// `sc stop PemfBackend` yapiyordu. Sonuc: OTA guncellemesi tibbi cihazin backend'ini OLDURUP
// kuruluma devam edemiyor ve cihaz DURMUS halde kaliyordu.
// YENI: dilim varligi EN BASTA (InitializeSetup) denetlenir - hicbir sey oldurulmez.
// NOT: [Setup] DiskSpanning kapatilirsa bu kontrol de KALDIRILMALIDIR.
// DENETIM 2026-08-04 (P2 - BU KORUMANIN KENDI ACIGI): kontrol JOKER ("*-1.bin") ile
// yapiliyordu, yani AYNI KLASORDEKI ALAKASIZ herhangi bir "-1.bin" dosyasi korumayi
// tatmin ediyordu. Bu SAHADA GOZLENDI: klasorde ilgisiz bir "yabanci-1.bin" varken
// InitializeSetup GECTI, kurulum basladi ve kullanici ancak dosya-cikarma asamasinda
// "The file ...-1.bin could not be located. Please insert the correct disk" diyalogunu
// gordu - korumanin tam olarak onlemek icin yazildigi gec/karisik basarisizlik.
// Artik beklenen ad {srcexe}'den TURETILIR (setup.exe'nin taban adi = OutputBaseFilename),
// yani yalnizca GERCEK dilim dosyalari sayilir. Ayrica dilimlerin SUREKLI oldugu (1..N
// arasinda bosluk olmadigi) da denetlenir.
// KALAN BOSLUK (bilincli): dilim setinin SONU eksikse (or. -1 var, -2 hic kopyalanmamis)
// bu erken kontrol bunu goremez - toplam dilim sayisi ancak derleme sonunda belli olur ve
// setup.exe icinde saklanmaz. Gec basarisizlik o durumda surer; ama en yaygin vaka olan
// "OTA kanalindan YALNIZ .exe indirildi" artik EN BASTA ve dogru sekilde yakalanir.
function SliceFilesPresent: Boolean;
var
  Base: String;
  I, Highest: Integer;
begin
  Base := ChangeFileExt(ExpandConstant('{srcexe}'), '');
  Highest := 0;
  for I := 1 to 20 do
    if FileExists(Base + '-' + IntToStr(I) + '.bin') then
      Highest := I;
  Result := Highest >= 1;
  if Result then
    for I := 1 to Highest do
      if not FileExists(Base + '-' + IntToStr(I) + '.bin') then
        Result := False;
end;

function InitializeSetup: Boolean;
begin
  Result := True;
  if not SliceFilesPresent then
  begin
    Result := False;
    SuppressibleMsgBox(
      'KURULUM DOSYALARI EKSIK - kurulum BASLATILMADI.' + #13#10#13#10 +
      'Bu kurulum bolunmus olarak uretilir: setup .exe dosyasinin YANINDA' + #13#10 +
      '"-1.bin" ve "-2.bin" veri dosyalari da AYNI KLASORDE bulunmalidir.' + #13#10#13#10 +
      'Yalnizca .exe indirilmisse (ornegin otomatik guncelleme kanali) kurulum' + #13#10 +
      'YAPILAMAZ. Tum dosyalari ayni klasore indirip tekrar deneyin.' + #13#10#13#10 +
      'GUVENLIK NOTU: Calisan PEMF servisi DURDURULMADI, cihaz calismaya devam ediyor.',
      mbCriticalError, MB_OK, IDOK);
  end;
end;

// VC++ 2015-2022 x64 Redistributable kurulu mu?
function VCRedistNeedsInstall: Boolean;
var
  Installed: Cardinal;
begin
  Result := not RegQueryDWordValue(
    HKLM, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Installed', Installed
  ) or (Installed = 0);
end;

// ============================================================================================
// 🔴 TIBBI GUVENLIK - BOBIN E-STOP (denetim 2026-08-23, P0)
//
// 2026-08-17'de force-kill graceful'un ARKASINA alindi ve bu dogruydu. AMA graceful yol
// `if ResultCode <> 1060` ("servis KURULU mu?") blogunun ICINDE; force-kill blok DISINDA ve
// KOSULSUZ. LAUNCHER dagitimi olan bir makinede `PemfBackend` servisi YOKTUR -> `sc query`
// 1060 doner -> graceful blok TAMAMEN atlanir -> geriye yalnizca SINYALSIZ `taskkill /F` kalir.
//
// `taskkill /F` = TerminateProcess: backend'in sinyal isleyicisi HIC kosmaz, `_safe_stop_outputs`
// calismaz, STM kuyruk-flush ve ESP bobinlerine MQTT STOP YAYINLANMAZ. Bobin 1-5 firmware'in
// olu-adam devresiyle ~1500 ms'de duser; BOBIN 6-8'IN LINK-WATCHDOG'U YOKTUR
// (backend/server/scripts/pemf_teardown.ps1) -> seans suresince (20-120 dk) HASTANIN UZERINDE ENERJILI KALIR.
//
// Kardes NSIS yolu bunu dogru yapiyor (launcher/app/windows/hooks.nsi): port oku -> dogrula ->
// POST /api/hardware/emergency_stop -> ~1800 ms bekle -> taskkill. Bu yordam onun Pascal ikizi.
//
// ⚠️ NEDEN TUM KULLANICI PROFILLERI TARANIYOR: kurulum `PrivilegesRequired=admin` ile YUKSELIR;
// `{localappdata}` YUKSELTEN hesabi gosterir. Kliniği kullanan operator baska bir hesapsa
// (ya da UAC baska bir admin hesabiyla onaylandiysa) dosya orada BULUNMAZ, E-stop sessizce
// atlanir ve hemen ardindan taskkill kosar. NSIS ikizi tam bu tuzaga dusmustu (`SetShellVarContext
// all` -> $LOCALAPPDATA = ProgramData) ve ayri bir denetimde duzeltildi. Burada varsayim yerine
// OLCUM: once hizli yol ({localappdata}), sonra C:\Users\*\AppData\Local taramasi (admin
// yetkisiyle okunabilir).
//
// ⚠️ SESSIZ BASARISIZLIK KABUL: backend calismiyorsa POST zaten duser; amac "durduramadiysak
// kurulumu blokla" DEGIL, "oldurmeden ONCE durdurmayi DENE"dir. Kurulum hicbir kosulda
// bloklanmaz (E-stop yolu tibbi cihazi calismaz hale getirmemeli).
// ============================================================================================
procedure PemfEstopPortaGonder(Port: Integer);
var
  Komut: String;
  ResultCode: Integer;
begin
  // -TimeoutSec 10: backend bu ucu "senkron MQTT publish ~7 sn worst-case" diye belgeliyor;
  // daha kisa deger ESP bobinleri (6-8) yayinlanmadan dolabiliyordu (NSIS ikizinde olculdu).
  // DENETIM 2026-09-06: komut `| Out-Null ... catch {}` idi ve ResultCode OKUNMUYORDU -> baglanti
  // reddi / zaman asimi / backend "confirmed=false" hepsi basarili E-stop gibi gorunuyordu, kurulum
  // gunlugunde iz yoktu. NSIS ikiziyle AYNI raporlayan tek-satir: cikis 0 = OK confirmed=True,
  // cikis 2 = 200 ama confirmed<>true (STM/ESP yolu DOGRULANAMADI), cikis 1 = istisna (FAIL=<mesaj>).
  // Cift tirnak kullanilmaz (-Command sinirlayicisiyla cakismasin; tek tirnak Pascal'da ''...''). Sonuc Log()'a yazilir; kurulum
  // hicbir kosulda bloklanmaz (yukaridaki "SESSIZ BASARISIZLIK KABUL" notu gecerli) - amac iz + teshis.
  // 2026-10-18 (sahip: "onceki oturumda ACIL DURDUR" bandi): ONCE kapanis ucu /api/hardware/kapanis_durdur (STOP'lar AYNEN;
  // bosta kapanis mandali DISKE yazmaz, seans / bobin calisirken yazar - launcher safe_stop_coils ve NSIS ikiziyle AYNI kural).
  // Uc YOKSA (eski backend 405) ya da 2 sn icinde hata donerse operatorun ACIL DURDUR ucu (uc=2) - bobin durdurma AZALMAZ;
  // zaman asiminda ikinci istek YOK. Govde {"onay":true} tirnaksiz uretilir (@{onay=$true} | ConvertTo-Json).
  // D3I-A1.4 (18K K2 ikizi - launcher durdur_iste / NSIS / pemf_teardown.ps1 ile AYNI): YANITLI HTTP hatasi (405 / 5xx; PS 5.1
  // WebException.Response dolu) sureden BAGIMSIZ "uc yok" -> ACIL DURDUR; 2 sn esigi yalniz YANITSIZ hataya (asili backend).
  // KI G3 (O.4-Y8 "gonderim yalniz artar" - launcher durdur_yanitini_yorumla -> UcYok, NSIS YLI-A3.3 ve pemf_teardown.ps1 ile AYNI):
  // kapanis ucunun 2xx yaniti PEMF IMZASI tasimiyorsa (status success/partial/error + stmStopped bool + mqttResults dizi YOK: HTML,
  // yabanci JSON, status taklidi) uc YOK sayilir -> AYNI porta ACIL DURDUR (uc=2). Eskiden imzasiz 2xx "uc var" sayilip ACIL DURDUR
  // atlaniyordu. Cikis 0 (DOGRULANDI) yalniz imza + confirmed=true + status=success (NSIS ikiziyle AYNI); aksi cikis 2.
  Komut := '-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "try { $u = 1; $t0 = Get-Date; $ok = @(''success'', ''partial'', ''error'');' +
           ' try { $r = Invoke-RestMethod' +
           ' -Uri http://127.0.0.1:' + IntToStr(Port) + '/api/hardware/kapanis_durdur -Method POST -ContentType application/json' +
           ' -Body (@{onay=$true} | ConvertTo-Json -Compress) -TimeoutSec 10 }' +
           ' catch { if (-not $_.Exception.Response -and ((Get-Date) - $t0).TotalSeconds -ge 2) { throw }; $r = $null };' +
           ' if (-not ($r.status -in $ok -and $r.stmStopped -is [bool] -and $r.mqttResults -is [array])) { $u = 2; $r = Invoke-RestMethod' +
           ' -Uri http://127.0.0.1:' + IntToStr(Port) + '/api/hardware/emergency_stop -Method POST -TimeoutSec 10 };' +
           ' Write-Host -NoNewline OK uc=$u status=$($r.status) confirmed=$($r.confirmed)' +
           ' t=$(Get-Date -Format s); if ($r.confirmed -ne $true -or $r.status -ne $ok[0] -or $r.mqttResults -isnot [array]) { exit 2 }; exit 0 }' +
           ' catch { Write-Host -NoNewline FAIL=$($_.Exception.Message) t=$(Get-Date -Format s); exit 1 }"';
  if Exec('powershell.exe', Komut, '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
  begin
    if ResultCode = 0 then
      Log('PEMF: E-stop powershell cikis kodu 0 - bobin acil-durdurma DOGRULANDI (port ' + IntToStr(Port) + ')')
    else if ResultCode = 2 then
      Log('PEMF: E-stop powershell cikis kodu 2 - backend yanit verdi ama confirmed=false (port ' +
          IntToStr(Port) + '); bobinleri ELLE kontrol edin')
    else
      Log('PEMF: E-stop powershell cikis kodu ' + IntToStr(ResultCode) + ' - POST basarisiz (port ' +
          IntToStr(Port) + ', baglanti yok/zaman asimi); backend zaten olu olabilir, bobinleri ELLE kontrol edin');
  end
  else
    Log('PEMF: E-stop powershell BASLATILAMADI (Exec hata ' + IntToStr(ResultCode) +
        ') - bobinleri ELLE kontrol edin; powershell.exe engelli/eksik mi bakin');
end;

// Verilen backend.port dosyasini oku, DOGRULA ve E-stop gonder. Gonderildiyse True doner.
function PemfEstopDosyadan(Yol: String): Boolean;
var
  Icerik: AnsiString;
  Port: Integer;
begin
  Result := False;
  if not FileExists(Yol) then
    Exit;
  if not LoadStringFromFile(Yol, Icerik) then
    Exit;
  // ⚠️ PORT SAYIYA CEVRILIR VE ARALIK DENETLENIR. `backend.port` KULLANICI-YAZILABILIR bir
  // dizindedir: ham icerigi komut dizesine gomek (a) tirnak/`;` sokan birine keyfi komut
  // calistirtir, (b) satir sonu (CR/LF) URL'yi bozar -> E-stop SESSIZCE duser ama taskkill YINE
  // kosar. NSIS ikizi ayni denetimi `IntOp` ile yapiyor.
  Port := StrToIntDef(Trim(String(Icerik)), 0);
  if (Port < 1) or (Port > 65535) then
    Exit;
  PemfEstopPortaGonder(Port);
  Result := True;
end;

procedure PemfBobinleriGuveneAl();
var
  FindRec: TFindRec;
  Kok: String;
  Gonderildi: Boolean;
begin
  Gonderildi := False;

  // 1) HIZLI YOL: yukselten hesabin profili (tipik durum - operator kendi hesabinda onaylar).
  if PemfEstopDosyadan(ExpandConstant('{localappdata}\PEMF Vet Client\backend.port')) then
    Gonderildi := True;

  // 2) OLCUM: tum kullanici profilleri. Yukseltme baska bir admin hesabiyla yapildiysa (1) bos
  //    doner; o durumda E-stop'u atlamak, bobinleri hastanin uzerinde enerjili birakmak demektir.
  Kok := ExpandConstant('{sd}\Users\');
  if FindFirst(Kok + '*', FindRec) then
  begin
    try
      repeat
        if (FindRec.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0 then
          if (FindRec.Name <> '.') and (FindRec.Name <> '..') then
            if PemfEstopDosyadan(Kok + FindRec.Name + '\AppData\Local\PEMF Vet Client\backend.port') then
              Gonderildi := True;
      until not FindNext(FindRec);
    finally
      FindClose(FindRec);
    end;
  end;

  // STM STOP'unun async seri-kuyruktan porta yazilmasi icin bekle (backend flush deadline 1,5 sn;
  // NSIS ikizi 1800 ms bekliyor). Hicbir E-stop gonderilmediyse beklemenin anlami yok.
  if Gonderildi then
    Sleep(1800);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  i: Integer;
begin
  if CurStep = ssInstall then
  begin
    // 🔴 EN BASTA VE KOSULSUZ: bobinleri guvene al. Asagidaki graceful blok servis varligina
    // KOSULLUDUR (`sc query` 1060 = servis yok) ve launcher dagitimlarinda HIC kosmaz; force-kill
    // ise kosulsuzdur. Yani bobin-STOP'a giden tek yol servise bagliydi. Bkz. PemfBobinleriGuveneAl.
    PemfBobinleriGuveneAl();

    // [Files] kopyalamadan ONCE calisan backend'i durdur -> kilitli-EXE kopyalama hatasini onler (re-install).
    //
    // ==========================================================================================
    // TIBBI GUVENLIK - SIRA DEGISMEZI: GRACEFUL DUR + BEKLE, SONRA force-kill.
    //
    // DENETIM 2026-08-17: burada `taskkill /F` ONCE, `sc stop` SONRA calisiyordu.
    // `taskkill /F` = TerminateProcess ve SINYALSIZDIR -> backend_service.py'nin sinyal isleyicisi
    // hic kosmaz -> `_safe_stop_outputs` calismaz -> STM kuyruk-flush ve ESP bobinlerine MQTT STOP
    // YAYINLANMAZ. Bobin 1-5 firmware'in olu-adam devresiyle <=1500 ms'de duser; bobin 6-8'in link
    // watchdog'u YOKTUR (bkz. backend/server/scripts/pemf_teardown.ps1) -> kalan seans suresince (varsayilan
    // 20 dk, AI Pro yolunda 120 dk'ya kadar) HASTANIN UZERINDE enerjili kalir.
    //
    // Tetikleyici gercek ve belgeli: kurulu bir cihazda offline installer'in ELLE yeniden
    // calistirilmasi ("offline dagitim/OKU-README.md" yukseltme yolu).
    //
    // ASIMETRI KASITSIZDI: KALDIRMA yolu sirayi ZATEN dogru kuruyor (backend/server/scripts/setup_services.ps1:
    // "Force-kill'i ONCE yaparsak bu graceful bobin-STOP ATLANIR"). NSIS yolu da dogru ve testle
    // kilitli. Bu blok o degismezi kurulum yoluna tasir.
    // Kilit: tools/build/tests/test_inno_install_coil_safety.py
    // ==========================================================================================
    //
    // 1) Servis KURULU mu? (sc query -> 1060 = "belirtilen servis yok" => taze kurulum, bekleme yok)
    Exec('sc.exe', 'query PemfBackend', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    if ResultCode <> 1060 then
    begin
      // 2) GRACEFUL: NSSM Ctrl+C (AppStopMethodConsole 15000) -> backend signal-handler ->
      //    bobin STOP + STM kuyruk-flush.
      Exec('sc.exe', 'stop PemfBackend', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
      // 3) `sc stop` ASENKRONDUR: surec GERCEKTEN olene kadar bekle, yoksa (4) graceful kapanisi
      //    YARIDA KESER ve bobin STOP'u yine kaybedilir. Tavan ~17 sn = 15 sn console-stop +
      //    1,5 sn STM kuyruk-flush payi; setup_services.ps1'in kaldirma yolundaki 40x500 ms
      //    beklemesiyle ayni mantik. Ust-sinirli: asili bir servis kurulumu SONSUZ bekletmez.
      for i := 1 to 34 do
      begin
        Exec(ExpandConstant('{cmd}'),
             '/C tasklist /FI "IMAGENAME eq PEMF_Backend.exe" /NH | find /I "PEMF_Backend.exe" >nul',
             '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
        if ResultCode <> 0 then
          Break;   // surec listede yok -> graceful kapanis tamamlandi
        Sleep(500);
      end;
    end;
    // 4) FALLBACK - KALDIRILAMAZ: graceful basarisiz/asili olabilir ya da backend servis DISINDA
    //    baslatilmis olabilir. Ayrica setup_services.ps1 servisi `AppExit Default Restart` ile
    //    kuruyor ve cloudflared/mosquitto {app}'i kilitler -> [Files] kopyalamasi "kilitli EXE"
    //    hatasina duser. Dogru duzeltme "kill'i sil" DEGIL, "kill'i graceful'un ARKASINA al".
    Exec('taskkill.exe', '/F /IM PEMF_Backend.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end
  else if CurStep = ssPostInstall then
  begin
    // setup_services.ps1 YALNIZ gercek dogrulamada (/api/health 200) ".install_verified" yazar.
    // Yoksa: servis kurulumu/baslatma BASARISIZ -> teknik-olmayan kurulumcuya GORUNUR hata (sessiz-basariyi kapat).
    if not FileExists(ExpandConstant('{app}\.install_verified')) then
      MsgBox('KURULUM TAMAMLANAMADI: PEMF backend baslatilamadi veya /api/health dogrulanamadi.' + #13#10 +
             'Cihaz su an CALISMIYOR.' + #13#10#13#10 +
             'Log: C:\ProgramData\PEMF_System\logs\backend_service_stderr.log' + #13#10 +
             'Olasi neden: VC++ runtime eksik, port 8000 dolu, veya bozuk kurulum. Logu kontrol edin / destek ile gorusun.',
             mbError, MB_OK);
  end;
end;

// Kaldirmada servisleri/hotspot/firewall/env/registry'yi kaldir. ONCE operatore sor:
// hasta verisi + sifreleme anahtarlari da silinsin mi? KVKK geregi VARSAYILAN = KORU
// (yalnizca ACIK onayla sil). usUninstall, {app} silinMEDEN once calisir -> setup_services.ps1 hazir.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ResultCode: Integer;
  Params: String;
  Purge: Boolean;
begin
  if CurUninstallStep = usUninstall then
  begin
    // 🔴 TIBBI GUVENLIK (denetim 2026-08-24, bulgu C6): setup_services.ps1 -Uninstall backend'i
    // Stop-AppProcs ile AD-eslesmeli, SINYALSIZ (Stop-Process -Force = TerminateProcess) olduruyor
    // ve backend servis DISINDA kosuyorsa (servis durdurulmus/silinmis + launcher/elle backend;
    // asagida ':368' bu durumu taniyor) graceful `nssm stop` telafisi de kosmuyor -> backend'in
    // signal-handler'i, dolayisiyla _safe_stop_outputs hic calismiyor: STM kuyruk-flush ve ESP
    // bobinlerine MQTT STOP YAYINLANMAZ. Bobin 1-5 olu-adam devresiyle ~1500 ms'de duser; bobin
    // 6-8'in link-watchdog'u YOKTUR -> kalan seans suresince (20-120 dk) hastanin uzerinde
    // enerjili kalir. Kurulum yolundaki (CurStepChanged/ssInstall) korumanin AYNISI: backend
    // oldurulmeden ONCE, KOSULSUZ, en basta bobinleri guvene al (port dosyasindan E-stop POST +
    // ~1800 ms bekle). Sessiz basarisizlik kabul (backend kapaliysa POST zaten duser); kaldirma
    // hicbir kosulda bloklanmaz. Kilit: tools/build/tests/test_inno_install_coil_safety.py
    // (::test_KALDIRMA_yolunda_da_ESTOP_var_karsit_kanit).
    PemfBobinleriGuveneAl();

    Purge := False;
    // Sessiz kaldirmada SORMA -> veri KORUNUR (sessiz akis hasta verisini onaysiz silmesin).
    if not UninstallSilent then
      Purge := MsgBox(
        'Hasta verilerini ve sifreleme anahtarlarini da KALICI olarak silmek istiyor musunuz?' + #13#10#13#10 +
        'HAYIR (onerilen): Servisler/hotspot/firewall kaldirilir, HASTA VERISI KORUNUR' + #13#10 +
        '(yeniden kurulumda erisilebilir kalir).' + #13#10#13#10 +
        'EVET: Tum hasta veritabani + sifreleme anahtarlari GERI DONULEMEZ sekilde silinir (KVKK tam temizlik).',
        mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;

    Params := '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\setup_services.ps1') +
              '" -AppDir "' + ExpandConstant('{app}') + '" -Uninstall';
    if Purge then
      Params := Params + ' -PurgeData';

    // Best-effort: teardown hatasi kaldirmayi bloklamasin (script kendisi de ErrorAction=Continue).
    Exec('powershell.exe', Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end;
end;

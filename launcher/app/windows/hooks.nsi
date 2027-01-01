; =============================================================================
; PEMF Vet Client — NSIS kaldırma kancaları (endüstri-standardı tam temizlik).
; -----------------------------------------------------------------------------
; Tauri v2 iki kanca sağlar:
;   NSIS_HOOK_PREUNINSTALL  — dosyalar/registry/kısayollar SİLİNMEDEN ÖNCE
;   NSIS_HOOK_POSTUNINSTALL — SİLİNDİKTEN SONRA
; Bu client KULLANICI-BAŞINA (currentUser) kurulum → yalnız KENDİ indirdiği payload'u
; ve client-verisini temizler. Servisler / ProgramData / hotspot / firewall, ayrı ADMIN
; kurulumu olan "PEMF Backend" (Inno) uninstaller'ının işidir. HASTA DB'si (launcher'ın backend'e
; verdiği kök: %PROGRAMDATA%\PEMF_System\PEMF_GUI, yazılamazsa %APPDATA%\PEMF_GUI — $INSTDIR\veri_koku.txt)
; KVKK gereği client-kaldırmada KASITLI SİLİNMEZ.
; =============================================================================

; LN L7 · D2.67 / D2.77: hasta verisinin GERÇEK kökü — PREUNINSTALL başında çözülür; KVKK iletileri (LangString) ve E-stop izi
; onu kullanır. LangString'ler değişkeni tanımlanırken çözdüğü için bildirim üretilmiş bloğun ÖNÜNDE.
Var PEMF_VeriKoku

; 18K K1 · İG-8.27 NSIS ikizi (launcher LN L6 `orphan_durdurma_hedefleri`): `backend.port` YOK / bozuk / bayatken varsayılan portta
; çalışan backend de STOP alır — aşağıdaki `taskkill /F /IM PEMF_Backend.exe` onu ADLA öldürür. Değer launcher `install::DEFAULT_PORT`
; ile AYNI (kapı: test_18K_K1_nsis_estop_default_port.py). Port dosyasındaki port bu geçişte yinelenmez.
!define PEMF_VARSAYILAN_PORT 8000
Var PEMF_EstopDosyaPortu
Var PEMF_EstopVarsayilanDenendi

; LN L7 · D2.67 / D2.77: kanca bağlamı Tauri'nin KENDİ bağlamına döner (`SetContext`, utils.nsh — currentUser → current, perMachine →
; all; un.onInit de bunu çağırır). Eskiden kanca sabit `SetShellVarContext all` ile bitiyordu → ardından şablonun kısayol silmesi
; ($SMPROGRAMS / $DESKTOP) tüm-kullanıcılar dizinine bakıyor, kullanıcının kısayolları KALIYORDU; `$APPDATA` ProgramData'ya çözülüyordu.
; Makro tanımı yoksa (kancanın tek başına derleme sınaması) currentUser'ın karşılığı.
!macro PEMF_BAGLAMI_GERI_YUKLE
  !ifmacrodef SetContext
    !insertmacro SetContext
  !else
    SetShellVarContext current
  !endif
!macroend

; I18N (Y157): kullanıcı iletileri launcher/i18n/{tr,en}.json → nsis.* içinde; aşağıdaki blok ÜRETİLİR (tools/i18n/launcher_make.py).
; Hooks dosyası MUI_LANGUAGE'dan ÖNCE !include edilir → dil kimliği sayısal (1055 Türkçe, 1033 İngilizce); yalnız tauri.conf.json
; bundle.windows.nsis.languages dilleri yazılır (yüklenmemiş dile LangString = yarım tablo; ölçüldü, -WX kırmızı).
; >>> I18N-DIL — ÜRETİLMİŞ (tools/i18n/launcher_make.py): ELLE DÜZENLEMEYİN. Kaynak launcher/i18n/{tr,en}.json → nsis.*
; Yalnız tauri.conf.json bundle.windows.nsis.languages dilleri yazılır (yüklenmemiş dil = yarım tablo, -WX kırmızı).
LangString PEMF_estopDogrulanamadi 1055 "PEMF: bobin E-stop DOĞRULANAMADI (nsExec=$0 $1) — bobinleri ELLE kontrol edin; iz: $PEMF_VeriKoku\logs\uninstall_estop.log"
LangString PEMF_estopDogrulanamadiKutu 1055 "PEMF: bobin acil-durdurma DOĞRULANAMADI ($0).$\r$\n$\r$\nBobinleri ELLE kontrol edin (cihaz üzerindeki göstergeler / fiziksel kapatma).$\r$\n$\r$\nAyrıntı: $1$\r$\nKayıt: $PEMF_VeriKoku\logs\uninstall_estop.log"
LangString PEMF_estopDogrulandi 1055 "PEMF: bobin E-stop DOĞRULANDI — $1"
LangString PEMF_estopGonderiliyor 1055 "PEMF: aktif seans güvenliği — bobinlere E-stop gönderiliyor (port $2)…"
LangString PEMF_kaldirildiKutu 1055 "PEMF Vet kaldırıldı.$\r$\n$\r$\nHASTA KAYITLARI, SEANS GEÇMİŞİ ve AI ANALİZ GEÇMİŞİ SİLİNMEDİ.$\r$\nTıbbi kayıt oldukları için kaldırma sırasında korunurlar.$\r$\n$\r$\nKonum:$\r$\n$PEMF_VeriKoku$\r$\n$\r$\nKalıcı silmek isterseniz bu klasörü elle silin. Seans CSV dosyaları, indirilen raporlar ('PEMF Vet' klasörü) ve aldığınız yedekler (seçtiğiniz yedek klasörü, Masaüstü) bu klasörün DIŞINDADIR; onları da ayrıca silin.$\r$\n$\r$\nVeteriner profilinde: yeniden kurup uygulama içinden de silebilirsiniz (Hastalar → Seç → 'Tüm Hastaları Sil', Geçmiş › Seanslar › Seç → 'Tümünü Seç' → 'Seçilenleri Sil', Geçmiş › Yapay zekâ › Seç → 'Tüm Analiz Geçmişini Sil'). 'Tümünü Seç' yalnız görünen seansları seçer; hepsi için veri klasörünü silin."
LangString PEMF_kayitlarKorundu 1055 "PEMF: Hasta kayıtları, seans geçmişi ve AI analiz geçmişi KORUNDU (tıbbi kayıt) — $PEMF_VeriKoku"
LangString PEMF_portGecersiz 1055 "PEMF: backend.port geçersiz ('$1') — varsayılan port deneniyor."
LangString PEMF_portVeriKokunden 1055 "PEMF: backend.port $INSTDIR'de yok — veri kökünden okundu."
LangString PEMF_surecDurduruluyor 1055 "PEMF: artık backend süreçleri durduruluyor…"
LangString PEMF_temizlikTamam 1055 "PEMF Vet temizliği tamamlandı."
LangString PEMF_veriSilIsaretli 1055 "PEMF: 'Uygulama verilerini sil' işaretli — indirilen çalışma-zamanı ve modeller kaldırılıyor…"
LangString PEMF_veriSilIsaretsiz 1055 "PEMF: 'Uygulama verilerini sil' işaretsiz — indirilen profiller/modeller KORUNUYOR (yeniden kurulumda tekrar inmez). Tamamen silmek için kaldırırken kutuyu işaretleyin."
LangString PEMF_yukseltmeKorunuyor 1055 "PEMF: yükseltme — indirilen modeller ve önbellek korunuyor (tekrar inmez)."
LangString PEMF_estopDogrulanamadi 1033 "PEMF: coil E-stop could NOT be confirmed (nsExec=$0 $1) — check the coils MANUALLY; log: $PEMF_VeriKoku\logs\uninstall_estop.log"
LangString PEMF_estopDogrulanamadiKutu 1033 "PEMF: coil emergency stop could NOT be confirmed ($0).$\r$\n$\r$\nCheck the coils MANUALLY (indicators on the device / switch the device off).$\r$\n$\r$\nDetails: $1$\r$\nLog: $PEMF_VeriKoku\logs\uninstall_estop.log"
LangString PEMF_estopDogrulandi 1033 "PEMF: coil E-stop CONFIRMED — $1"
LangString PEMF_estopGonderiliyor 1033 "PEMF: active session safety — sending E-stop to the coils (port $2)…"
LangString PEMF_kaldirildiKutu 1033 "PEMF Vet was uninstalled.$\r$\n$\r$\nPATIENT RECORDS, SESSION HISTORY and AI ANALYSIS HISTORY WERE NOT DELETED.$\r$\nThey are medical records, so they are kept when uninstalling.$\r$\n$\r$\nLocation:$\r$\n$PEMF_VeriKoku$\r$\n$\r$\nTo delete them permanently, delete this folder manually. Session CSV files, downloaded reports ('PEMF Vet' folder) and the backups you made (the backup folder you chose, the Desktop) are OUTSIDE this folder; delete them separately too.$\r$\n$\r$\nIn the Veterinarian profile: you can also reinstall and delete them from within the app (Patients → Select → 'Delete All Patients', History › Sessions › Select → 'Select All' → 'Delete Selected', History › AI › Select → 'Delete All Analyses'). 'Select All' only selects the sessions shown; to delete all of them, delete the data folder."
LangString PEMF_kayitlarKorundu 1033 "PEMF: Patient records, session history and AI analysis history were KEPT (medical records) — $PEMF_VeriKoku"
LangString PEMF_portGecersiz 1033 "PEMF: backend.port is invalid ('$1') — trying the default port."
LangString PEMF_portVeriKokunden 1033 "PEMF: backend.port not found in $INSTDIR — read from the data folder."
LangString PEMF_surecDurduruluyor 1033 "PEMF: stopping the remaining backend processes…"
LangString PEMF_temizlikTamam 1033 "PEMF Vet cleanup completed."
LangString PEMF_veriSilIsaretli 1033 "PEMF: 'Delete the application data' is checked — removing the downloaded runtime and models…"
LangString PEMF_veriSilIsaretsiz 1033 "PEMF: 'Delete the application data' is not checked — downloaded profiles/models are KEPT (they will not be downloaded again when you reinstall). To delete them completely, check the box when uninstalling."
LangString PEMF_yukseltmeKorunuyor 1033 "PEMF: upgrade — downloaded models and cache are kept (they will not be downloaded again)."
; <<< I18N-DIL

!macro NSIS_HOOK_PREUNINSTALL
  ; --- HASTA GÜVENLİĞİ: backend'i ÖLDÜRMEDEN ÖNCE bobinlere E-stop gönder ---
  ; Launcher pencereyle birlikte düzgün kapandıysa bobinler zaten durduruldu. AMA launcher
  ; ÇÖKTÜ/zorla kapatıldıysa (ya da Tauri upgrade eski uninstaller'ı sessiz koşturursa)
  ; PEMF_Backend.exe orphan + bobinler HÂLÂ HASTANIN ÜZERİNDE ENERJİLİ olabilir. `taskkill /F`
  ; sinyalsizdir → backend'in graceful bobin-STOP'u ÇALIŞMAZ, bobinler firmware watchdog'una
  ; kalır. Bu yüzden önce donanım E-stop'unu POST'la. Portu launcher $INSTDIR\backend.port'a
  ; yazar (install_and_launch); uninstaller ayrı süreç olduğundan portu bu dosyadan bilir — 18K K1: dosya yok / bozuk / bayatsa
  ; (ya da dosyadaki backend'den sonra) varsayılan port da STOP hedefidir (aşağıda `pemf_estop_varsayilan`).
  Push $0
  Push $1
  Push $2
  Push $3  ; DENETİM 2026-09-06: E-stop sonuç-günlüğü için dosya tutamacı (aşağıda)
  ; --- LN L7 · D2.67 / D2.77: hasta verisinin GERÇEK kökü (KVKK iletisi + E-stop izi) — E-stop yolundan ÖNCE çözülür ki her dalda
  ;     dolu olsun. (1) launcher'ın backend'e verdiği kök ($INSTDIR\veri_koku.txt, UTF-16LE: Türkçe kullanıcı adlı yol bozulmaz);
  ;     (2) yoksa makine-geneli kök %PROGRAMDATA%\PEMF_System\PEMF_GUI VARSA o; (3) yoksa kullanıcının kökü $APPDATA\PEMF_GUI
  ;     (`current` bağlamında). Eskiden ileti sabit `$APPDATA\PEMF_GUI` diyordu ve `all` bağlamında C:\ProgramData\PEMF_GUI'ye
  ;     çözülüyordu — iki gerçek kökten hiçbiri değil.
  StrCpy $PEMF_VeriKoku ""
  ClearErrors
  FileOpen $0 "$INSTDIR\veri_koku.txt" r
  ${IfNot} ${Errors}
    FileReadUTF16LE $0 $PEMF_VeriKoku
    FileClose $0
  ${EndIf}
  ${If} $PEMF_VeriKoku == ""
    ReadEnvStr $0 PROGRAMDATA
    ${If} $0 != ""
    ${AndIf} ${FileExists} "$0\PEMF_System\PEMF_GUI\*.*"
      StrCpy $PEMF_VeriKoku "$0\PEMF_System\PEMF_GUI"
    ${Else}
      SetShellVarContext current
      StrCpy $PEMF_VeriKoku "$APPDATA\PEMF_GUI"
      !insertmacro PEMF_BAGLAMI_GERI_YUKLE
    ${EndIf}
  ${EndIf}
  ClearErrors
  FileOpen $0 "$INSTDIR\backend.port" r
  IfErrors pemf_estop_fallback
  FileRead $0 $1
  FileClose $0
  Goto pemf_estop_haveport
  pemf_estop_fallback:
  ; DENETİM 2026-08-04: "$INSTDIR == veri kökü" bugün DOĞRU ama TESADÜFİDİR ve hiçbir yerde
  ; zorlanmıyor. Tauri NSIS varsayılanı installMode=currentUser → $INSTDIR = $LOCALAPPDATA\
  ; PEMF Vet Client; launcher da backend.port'u install::default_install_root() ile TAM AYNI
  ; yere yazıyor (doğrulandı: PEMFVetClient.exe ile runtime/ yan yana). Biri "kurulum Program
  ; Files'a gitsin" deyip installMode=perMachine yaparsa bu eşitlik SESSİZCE bozulur: dosya
  ; açılamaz, E-stop atlanır, hemen ardından taskkill /F koşar → bobinler HASTANIN ÜZERİNDE
  ; ENERJİLİ kalır (ESP bobinleri 6-8'in firmware watchdog'u YOK). Kaldırıcı sessizce "başarılı"
  ; görünür. Bu yüzden kanonik veri köküne AÇIK bir yedek yol: hasta güvenliği tek bir
  ; yapılandırma varsayımına bağlı kalmasın.
  ; ⚠️ DENETİM 2026-08-04 (P2 — BU YEDEK YOLUN KENDİ HATASI): perMachine kaldırıcısında bağlam `all`'dır; O BAĞLAMDA
  ; `$LOCALAPPDATA` `C:\ProgramData`ya çözümlenir. Yani yedek yol, TAM DA yazıldığı senaryoda (installMode=perMachine) YANLIŞ
  ; dizine bakar ve E-stop yine atlanırdı — bobinler enerjili öldürülürdü. Okuma süresince bağlamı KULLANICIYA çevir, hemen
  ; sonra Tauri'nin kendi bağlamına geri dön. (LN L7: eskiden burada sabit `SetShellVarContext all` vardı — Tauri un.onInit
  ; currentUser'da `current` kurar [ÖLÇTÜM üretilmiş şablon `SetContext`]; `all`'a dönmek kısayol silmesini ve KVKK iletisini bozuyordu.)
  SetShellVarContext current
  ClearErrors
  FileOpen $0 "$LOCALAPPDATA\PEMF Vet Client\backend.port" r
  !insertmacro PEMF_BAGLAMI_GERI_YUKLE
  ; 18K K1: dosya yoksa STOP ATLANMAZ (eskiden `pemf_estop_done`'a atlıyordu → varsayılan porttaki backend STOP'suz ölüyordu).
  StrCpy $1 ""
  IfErrors pemf_estop_haveport
  FileRead $0 $1
  FileClose $0
  DetailPrint "$(PEMF_portVeriKokunden)"
  pemf_estop_haveport:
  StrCpy $PEMF_EstopDosyaPortu 0
  StrCpy $PEMF_EstopVarsayilanDenendi 0
  StrCmp $1 "" pemf_estop_varsayilan
  ; DENETİM 2026-08-04: $1 HAM satırdı ve doğrudan PowerShell -Command dizesine gömülüyordu.
  ; İki ayrı sorun: (a) backend.port kullanıcı-yazılabilir bir dizindedir (%LOCALAPPDATA%),
  ; içine `"` + `;` sokan biri keyfi komut çalıştırabilirdi; (b) FileRead satır-sonunu (CR/LF)
  ; de getirir → URL bozulur, PowerShell hatası try/catch'e düşer, E-stop SESSİZCE başarısız
  ; olur ama taskkill YİNE çalışır → bobinler enerjili kalır.
  ; IntOp, baştaki rakamları alıp gerisini atar; komutta ARTIK $1 değil SANİTİZE $2 kullanılır.
  IntOp $2 $1 + 0
  ${If} $2 < 1
  ${OrIf} $2 > 65535
    DetailPrint "$(PEMF_portGecersiz)"
    Goto pemf_estop_varsayilan
  ${EndIf}
  StrCpy $PEMF_EstopDosyaPortu $2
  pemf_estop_gonder:
  DetailPrint "$(PEMF_estopGonderiliyor)"
  ; -TimeoutSec 10: backend bu ucu "senkron MQTT publish ~7sn worst-case" diye belgeliyor;
  ; 3 sn ESP bobinleri (6-8) yayınlanmadan dolabiliyordu. /TIMEOUT: powershell.exe'nin kendisi
  ; (AV taraması / bozuk PSModulePath) asılırsa kaldırma SÜRESİZ donmasın.
  ; ⚠️ DENETİM 2026-09-06 (iki bağımsız gözden geçirici): burası `nsExec::Exec` + `Pop $0` (dönüş
  ; ATILIYOR) + PowerShell'de `| Out-Null ... catch {}` idi. HER başarısızlık türü — powershell
  ; engelli ("error"), 20 sn aşımı ("timeout"), bayat port → bağlantı reddi, backend >10 sn asılı,
  ; backend yanıt verdi ama `confirmed=false` (STM ya da ESP yolu DOĞRULANAMADI) — ya catch {}'e
  ; düşüyor ya da yığından atılıyordu. Kaldırıcı BAŞARILI E-stop ile BİREBİR AYNI görünüyor,
  ; "gönderiliyor…" basıp taskkill /F'e geçiyordu; log da yazmıyordu. Launcher çökmüş + backend
  ; yetimken bu, sert kill'den önceki TEK bobin-durdurma noktasıdır (hasta güvenliği).
  ; Artık: ExecToStack ile dönüş kodu + çıktı ALINIR; PowerShell tek-satırı RAPORLAR
  ;   çıkış 0 → "OK status=<status> confirmed=True"   (backend /api/hardware/emergency_stop yanıtı:
  ;   çıkış 2 → "OK status=<status> confirmed=False"   {status, confirmed, stmStopped, mqttResults…})
  ;   çıkış 1 → "FAIL=<istisna mesajı>"                (bağlantı yok / zaman aşımı / HTTP hatası)
  ; `confirmed -ne $true`: alan yoksa da DOĞRULANMADI sayılır (backend'in kendi fail-closed kuralı).
  ; Tırnak kullanılmaz (NSIS `'` sınırlayıcısı + -Command `"` sınırlayıcısıyla çakışmasın); Write-Host
  ; -NoNewline: tek satır, satır-sonu yok → günlük satırı bozulmaz. /OEM: powershell boruya OEM
  ; (cp857) yazar, Türkçe istisna mesajı DetailPrint'te okunur kalsın.
  ; Kaldırma HİÇBİR koşulda engellenmez/durdurulmaz — amaç görünürlük + kalıcı iz + elle kontrol uyarısı.
  ; YLI-A3.3 (O-13.1 · launcher L4 ikizi): yanıt PEMF İMZASIYLA okunur — `status` ∈ success/partial/error + `stmStopped` (bool) +
  ; `mqttResults` (dizi). Kapanış ucunun imzasız 2xx'i (yabancı servis / statik sayfa) "uç yok" sayılır → ACİL DURDUR ucu; DOĞRULANDI
  ; yalnız imza + `confirmed:true` + `status:success` (dizgeler tırnaksız: `Write-Output` komut kipinde çıplak sözcüğü dizge verir).
  ; ⚠️ GÖZDEN GEÇİRME 2026-09-06: PowerShell'in HER `$`'ı `$$` ile KAÇIRILIR (yalnız NSIS port kaydı `$2`
  ; çıplak kalır). makensis `'...'` içindeki `$(...)`'ı LangString sanıp (uyarı 6040) çalışma zamanında
  ; BOŞ dizgeye çözüyordu → derlenmiş kaldırıcı fiilen "OK status= confirmed= t=" / "FAIL=" gönderiyordu
  ; (gerçek derleme + koşturmayla ölçüldü). Çıkış kodları etkilenmiyordu ama günlük/uyarı teşhis
  ; değerini yitiriyordu. test_kanca_gercekten_nsis_ile_derlenir artık 6040/6000 uyarısında KIRMIZI.
  ; ⚠️ 2026-10-18 (sahip: "önceki oturumda ACİL DURDUR" bandı): ÖNCE kapanış ucu `/api/hardware/kapanis_durdur` (STOP'lar AYNEN;
  ; boşta kapanış mandalı DİSKE yazmaz, seans / bobin çalışırken yazar — launcher `safe_stop_coils` ile AYNI kural). Uç YOKSA
  ; (eski backend 405) ya da 2 sn içinde hata dönerse operatörün ACİL DURDUR ucu (`uc=2`) — bobin durdurma AZALMAZ; zaman
  ; aşımında ikinci istek YOK (kaldırma uzamasın). Gövde `{"onay":true}` tırnaksız üretilir (`@{onay=$true} | ConvertTo-Json`).
  ; 18K K2 (launcher L4 `durdur_iste` ile AYNI): HTTP HATA yanıtı (`Exception.Response` dolu — eski backend 405, reddedilen istek) süresi ne
  ; olursa olsun "uç yok" → ACİL DURDUR; 2 sn eşiği yalnız YANITSIZ hatalara (bağlantı / zaman aşımı) uygulanır. Eskiden yük altındaki eski
  ; backend'in 2 sn'yi aşan 405'i zaman aşımı sayılıp ACİL DURDUR denenmeden kill'e geçiliyordu (ölçüldü — 18K K2).
  nsExec::ExecToStack /OEM /TIMEOUT=20000 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "try { $$u = 1; $$t0 = Get-Date; $$ok = @(Write-Output success partial error); try { $$r = Invoke-RestMethod -Uri http://127.0.0.1:$2/api/hardware/kapanis_durdur -Method POST -ContentType application/json -Body (@{onay=$$true} | ConvertTo-Json -Compress) -TimeoutSec 10 } catch { if (-not $$_.Exception.Response -and ((Get-Date) - $$t0).TotalSeconds -ge 2) { throw }; $$r = $$null }; if (-not ($$r.status -in $$ok -and $$r.stmStopped -is [bool] -and $$r.mqttResults -is [array])) { $$u = 2; $$r = Invoke-RestMethod -Uri http://127.0.0.1:$2/api/hardware/emergency_stop -Method POST -TimeoutSec 10 }; Write-Host -NoNewline OK uc=$$u status=$$($$r.status) confirmed=$$($$r.confirmed) t=$$(Get-Date -Format s); if ($$r.confirmed -ne $$true -or $$r.status -ne $$ok[0] -or $$r.mqttResults -isnot [array]) { exit 2 }; exit 0 } catch { Write-Host -NoNewline FAIL=$$($$_.Exception.Message) t=$$(Get-Date -Format s); exit 1 }"'
  Pop $0  ; nsExec dönüş: süreç çıkış kodu YA DA "error" (başlatılamadı) / "timeout" (20 sn aşıldı)
  Pop $1  ; yakalanan çıktı (OK …/FAIL=…); $1'in ham port satırı $2'ye sanitize edildi, artık gerekmez.
          ; İki Pop ŞART: ExecToStack yığına İKİ öğe iter; biri kalsa aşağıdaki kayıt geri-yüklemesi kayar.
  ${If} $0 == "0"
    DetailPrint "$(PEMF_estopDogrulandi)"
  ${Else}
    DetailPrint "$(PEMF_estopDogrulanamadi)"
  ${EndIf}
  ; Kaldırıcının kendi günlüğü yoktur; kaldırmadan SONRA da okunabilen tek satırlık iz bırak.
  ; $PEMF_VeriKoku = KVKK gereği client-kaldırmanın ASLA silmediği GERÇEK veri kökü (yukarıda çözüldü; bkz. dosya başlığı +
  ; POSTUNINSTALL), logs\ = backend'in de yazdığı günlük dizini (install.rs::backend_log_path_with). Mutlak yol → bağlam
  ; dansı gerekmez (LN L7: eskiden `$APPDATA` için current ↔ all geçişi vardı). Dizin yok / yazma izni yok → IfErrors ile
  ; ATLANIR, kaldırma sürer.
  ClearErrors
  CreateDirectory "$PEMF_VeriKoku\logs"
  ClearErrors
  FileOpen $3 "$PEMF_VeriKoku\logs\uninstall_estop.log" a
  IfErrors pemf_estop_log_atla
  FileSeek $3 0 END
  FileWrite $3 "port=$2 nsExec=$0 $1$\r$\n"
  FileClose $3
  pemf_estop_log_atla:
  ; Etkileşimli kaldırmada kullanıcıya SÖYLE (yalnız DetailPrint sessizce kayar gider). ${Silent}
  ; (self-update /S) ve $UpdateMode (Tauri yükseltmesi eski kaldırıcıyı /UPDATE ile koşturur) dışarıda:
  ; oralarda MessageBox akışı KİLİTLER. Bu bir uyarıdır, kaldırma yine devam eder (Abort YOK).
  ; Kayıt yolu iletide $PEMF_VeriKoku (gerçek kök; LN L7 — eskiden LİTERAL %APPDATA%, makine-geneli kökte yanlış klasör).
  ${If} $0 != "0"
    ${IfNot} ${Silent}
    ${AndIf} $UpdateMode <> 1
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(PEMF_estopDogrulanamadiKutu)"
    ${EndIf}
  ${EndIf}
  ; STM STOP'un async seri-kuyruktan porta yazılması için bekle (backend flush deadline'ı 1.5s).
  Sleep 1800
  pemf_estop_varsayilan:
  ; --- 18K K1 · İG-8.27 NSIS ikizi: varsayılan port (launcher `orphan_durdurma_hedefleri` ile AYNI hedef kümesi) — BİR KEZ, port
  ; dosyasındaki portla aynıysa yinelenmez. Yoklama (çıkış): 3 = dinleyen yok (400 ms) · 4 = yanıt veren YABANCI servis (`/api/health`
  ; PEMF kimliği taşımıyor; 2xx–4xx) → STOP yok · 0 = PEMF ya da YANITSIZ (S-YLI.3: yük altındaki backend kimliğe 2 sn'de yanıt
  ; veremeyebilir; 5xx de kimlik söylemez) → aynı STOP satırı. PowerShell başlatılamadı / zaman aşımı → yine STOP (gönderim yalnız ARTAR).
  StrCmp $PEMF_EstopVarsayilanDenendi "1" pemf_estop_done
  StrCpy $PEMF_EstopVarsayilanDenendi "1"
  IntCmp $PEMF_EstopDosyaPortu ${PEMF_VARSAYILAN_PORT} pemf_estop_done
  StrCpy $2 ${PEMF_VARSAYILAN_PORT}
  nsExec::ExecToStack /OEM /TIMEOUT=15000 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "try { $$c = New-Object Net.Sockets.TcpClient; if (-not $$c.ConnectAsync([Net.IPAddress]::Loopback, $2).Wait(400)) { exit 3 } } catch { exit 3 }; try { $$h = Invoke-RestMethod -Uri http://127.0.0.1:$2/api/health -TimeoutSec 2 } catch { $$s = [int]$$_.Exception.Response.StatusCode; if ($$s -ge 200 -and $$s -lt 500) { exit 4 }; exit 0 }; if ($$h.service -eq (Write-Output PEMF-Vet)) { exit 0 }; exit 4"'
  Pop $0  ; yoklama çıkış kodu
  Pop $1  ; çıktı (boş)
  StrCmp $0 "3" pemf_estop_done
  StrCmp $0 "4" pemf_estop_done
  Goto pemf_estop_gonder
  pemf_estop_done:
  ; --- 2.4.5 #41: launcher açıkken Ayarlar'dan kaldırılınca bekçisi, aşağıda öldürülen backend'i "çöktü" sanıp yeniden AÇMASIN: sahiplik
  ; dosyası süreçten ÖNCE silinir (`arka_uc_yeniden_acilabilir`). Backend her başlatılışta dosyayı yeniden yazar; veri değildir.
  Delete "$INSTDIR\backend.sahiplik"
  SetShellVarContext current
  Delete "$LOCALAPPDATA\PEMF Vet Client\backend.sahiplik"
  !insertmacro PEMF_BAGLAMI_GERI_YUKLE
  ; --- Ardından backend sürecini durdur (orphan runtime/ dosya kilidini bırak) ---
  ; (Servis modunda NSSM yeniden başlatır; o senaryo Inno-backend uninstaller'ının alanı.)
  ; taskkill'i kayıt-geri-yüklemeden ÖNCE yap; her iki yolda (atla/ilerle) yığın burada [$3o,$2o,$1o,$0o].
  DetailPrint "$(PEMF_surecDurduruluyor)"
  ; LN L3 · Y82 (sahip): backend AĞAÇSIZ öldürülür (`/T` YOK) — oto-firmware yakıcısı `STM32_Programmer_CLI` backend'in çocuğudur;
  ; ağaçla öldürülürse kart yarım yazılmış uygulama alanıyla kalırdı. Bilinen çocuklar aşağıda ayrıca kapatılır (cloudflared adıyla,
  ; mosquitto YALNIZ bu kökten — LN L5) — launcher'daki `backend::ARTAKALAN_SURECLER` ile AYNI liste.
  nsExec::Exec /TIMEOUT=30000 'taskkill /F /IM PEMF_Backend.exe'
  Pop $0  ; taskkill nsExec dönüş-kodunu da AT
  ; ⚠️ DENETİM 2026-08-15 (kur→kaldır→yeniden-kur BOZULMASI): burada YALNIZ PEMF_Backend.exe
  ; öldürülüyordu. `/T` süreç-AĞACINI öldürür, yani backend HÂLÂ AYAKTAYSA çocukları olan
  ; mosquitto/cloudflared de gider. Ama backend daha ÖNCE çöktüyse/zorla kapatıldıysa (ya da
  ; launcher'ın `child.kill()`i — TerminateProcess ÇOCUK-AĞACINI öldürmez) mosquitto YETİM kalır:
  ; ebeveyn PID'i ölüdür → HİÇBİR ağaçta değildir → bu satır onu BULAMAZ. Üç sonucu vardı:
  ;   1) `runtime\...\mosquitto.exe` dosya-KİLİTLİ → POSTUNINSTALL'daki `RMDir /r "$INSTDIR\runtime"`
  ;      SESSİZCE başarısız (NSIS RMDir hata vermez) → kurulum kökü artıkla geride kalır,
  ;   2) yeniden kurulumda base re-extract o kilitli dosyaya çarpar → "os error 32",
  ;   3) yetim broker 1883'ü TUTAR → yeni backend kendi broker'ını bağlayamaz → MQTT ölü →
  ;      **ESP bobinleri 6-8 ULAŞILAMAZ** (STM 1-5 seri porttan çalışmaya devam eder, yani arıza
  ;      "yarı çalışan cihaz" gibi görünür ve teşhisi zordur).
  ; Launcher içi "Kaldır" düğmesi bu üçlüyü zaten `kill_stray_backends()` ile temizliyordu
  ; (core/src/backend.rs) — AMA kullanıcı Ayarlar ▸ Uygulamalar'dan kaldırdığında launcher HİÇ
  ; çalışmaz, yalnız bu kanca koşar. İki yol AYNI olmalı; isim listesi orayla birebir aynı tutulur.
  ; SIRA ÖNEMLİ: backend ÖNCE ölmeli — MosquittoSupervisor._monitor_loop (services/
  ; headless_services.py) broker'ı ölü görürse YENİDEN BAŞLATIR; önce mosquitto'yu öldürmek
  ; supervisor'ın onu geri getirmesine yarar. Backend zaten yukarıda öldürüldü.
  ; ⚠️ LN L5 · Y71 (sahip): mosquitto ADLA DEĞİL yalnız ikilisi BU kurulumun kökü ($INSTDIR) altındaysa öldürülür — sahadaki ESKİ
  ; kurulumun mosquitto SERVİSİNE (C:\Program Files\mosquitto) ve yabancı broker'lara dokunulmaz (launcher `YALNIZ_KOKTEN_OLDURULEN`
  ; ile AYNI kural; dosya kilidi derdi de yalnız kendi ikilimizden doğar). Kaldırıcı 32-bit → çocuk powershell de 32-bit: Get-Process
  ; .Path 64-bit sürecin yolunu OKUYAMAZ (null → hiçbir şey öldürülmezdi); Win32_Process.ExecutablePath (WMI) okur. Kök ve ad ortam
  ; değişkeniyle geçer (tırnaksız — NSIS `'` / -Command `"` sınırlayıcılarıyla çakışmaz; kökte kesme işareti olsa da bozulmaz).
  System::Call 'kernel32::SetEnvironmentVariable(t "PEMF_KALDIRMA_KOKU", t "$INSTDIR") i .r0'
  System::Call 'kernel32::SetEnvironmentVariable(t "PEMF_KALDIRMA_AD", t "mosquitto.exe") i .r0'
  ; YLI-A3.4: launcher çalışma kökünü HER ZAMAN `default_install_root` = %LOCALAPPDATA%\PEMF Vet Client'tan alır (exe başka dizine
  ; kurulsa da; bkz. yukarıdaki backend.port yedek yolu) → kullanıcı kurulum dizinini değiştirdiyse broker'ımız $INSTDIR altında
  ; DEĞİLDİR. İkinci kök kullanıcı bağlamında çözülür ve hemen Tauri bağlamına dönülür.
  SetShellVarContext current
  System::Call 'kernel32::SetEnvironmentVariable(t "PEMF_KALDIRMA_KOKU2", t "$LOCALAPPDATA\PEMF Vet Client") i .r0'
  !insertmacro PEMF_BAGLAMI_GERI_YUKLE
  nsExec::Exec /TIMEOUT=30000 'powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "foreach ($$k in @($$env:PEMF_KALDIRMA_KOKU, $$env:PEMF_KALDIRMA_KOKU2) | Where-Object { $$_ } | ForEach-Object { $$_.TrimEnd([char]92) + [char]92 }) { Get-CimInstance -ClassName Win32_Process -ErrorAction SilentlyContinue | Where-Object { $$_.Name -eq $$env:PEMF_KALDIRMA_AD -and $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$k, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue } }"'
  Pop $0
  nsExec::Exec /TIMEOUT=30000 'taskkill /F /IM cloudflared.exe /T'
  Pop $0
  Sleep 800
  Pop $3  ; orijinal $3 geri yüklenir
  Pop $2  ; orijinal $2 geri yüklenir
  Pop $1  ; orijinal $1 geri yüklenir
  Pop $0  ; orijinal $0 geri yüklenir
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; --- İndirilen payload'u (runtime ~600MB + ai_models ~2GB + cache = profiller + uygulama çekirdeği)
  ;     NE ZAMAN sileriz? Tauri'nin KENDİ kaldırması payload'a DOKUNMAZ (Section Uninstall yalnız
  ;     launcher exe'sini siler; `RMDir "$INSTDIR"` ÖZYİNELEMESİZ = doluysa no-op). Payload'ı silen
  ;     TEK yer BU hook. Üç durum:
  ;   1) YÜKSELTME (Tauri eski uninstaller'ı `/UPDATE` ile koşturur; /S EKLEMEZ — bkz. aşağıdaki
  ;      DENETİM notu) → KORU (3GB tekrar inmesin; SHA-cache anında geçer).
  ;   2) İnteraktif + 'Uygulama verisini sil' İŞARETLİ            → TAM temizlik.
  ;   3) İnteraktif + İŞARETSİZ (checkbox VARSAYILANI)             → KORU. (#bug-fix: eskiden checkbox'a
  ;      BAKILMADAN interaktif her kaldırmada silinirdi → kullanıcı kutuyu işaretlemese bile profiller
  ;      gidiyor, yeniden kurulumda ~2.6GB TEKRAR iniyordu. Artık işaretsiz = indirilen her şey KORUNUR
  ;      → silip yeniden kurunca profiller anında hazır, tekrar İNMEZ.)
  ; $DeleteAppDataCheckboxState: Tauri'nin un.ConfirmLeave'de okuduğu kutu durumu (1=işaretli); bu hook
  ; Section Uninstall sonunda (checkbox-silmesinden SONRA) çalışır → değer geçerlidir.
  ; ⚠️ DENETİM 2026-08-04: yükseltme tespiti ${Silent} ile yapılıyordu ve bu YANLIŞTI.
  ; Üretilen installer.nsi:352 eski uninstaller'ı `"...uninstall.exe" /UPDATE _?=<dir>` ile çağırır —
  ; `/S` EKLEMEZ → yükseltmede ${Silent} FALSE'tur. Onay sayfası da yalnız PASSIVE modda atlanır
  ; (installer.nsi:458 un.SkipIfPassive), yani interaktif yükseltmede 'Uygulama verisini sil' kutusu
  ; kullanıcıya GÖSTERİLİR. Kutu işaretliyse bu blok ~3 GB runtime+model'i YÜKSELTME sırasında
  ; siliyordu (tam da kaçınmak istediği şey). Tauri kendi app-data silmesini zaten
  ; `$DeleteAppDataCheckboxState = 1 ${AndIf} $UpdateMode <> 1` ile koruyor (installer.nsi:821-822);
  ; aynı değişkeni burada da kullan. ($UpdateMode installer.nsi:69'da global, :741'de bu
  ; Section'dan ÖNCE ayrıştırılıyor → hook çalışırken DOLUDUR.)
  ${If} ${Silent}
  ${OrIf} $UpdateMode = 1
    DetailPrint "$(PEMF_yukseltmeKorunuyor)"
    ; YH · S-YH.2 (sahip Y294): GERÇEK sessiz kaldırmada (`uninstall.exe /S`, yükseltme DEĞİL) indirilenler ve veri kökü kaydı
    ; (`veri_koku.txt` — yeniden kurulum aynı hasta veri kökünü bulsun) KORUNUR, ama `backend.port` SİLİNİR: PREUNINSTALL her yolda
    ; önce bobin E-stop'unu POST'ladı, sonra `taskkill /F /IM PEMF_Backend.exe` ile backend'i öldürdü → dosya ölü bir portun bayat
    ; ipucudur (işaretli dal aşağıda onu zaten siliyor). Yükseltmede (`/UPDATE`) hiçbir şey silinmez — launcher yeni backend'i
    ; başlatınca dosyayı yeniden yazar. Kapı: launcher/tests/test_YH_SYH2_silent_uninstall_backend_port_deleted_data_kept.py.
    ${If} $UpdateMode <> 1
      Delete "$INSTDIR\backend.port"
    ${EndIf}
  ${ElseIf} $DeleteAppDataCheckboxState = 1
    DetailPrint "$(PEMF_veriSilIsaretli)"
    RMDir /r "$INSTDIR\runtime"
    RMDir /r "$INSTDIR\ai_models"
    RMDir /r "$INSTDIR\cache"
    ; DENETİM: burada `RMDir /r "$INSTDIR"` vardı. Tauri şablonu (installer.nsi:771) BİLEREK
    ; ÖZYİNELEMESİZ `RMDir "$INSTDIR"` kullanır — $INSTDIR kullanıcının seçtiği herhangi bir dizin
    ; olabilir (MUI_PAGE_DIRECTORY gösteriliyor, installer.nsi:384) ve /r o dizindeki PEMF-dışı
    ; her şeyi de yok eder. Kendi bıraktığımız dosyaları TEK TEK silip özyinelemesiz RMDir yap:
    ; dizin bize aitse boşalıp gider, kullanıcının başka dosyası varsa DOKUNULMAZ.
    ; DENETİM 2026-08-04 (P3): liste EKSİKTİ. `selfupdate_attempt.json` (bu denetimde eklendi)
    ; ve `installed_profiles.json.bak` (atomik yazımın yedeği — kurulu makinede diskte GÖRÜLDÜ)
    ; atlanıyordu → özyinelemesiz `RMDir "$INSTDIR"` boş olmayan dizinde BAŞARISIZ olur ve
    ; kurulum dizini artıkla birlikte geride kalır. Yeni bir durum dosyası eklenirse BURAYA da
    ; eklenmeli (aynı küme: extract.rs::PROFILE_FORBIDDEN_TOP).
    Delete "$INSTDIR\installed_profiles.json"
    Delete "$INSTDIR\installed_profiles.json.bak"
    Delete "$INSTDIR\pending_install.json"
    Delete "$INSTDIR\selfupdate_attempt.json"
    Delete "$INSTDIR\selfupdate_inprogress.json"
    ; GK · güncelleme onayı kaydı (Y253 / Y254; core/src/update_approval.rs) + atomik yazımın geçici dosyası.
    Delete "$INSTDIR\guncelleme_onayi.json"
    Delete "$INSTDIR\guncelleme_onayi.json.tmp"
    ; DK (istem 61): profil dosya listeleri (core/src/model_list.rs) + atomik yazımın geçici dosyası.
    Delete "$INSTDIR\model_listeleri.json"
    Delete "$INSTDIR\model_listeleri.json.yaziliyor"
    Delete "$INSTDIR\backend.port"
    ; GI3 GB-A3: sahiplik sırrı (backend::SAHIPLIK_DOSYASI — aynı küme: extract.rs::PROFILE_FORBIDDEN_TOP).
    Delete "$INSTDIR\backend.sahiplik"
    ; DENETİM 2026-08-06: "Beni hatırla" oturumu (DPAPI ile şifreli Supabase access+refresh
    ; jetonu) bu denetimde eklendi ve listeye ALINMAMIŞTI. İki sonucu vardı: (1) özyinelemesiz
    ; `RMDir "$INSTDIR"` dolu dizinde başarısız olup kurulum kökünü artıkla geride bırakıyordu
    ; (yukarıdaki 2026-08-04 notunun aynısı), (2) `core/src/secret_store.rs` modül başlığındaki
    ; "blob install_root içinde tutulur → uygulama kaldırılınca oturum da gider" güvencesi
    ; GERÇEK DEĞİLDİ: kullanıcı uygulamayı kaldırsa da jetonu diskte kalıyordu.
    Delete "$INSTDIR\auth_session.bin"
    ; 2.4.5 #40: çevrimdışı açma kaydı (offline_account::CEVRIMDISI_HESAP_DOSYASI; şifre içermez) — kaldırmada birlikte gider.
    Delete "$INSTDIR\auth_offline.bin"
    ; 2.4.5 #2: sunucunun silme işareti (offline_account::SILME_ISARETI_DOSYASI) + atomik yazımın geçici dosyası.
    Delete "$INSTDIR\auth_offline_revoked.json"
    Delete "$INSTDIR\auth_offline_revoked.json.tmp"
    ; 2026-10-18: oturum tanı günlüğü (secret_store::oturum_gunlugu_path) — kaldırmada birlikte gider.
    Delete "$INSTDIR\launcher_oturum.log"
    ; 2026-10-18: "Beni hatırla" tercih işareti (secret_store::hatirla_isareti_path).
    Delete "$INSTDIR\auth_remember.flag"
    ; DENETİM 2026-08-23 (C14): liste ÜÇÜNCÜ kez geride kalmıştı. 2026-08-08/09'da eklenen üç kök
    ; durum dosyası buraya işlenmemişti; aynı yorumun (yukarıda) koyduğu kural fiilen bozuktu.
    ; `installed_packages.json` = kurulu paket kaydı, `install_id.txt` = kademeli-yayın dilimi
    ; (kaldır-yeniden kur sonrası cihaz aynı dilimde sıkışıyordu), `backup_dir.txt` = yedek hedefi.
    Delete "$INSTDIR\installed_packages.json"
    Delete "$INSTDIR\install_id.txt"
    Delete "$INSTDIR\backup_dir.txt"
    ; LN L7 · D2.76: launcher'ın backend'e verdiği veri kökü kaydı (aynı küme: extract.rs::PROFILE_FORBIDDEN_TOP).
    Delete "$INSTDIR\veri_koku.txt"
    Delete "$INSTDIR\runtime_attempt.json"
    ; ⚠️ SAHNELEME DİZİNLERİ: yalnız `runtime` siliniyordu. Kesintiye uğramış bir güncellemeden
    ; kalan bu kardeşler (her biri ≤1,19 GB) HİÇBİR yolla silinmiyordu → kaldırma "başarılı"
    ; görünürken diskte gigabaytlar kalıyordu.
    RMDir /r "$INSTDIR\runtime.new"
    RMDir /r "$INSTDIR\runtime.old"
    RMDir /r "$INSTDIR\runtime.bozuk"
    RMDir "$INSTDIR"
    ; Yükseltme-öncesi eski boşluksuz kurulum kökü (rename migrasyonu atlanmışsa) kalıntısı.
    RMDir /r "$LOCALAPPDATA\PEMFVetClient"
    ; Tauri/WebView2 app-verisi (mevcut kimlik + eski "vpemf" kimlik kalıntısı).
    RMDir /r "$APPDATA\com.pemfmedical.vetclient"
    RMDir /r "$LOCALAPPDATA\com.pemfmedical.vetclient"
    RMDir /r "$APPDATA\com.vpemf.client"
    RMDir /r "$LOCALAPPDATA\com.vpemf.client"
    ; Eski client registry ayarları (bugün com.pemfmedical; eski sürüm "vpemf" bırakırdı).
    DeleteRegKey HKCU "Software\vpemf"
    ; ⚠️ KALDIRMA DENETİMİ 2026-08-29: per-user `PEMF_System` kalıntısı hiçbir yerde
    ; silinmiyordu. Ayak izi tanımı (`pemf_footprint.ps1`) onu `Kvkk=$false` işaretliyor —
    ; yani TIBBİ VERİ DEĞİL, silinmesi gerekiyordu; ama aşağıdaki not "ProgramData/hotspot
    ; ADMIN uninstaller'ın işi" derken bu PER-USER dizini de kapsıyor sanılmıştı. Ölçüldü:
    ; kaldırmadan sonra `hotspot.log` geride kaldı. Buradaki yol kullanıcı-kapsamlıdır ve
    ; admin GEREKTİRMEZ → kancanın işi. (ProgramData tarafı gerçekten admin uninstaller'da.)
    RMDir /r "$LOCALAPPDATA\PEMF_System"
    DetailPrint "$(PEMF_temizlikTamam)"
  ${Else}
    DetailPrint "$(PEMF_veriSilIsaretsiz)"
    ; YH B2 · Y296 (sahip): etkileşimli kaldırmada kutu İŞARETSİZKEN de sessiz kaldırmanın (S-YH.2) aynısı — ölü backend'in bayat
    ; `backend.port`'u SİLİNİR, veri kökü kaydı (`veri_koku.txt`) ve indirilenler KALIR. Bu dala yükseltme (`/UPDATE`) GİRMEZ
    ; (yukarıdaki `$UpdateMode = 1` dalı). Kapı: launcher/tests/test_YH_Y296_interactive_uninstall_unchecked_port_deleted.py.
    Delete "$INSTDIR\backend.port"
  ${EndIf}
  ; ── KVKK AÇIKLIĞI (2026-08-08) ────────────────────────────────────────────────────────────
  ; "Uygulama verilerini sil" kutusu tıbbi veriyi SİLMEZ (yalnız indirilen runtime/model/önbellek).
  ; Kutuyu işaretleyen kullanıcı makul olarak "verilerim gitti" diye anlar → YANLIŞ GÜVENCE.
  ; Denetim Masası'ndan kaldıranlar client'ın açıklayıcı diyaloğunu GÖRMEZ; burada söylemek
  ; tek şansımız. Log'a her zaman yazılır; etkileşimli kaldırmada ayrıca gösterilir.
  ; ⚠️ ${Silent} kontrolü ŞART: self-update `/S` ile kurar; orada MessageBox kurulumu KİLİTLERDİ.
  DetailPrint "$(PEMF_kayitlarKorundu)"
  ${IfNot} ${Silent}
  ${AndIf} $UpdateMode <> 1
    MessageBox MB_OK|MB_ICONINFORMATION "$(PEMF_kaldirildiKutu)"
  ${EndIf}
  ; NOT: hasta veri kökü ($PEMF_VeriKoku — %PROGRAMDATA%\PEMF_System\PEMF_GUI ya da %APPDATA%\PEMF_GUI; hasta DB +
  ; SQLCipher/Fernet anahtarları) HER YOLDA KORUNUR (KVKK). İletideki konum PREUNINSTALL'da çözülen GERÇEK kök (LN L7).
  ; Servisler (PemfBackend/mosquitto), C:\Program Files\PEMF Backend, C:\ProgramData\*,
  ; PEMF-Hotspot görevi, firewall kuralları → ADMIN "PEMF Backend" uninstaller'ının işi.
!macroend

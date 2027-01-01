# launcher/ — İnce İstemci (Tauri v2 Rust) · "PEMF Vet Client"

Kullanıcının indirdiği **ince istemci**: manifest'i okur, katmanlı runtime'ı (`base-app.zip` + `base-deps.zip`) + profil/model zip'lerini internetten
çeker, SHA doğrular, açar, frozen backend'i başlatır ve tarayıcı UI'sini açar. Kendini de günceller.
Cargo **workspace** (üye: `core` + `app`). Sürüm: **[`versions.json`](../tools/version/versions.json)** →
`tools/build/sync_versions.ps1` `Cargo.toml` + `tauri.conf.json`'a yazar (buraya sürüm yazma —
eski "1.9.5" notu gerçek sürüm 1.9.31'ken hâlâ burada duruyordu, 2026-08-18'de kaldırıldı).

> Tam build+yayın: [`../docs/BUILD.md`](../docs/BUILD.md) §3. Sözleşme: [`../docs/LAUNCHER_SPEC.md`](../docs/LAUNCHER_SPEC.md).

## Yapı
### `core/` — `pemf-launcher-core` (UI'dan bağımsız motor)
| Dosya | Görev |
|---|---|
| `manifest.rs` | Manifest ayrıştırma + `LauncherInfo` (self-update alanları) |
| `net.rs` | Devam-ettirilebilir `.part` indirmeleri, **host-pinli**, boyut/timeout/redirect-pin |
| `verify.rs` · `extract.rs` | SHA256 doğrulama · zip açma (path-safety, zip-slip/symlink koruması) |
| `flow.rs` | Kurulum durum-makinesi: `ManifestFetched → Plan → Downloading → Reconnecting → Verifying → Cached → Extracting → StartingBackend{port} → Ready{url}` (`Plan` = inecek paketler; ekranda adım değildir). Yarım takas kurtarması kurulum kilidini tutar: başka pencere kuruyorsa ağaca dokunmaz |
| `overall_progress.rs` | Akışın TEK toplam yüzdesi + paket sırası ("Uygulama indiriliyor (1/2)") — `Plan` ile baştan bilinir, ekranda geri gitmez |
| `single_instance.rs` | Bu kurulumun başlatıcısı zaten açıksa ikinci açılış onu öne getirir ve çıkar; önceki pencere yanıt vermezse normal açılır (fail-open) |
| `backend.rs` | Frozen backend'i çalıştır/öldür. **E-STOP (tıbbi güvenlik):** `safe_stop_coils()` sert-kill'den ÖNCE `POST /api/hardware/emergency_stop` yapar; `kill_stray_backends()` yetim süreçleri temizler (birim testi E-stop POST'unu doğrular) |
| `backend_watch.rs` | **Arka uç bekçisi** (2.4.5) — başlatıcının açtığı arka uç kendiliğinden kapanırsa fark eder, en çok 3 kez (1 / 5 / 15 sn arayla) yeniden açar; olmazsa ekran «kapandı» der ve «Yeniden başlat» düğmesi gösterir. Çıkışta, güncellemede, kaldırmada ve Windows kapanırken yeniden AÇMAZ; başlatıcının açmadığı (sahiplenilen) arka uca dokunmaz, yalnız durduğunu söyler. Bobin sürmez, seansı sürdürmez, ACİL DURDUR kilidini değiştirmez |
| `auth.rs` | **Supabase Auth (REST)** — client girişi. Kendi host-pini + kendi ajanı (Supabase `net::ALLOWED_HOSTS`'a **EKLENMEZ**; o liste `update_manager.py` ile eş). `Session::Debug` jetonları `***` maskeler |
| `secret_store.rs` | **"Beni hatırla"** — Windows DPAPI (`CryptProtectData`, kullanıcı kapsamı + entropi), blob `install_root/auth_session.bin`. Windows dışında **kalıcı saklama YOK** (düz metin yazılmaz). `rotasyonu_isle()` = pencerenin döndürdüğü jetonu işle: boş jeton ve aynı hesabın daha eski jetonu yazılmaz; kayıt yoksa yalnız kullanıcı «Beni hatırla»yı seçmişse (`auth_remember.flag`) yazılır; başka hesap yazılır (başlatıcı pencerenin son hesabını hatırlar) |
| `offline_account.rs` | **Çevrimdışı açma kaydı** (2.4.5) — internet yokken «Çevrimdışı başlat», e-posta + şifreyi bu bilgisayarda daha önce sunucuyla doğrulanan hesapla yerelde eşleştirir; «Beni hatırla» gerekmez. `install_root/auth_offline.bin` (DPAPI): e-posta + tuz + geri döndürülemeyen doğrulama değeri (PBKDF2, 600.000 tur); **şifre ve jeton SAKLANMAZ**. Çıkışta (başlatıcı / pencere), şifre değişince, hesap silinince, sunucu oturumu iptal edince ve kaldırmada silinir; süre sınırı yok. Penceredeki çıkışı ve şifre değişikliğini sunucu kurulum kökündeki silme işaretine de yazar (e-postanın özeti + an; `SILME_ISARETI_DOSYASI`): sunucu çökse bile başlatıcı kaydı okuyunca siler, işareti kaldırır. Çıkışta işarete `cikis` anahtarı da konur: başlatıcı saniyede bir ve açılışta bakar, «Beni hatırla» kaydını ve bellekteki oturumu da kapatır (şifre değişikliği, çökme ve okunamayan işaret kapatmaz) |
| `disk.rs` | Kurulum-öncesi **boş alan kapısı** + manifest'te ARTIK geçmeyen ölü önbellek paketlerini temizle. **Ölçülemezse ENGELLEMEZ** (kolaylık, güvenlik kapısı değil) |
| `firewall.rs` | Windows inbound kural durumu — API (çocuğun GERÇEK portu: `backend.port`, yoksa 8000) + keşif UDP 5051 (mobil klinik bağlantısı); adlı kural İÇERİKLE (protokol · port · program · etkin · Allow · gelen · tüm profiller) doğrulanır, başka programın aynı adlı kuralına dokunulmaz. **Fail-open**, DÖRT-durumlu (kural-yok / engelli / gereksiz / okunamadı — sorgu düşerse uyarı yok, "Ayarlar" altında «Ayrıntı» + günlük); kural ekleme YÖNETİCİ ister (launcher bilerek yükseltilmemiş) | ⚠️ "İzin ver" (Y278): standart hesapta Windows'un PEMF için yazdığı ENGEL kuralını yalnız PEMF'in kendi backend'i ve mosquitto'su için kaldırıp izin kurar; başka programların kuralına dokunmaz.
| `update_approval.rs` | **Güncelleme onayı** (Y253 / Y254) — yeni sürüm KULLANICI onayıyla iner ve kurulur: tek pencere, "Şimdi değil"; zorunlu güncelleme onaysız; seans sürerken bekler, bitince bobinler durdurulur, kurulur ve uygulama yeniden başlar. Soru açılışı BLOKLAMAZ ("Başlat" açık kalır) |
| `share.rs` | **İkinci Windows hesabı** (Y182) — paylaşılan yerel grup "PEMF Data Users" + veri dizini / korumalı sır ve kimlik dosyalarına grup izni, tek yönetici onayıyla; kart, durum belirlenemese de eylem söyleyen metinle görünür |
| `lang.rs` | **Çok dillilik** — `launcher/i18n/{tr,en}.json` ikiliye gömülü; arayüz aynı katalogdan; Rust iletileri `t()` ile |
| `lock_retry.rs` | Güncelleme takasındaki klasör taşıma / silme — dosyayı o an başka süreç okuyorsa (virüs tarayıcısı, arama) kilit geçene dek en çok 60 sn yineler; başka hatada beklemez |
| `cache.rs` · `model_list.rs` | **İndirme önbelleği** (DK · Y315) — zip saklama kuralı (internetsiz onarım için yalnız gerektiği kadar), "Önbelleği temizle", depolama özeti · kurulu her profilin dosya listesi (kurulum kökünde; kaldırma ve güncelleme yetimleri bununla silinir) · eski sürümlerden kalan, hiçbir pakette olmayan ürün modellerinin silinmesi (`retired_models.json`; yalnız adı, boyutu ve özeti tutan dosya, eski sürüme dönüş kapandıktan sonra) |
| `install.rs` · `platform.rs` · `lib.rs` | Kurulum yerleşimi (+ off-site yedek hedefi `PEMF_BACKUP_DIR`) · platform yardımcıları · API (`test_source.rs` yalnız testlerde: kaynak sırası denetimi) |

### `app/` — `pemf-vet-client` (Tauri v2 binary `PEMFVetClient`)
- `tauri.conf.json`: ürün "PEMF Vet Client", id `com.pemfmedical.vetclient`, **`withGlobalTauri: true` ŞART** (yoksa UI donar), frontend `./ui` (uygulamanın yazı tipi `ui/fonts/` içinde, ağdan istenmez), katı CSP.
- `app/src/main.rs` (+ `include!` ile aynı modüle katılan ince Tauri kabuğu `app/src/shell.rs`: komut kaydı `generate_handler!`, pencere / WebView / UAC sarmalayıcıları) komutları: `detect_environment`, `fetch_profiles`, `install_and_launch`, `start_installed` · `kendiliginden_baslatilabilir` (salt okur: akışın durdurduğu uygulama kendiliğinden yeniden açılabilir mi — `true` · `"kilit"` = kurulum başka pencerede · `"kurulum"` = yarım ya da doğrulanmamış kurulum), `repair`, `remove_profiles`, `uninstall`, `get_progress` · `get_prefetch_progress`, `arka_uc_durumu` (bekçinin söylediği: çalışıyor / yeniden açılıyor / durdu; arayüz 2 sn'de bir sorar), `pause_install` · `resume_install` · `cancel_install` · `discard_pending`, `open_url` · `app_window_open`, `depolama_ozeti` · `onbellegi_temizle` · `kaldirma_veri_konumu`, `paylasim_durumu` · `paylasim_kur` (ikinci Windows hesabı, Y182), `guncelleme_ozeti` · `guncelleme_onayini_kaydet` · `guncelleme_onayini_temizle` · `guncelleme_engeli` · `guncelleme_modu` (Y253 / Y254), `dil_bilgisi` · `dil_ayarla`, **`apply_self_update`** (launcher binary'sini sessiz, SHA-doğrulanmış, `/S` currentUser kurulum → relaunch), **kurulu runtime** için `check/prefetch/apply_runtime_update` (runtime katmanları/profil arka planda güncelle), `firewall_durumu · firewall_kurali_ekle` (tek tık YÜKSELTİLMİŞ), `yedek_hedefi_durumu · yedek_hedefi_sec` (off-site yedek klasörü), **`auth_status` · `auth_login` · `auth_offline` («Çevrimdışı başlat») · `auth_logout`**.
- **Oturum devri (E-özelliği sözleşmesi):** client Supabase ile giriş yapar; backend ayağa kalktıktan sonra, uygulama penceresi açılmadan **ÖNCE** `POST http://127.0.0.1:<port>/api/auth/desktop-session` ile oturumu devreder → uygulama kendi login'ini **atlar** (çift giriş yok). İnternetsiz açılan hesap jetonsuz devredilir (`{"cevrimdisi": true, "email"}`; program profil ekranına geçer, bulut işleri yeniden giriş ister). `DELETE` = çıkış; yanıttaki `cevrimdisi_sil` çıkan / şifresi değişen hesabın çevrimdışı kaydını sildirir. Jetonlar **yalnız loopback**'e gider, **loglanmaz**, UI'da gösterilmez. Backend ucu yoksa (eski runtime — ör. 1.9.48 öncesi tek-parça `base.zip` → 404/405) sessizce geçilir.
- **Oturum rotasyon senkronu (saha arızası 2026-08-24) + [F5] kapanış-öncesi son yakalama:** uygulama penceresi refresh jetonunu döndürür; döndürülen jeton yalnız pencerede kalırsa DPAPI kopyası bayatlar → sonraki açılışta `SessionRevoked` → "Beni hatırla" boşuna parola sorar. Launcher backend'ten oturumu **60 sn'de bir GET** ile okuyup `secret_store::rotasyonu_isle` ile diske işler; **teardown'da** (`safe_stop_coils` SONRASI, `child.kill()` ÖNCESİ) 60 sn döngüsünün kaçırdığı son jeton için **son bir yakalama** yapar. ⚠️ Yalnız BU oturumun TRACKED backend'inde; orphan/`backend.port` dalında ASLA (başka sürecin jetonunu okumak = loopback-jeton-zehirlenmesi).
- **Açılış sırası (P0, 2026-08-06):** `auth_status` → **yerel** ortam taraması (ekran HEMEN çizilir) → manifest **arka planda**. Manifest çekimi kısa bütçeli + duvar-saati tavanlı (`net::fetch_string_pinned_budgeted`); gelmezse client çevrimdışı moda düşer, **kurulu uygulama yine başlatılabilir**; ağ geri gelince client artan aralıkla yeniden dener ve çevrimiçine döner.
- **NSIS:** `app/windows/hooks.nsi` kaldırma-öncesi `$INSTDIR\backend.port`'u okur ve **kaldırmadan önce donanım E-stop POST'lar**; per-user kurulum, hasta DB'sini (launcher'ın backend'e verdiği kök: `%PROGRAMDATA%\PEMF_System\PEMF_GUI`, yazılamazsa `%APPDATA%\PEMF_GUI` — `$INSTDIR\veri_koku.txt`; KVKK) **korur** ve kaldırma iletisinde o kökü gösterir (LN L7).

## Build
```powershell
cd launcher\app
npx @tauri-apps/cli build         # cargo + NSIS
# → launcher\target\release\bundle\nsis\PEMF Vet Client_<sürüm>_x64-setup.exe
# yayın için: PEMFVetClient-Setup.exe adına kopyala → gh release launcher-v<sürüm>
```

## ⚠️ Dikkat
- **npm ile derlenmez** (app'te build package.json yok) → `npx @tauri-apps/cli build` (cargo).
- **AYRI yayınlanır:** runtime katmanı (`base-app.zip`/`base-deps.zip`)/APK republish launcher binary'yi güncellemez.
- `withGlobalTauri: true` ve **E-stop-önce-kill** davranışını bozma (güvenlik + UI donması).
- **Sayfanın tek izni olay dinlemektir** (`app/capabilities/launcher-window.json`, yalnız `main` penceresi). Dosya silinirse «pencere açıldı» ve «kart yazılıyor» olayları sessizce düşer; izin eklemek `test_C0_launcher_contract_list.py`'de gerekçe ister. İlerleme olayla değil `get_progress` yoklamasıyla okunur.
- **Bloklayan komutları senkron yapma:** Tauri komut varsayılanı `Blocking`'dir (gövde IPC/olay-döngüsü thread'inde koşar) → ağ/E-stop içeren komutlar `async fn` + `spawn_blocking` olmalı. `fetch_profiles` ve `uninstall` bu yüzden async'e taşındı.
- **Çevrimdışı erişilebilirlik (tıbbi):** internet yokken kurulu cihaz açılabilmeli. Kayıtlı oturum "süresi dolmuş" olsa bile kullanıcı kilitlenmez; yalnız sunucu jetonu **açıkça reddederse** (`SessionRevoked`) kayıt silinir. Kayıtlı oturum yoksa daha önce bu bilgisayarda doğrulanmış hesap e-posta + şifreyle açılır (`offline_account.rs`); şifre boşken program hesapsız başlar.
- Supabase host'unu `net::ALLOWED_HOSTS`'a **EKLEME** (o liste imzasız setup indirme yetkisi demektir).
- Sürüm bump: `Cargo.toml` **ve** `tauri.conf.json` AYNI olmalı.

---
İlgili: [docs/BUILD.md §3](../docs/BUILD.md) · [launcher sözleşmesi](../docs/LAUNCHER_SPEC.md) · [assets/release/ (manifest)](../assets/release/README.md)

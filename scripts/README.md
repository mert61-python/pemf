# scripts/ — Operasyon & Yardımcı Scriptler (PowerShell / Python)

Build, yayın, servis-kurulum, gateway/hotspot ve kaldırma scriptleri.

## Firmware (STM32 + ESP-S3)
| Script | Görev |
|---|---|
| `firmware_derle.py` | Her iki firmware'i de **gerçekten derler** (arm-none-eabi-gcc + arduino-cli), CubeIDE/Arduino IDE açmadan. ⚠️ Bağlanan ELF'te `_printf_float` sembolünü **ARAR**; yoksa derlemeyi DÜŞÜRÜR — o sembol olmadan tüm STM sensör telemetrisi sessizce ölür (2026-09-11 saha arızası). ⚠️ Bayrağı KENDİ vermez: CubeIDE'nin üreteceği ikiliyi ölçmek için |
| `stm_workspace_kopyala.py` | Masaüstüne temiz CubeIDE workspace'i çıkarır — derleme artığı TAŞIMAZ (bayat `.elf` flaşlama kazasının kökü) ve kaynağın protokol aşamasını DOĞRULAR: `NUM_COILS=7`, `unipolar_maskesi` (121 bayt), `Coil_KipUygula`, `&_printf_float`. Aynı gün yeniden koşumda eski kopyayı SİLMEZ, `<ad>_yedek_<HHMMSS>`e taşır (yedeği CubeIDE'de açmayın/flaşlamayın) |
| `stm_firmware_kimligi.py` | Karttaki firmware'in açılış banner'ını okur — `7-ch` mi `5-ch` mi (yanlış ikili flaşlandı mı?) |
| `stm_yak.py` | **STM32 güvenli reflash — CLI yüzü.** ⚠️ Mantık burada DEĞİL: [`../apps/backend/utils/stm_yakma.py`](../apps/backend/utils/README.md). Sevk edilen pakete `scripts/` altından yalnız altı `.ps1` girer (`build_tools/make_base_zip.py::ADD_SCRIPTS`), `scripts/*.py` **hiç gitmez** — mantık burada kalsaydı sahada hiç bulunmazdı |

## Build & yayın
| Script | Görev |
|---|---|
| `build_backend_exe.ps1` | **(Pipeline 1)** PyInstaller frozen backend → `../PEMF_BUILD/dist/PEMF_Backend`; env izole, headless-guard, taze web export |
| `check_headless_imports.py` | **Guard** — statik AST import-grafiği: headless backend'e Qt/GUI sızmadığını doğrular (kırmızıysa build durur) |
| `pyz_koruma_kapisi.py` | **(5. koruma kapısı, `build_backend_exe.ps1`)** — sevk EXE'nin PYZ arşivinde düz `ai_hub` bytecode'u KALMADIĞINI denetler. Önceki 4 kapı yalnız "diskte düz .py kaldı mı?" soruyordu; ölçülünce PYZ içinde 87 ai_hub girişi okunabilir bytecode olarak duruyordu (Cython koruma katkısı=0) → gerçek koruma bu kapıyla kanıtlanır (denetim 2026-08-28 #07) |
| `sevk_agaci_ai_hub_kapisi.py` | **(6. koruma kapısı, `build_backend_exe.ps1`)** — kaynaktaki HER `ai_hub` modülünün sevk ağacına girdiğini doğrular. `ai_hub/xai_tabular/ig_torch.py` adında "torch" geçtiği için torch-eleme filtresine takılıp üründe yalnız PYZ bytecode'u olarak yaşıyordu → yol-çıpasız filtrenin sessiz düşürmesini yakalar (denetim 2026-08-28 #07) |
| `make_manifest.py` | `../pemf-app-packages/manifest.json` üretir (sha256/size hesaplı) — elle düzenlemeyi bitirir |
| `publish_release.ps1` | GitHub release oluştur + asset yükle + `latest.json` güncelle (`-Branch exe\|mobil`) |
| `yayin_oncesi_suit.ps1` | **Y30 — yayın öncesi ZORUNLU tam süit** (`PEMF_CAPRAZ_KAYNAK_ZORUNLU=1` + `PEMF_GOLDEN_REQUIRED=1`, `-rfEs` — kırmızılar ve atlama nedenleri kısa özette); `publish_release.ps1` kimlik/ağdan ÖNCE çağırır, süit geçmezse yayın DURUR (atlama anahtarı yok). Kapı: `tests/test_yayin_oncesi_suit_Y30_D410.py` |
| `restore_assets.ps1` | Boş/yeni makinede depoyu çalışır kılar — yayınlardaki AI model ağırlıklarını (`home/vet/research.zip` + deps katmanından çekirdek `cat_organ`) indirip `../release_assets/ai_models`'a açar |
| `site_indirme_dogrula.py` | Yayın **SON adımı** — sitedeki (`apps/web/src/config.ts`) indirme bağlantıları GERÇEKTEN yayında mı (HTTP 200) doğrular; "yerelde üretildi ama sürümsüz adla yüklendi → 404" tuzağını yakalar |
| `check_changelog_surum.py` | Pre-commit kancası — `../versions.json` sürümleri `../CHANGELOG.md`'de geçmeden commit'i durdurur (CI testiyle birebir mantık) |

## Anahtar emaneti & kurtarma
| Script | Görev |
|---|---|
| `hasta_anahtari_emanet.py` | **Hasta verisi anahtarının makine-DIŞI emaneti** (escrow) + doğrulama. Saha DB'leri gerçekten şifreli (ölçüldü) ama açan anahtar tek bir yerde duruyordu — anakart/disk arızasında geçmiş açılamaz |
| `vault_emanet.py` | **HashiCorp Vault** üzerinde hasta-anahtarı emaneti (yedek) yönetimi. ⚠️ Vault uygulamanın ÇALIŞMA-ANI kaynağı DEĞİLDİR (sahip kararı 2026-09-13): backend hâlâ yerel `pemf_secrets.json` (DPAPI) okur; Vault yalnız makine-dışı kopyayı tutar |
| `model_butunluk.py` | **AI model bütünlüğü** — SHA256 manifesti üret / dağıtılan kopyayı doğrula. Ağırlıklar tek kaynakta durur (`release_assets/ai_models`) ama sahaya **kopyalanarak** gider (`%LOCALAPPDATA%\PEMF Vet Client\ai_models`) |

## CI · kapılar · yayın kapıları
| Script | Görev |
|---|---|
| `ci_sozlesmesi.json` | CI sözleşmesi — `gerekli_isler` (TEK liste; yayın betiği ve dal koruması aynısını okur) + yayın `on_denetim` maddeleri |
| `ci_hizli_kume.py` | CI kipi (`CI_KIP`): tam süit mi (gece / yayın dalı / geniş etkili değişiklik) yoksa değişen alanlara göre HIZLI küme mi; `ESLEME` tablosu addan kestirilemeyen bağımlılığı ekler (README değişince ya da izlenen dosya silinince / adı değişince README yol kapısı `tests/test_readme_tum_yollar_COZULUR_S242_6.py` — S-242.6; Rust crate lisans envanteri `rust_crate_lisanslari.json` tek başına değişince `tests/test_TA_T6_rust_crate_ve_LGPL_lisanslari.py` — R4-E.3, veri dosyası yetim kalmaz kapısı `tests/test_R4E3_hizli_kume_VERI_dosyasi_YETIM_kalmaz.py`) |
| `ci_parca.py` | Backend süitini K paralel CI parçasına dosya düzeyinde, junit sürelerine göre dengeli ve belirlenimci böler (`tests/ci_parca_sureleri.json`) |
| `ci_junit_birlestir.py` · `ci_junit_ozet.py` · `ci_kirmizi_tekrar.py` | parçalı süitte junit birleştirme + KAYBOLAN test denetimi · iş sayfası özeti · kırmızı koşunun düşen testlerini hızlı yeniden koşturma |
| `ci_atlanan_kapisi.py` · `ci_sqlcipher_atlama_kapisi.py` · `ci_gece_atla.py` | sessiz atlama kapıları (atlanan her test gerekçeli defterde olmalı) · değişmemiş uçta gece koşusunu atlama kararı |
| `ci_kisitli_belirtec.py` · `ci_temp_acl.py` | Windows CI koşucusunda yükseltilmemiş belirteç + ACL benzetimi ölçülebilen TEMP |
| `ci_modelleri.py` (+ `ci_modelleri_listesi.json`) | CI'a gizli anahtarla indirilen AI model paketini SHA-256 doğrulamasıyla yerleştirir |
| `ci_audit.py` (+ `audit_borcu.json`) | bağımlılık denetimi bloklayıcı — yalnız gerekçeli listedeki açıklar yoksayılır |
| `fark_kapsami.py` · `kapsam_tabani_kapisi.py` · `firmware_kapsam.py` | değişen satırların %100 kapsamı · kapsam tabanı (`tests/kapsam_tabani.json`) altına inmeme · kart yazılımı (gcov) kapsamı |
| `ci_durum.py` · `yayin_ci_kapisi.ps1` | YAYIN CI kapısı — uç commit'in gerekli işleri yeşil değilse yayın DURUR (`publish_release.ps1` + `katmanli_yayin_hazirla.ps1` çağırır) |
| `mutasyon_kapisi.py` · `yayin_mutasyon_kapisi.ps1` | YAYIN mutasyon kapısı — güvenlik modüllerinin mutasyon skoru tabanın altındaysa yayın DURUR |
| `kart_tutarlilik_kapisi.py` | yayın ön denetimi — `firmware-uyum` kuralı ↔ manifest `firmware.stm32` tutarlılığı (Y322) |
| `katmanli_yayin_hazirla.ps1` | launcher KATMANLI yayın hazırlığı: önce `yayin_oncesi_suit.ps1`, sonra `make_manifest.py` (yükleme betikte YOK) |
| `kilit_denetimi.py` | kurtarma kilidi (`build_tools/myenv-requirements.txt`) sevk paketiyle aynı mı |
| `surum_notlari.py` | kullanıcıya görünen sürüm notları — iki dil, tek kaynak `docs/surum_notlari.json` |
| `ka_fikstur.py` | kabin (KA) test fikstürü üreticisi — test dışı geliştirici aracı |
| `i18n/` | i18n üretim / çıkarma araçları (`cikar.py`, `uygula.py`, `katalog.py` …) |

## Kurulum & kapılar
| Script | Görev |
|---|---|
| `bootstrap.ps1` | **SIFIR bir Windows makinesinde** tüm build+publish araç zincirini kurar (Node.js, Git, GitHub CLI, JDK 17, Inno Setup 6, Rust + cargo-tauri, MSVC C++ Build Tools) — portabilite |
| `install_hotspot_task.ps1` | `PEMF-Hotspot` **keep-alive görevini** kullanıcı kapsamında kurar/kaldırır. ⚠️ 2026-09-10'da `setup_services.ps1` içinden ayrıldı: launcher ile kurulan makineler görevi HİÇ almıyordu, hotspot ağ değişiminde/yeniden başlatmada düşüyordu |
| `responsive_kapisi.py` | **Responsive kapısı** — görünüm-alanı taşması + dokunma hedefi (WCAG 2.5.8) + kritik eleman görünürlüğü. CI'da `.github/workflows/site.yml` (site) ve `frontend.yml` (uygulama, `--hedef pf`: giriş + kayıt, TR + EN — dil `localStorage pemf.dil` ile sabit, kritik metinler `giris.json`'dan; SHP-13 KAPI, INC-A-26) koşturur. Ubuntu koşucusu taklidi `--tarayici-dili en-US` (`--lang` yalnız Windows'ta dili belirler). ⚠️ Ölçüm CDP `Emulation.setDeviceMetricsOverride` ile; `--window-size` tek başına düzen görünüm alanını DEĞİŞTİRMEZ |
| `ekran_taramasi.py` | **Ekran taraması kapısı** (SHP-13, istem 136 G5-K) — çalışan arayüzde (kum243, seans sürerken) 17 görünüm × 7 boyut: yatay taşma · ekran dışı · kesik (yatay ya da satır sınırlı metnin dikey kırpılması) · üst üste yazı · < 40 px dokunma hedefi · sayfa sonu ACİL DURDUR altında. INC-A-79: `--bosta` ayrı koşudur, seans BAŞLATILMADAN önce — veteriner Ana Ekran'ı "Ayrıntı" açıkken 360 ve 412'de; iki kart kutusu kesişirse çıkış 1, iş kartları çizilmemişse (seans sürüyor) 2, tabanı yok. Gezinme menü ADIYLA DEĞİL `menu-<rota>` testID ile (B4 G5b-1a: `rota/sekme` görünümü — ör. `gecmis/yapayZeka` — önce menü, sonra ekran içi `<rota>-sekme-<sekme>`; INC-A-43: Ayarlar'ın koşulsuz bölümleri `settings/<bölüm>` → `ayar-bolum-<bölüm>`; INC-A-56: Kontrol'ün Manuel / Kayıtlı ayarım / AI Pro sekmeleri `control/<sekme>` → `kontrol-sekme-<sekme>`); bulgular kararlı anahtarla (piksel sayısı ve değişken içerik — cihaz kimliği, eşleştirme kodu `<kod>`, tarih, saat, yol, e-posta — arınmış) `tests/ekran_taramasi_taban.json` ile karşılaştırılır (çıkış 0 / 1 YENİ / 2 altyapı ya da ölçülemeyen kol — tarayıcı betiği hata verirse temiz SAYILMAZ, taban yazılmaz; taban ilk dolumu 22-12, yenileme 23-12 G5b-1a, 24-12 G5b-2 (14 görünüm, iki koşu kesişimi, gerekçeli istisnalar açıklamada), 24-12 G8.1 (16 görünüm), 25-12 G8.2 (17 görünüm); seans başından ≥ 25 sn sonra). ⚠️ Ölçü paralel ya da DY2 sürerken alınmaz — R243 Y602: ağır kilit altında İKİ koşu, ikisinde çıkan tabana / maddeye, yalnız birinde çıkan "kararsız"; kum243 kökü her KOŞUDA sıfırdan (yeni uçta eski kopyayı sunar; aynı kumda ikinci koşu önceki seansın bildirimlerini bulgu sanır) |
| `lisans_envanteri_uret.py` | `THIRD_PARTY_LICENSES.md` üreteci — atıf (NOTICE) envanterini yeniden üretir; `--kontrol` yalnız FARKI bildirir (çıkış 1) |
| `urun_senaryolari.py` | **SEVK EDİLEN EXE üzerinde ürün senaryosu ölçümü** — test süiti DEĞİL, onun yerine de geçmez. Süit "fonksiyon doğru mu", bu betik "sevk edilen ikili, gerçek diskte, gerçek açılış sırasıyla doğru mu" diye sorar (2026-09-13: birim testler YEŞİLKEN ürün hasta geçmişini kaybediyordu) |

## Servis kurulumu (klinik/sunucu)
| Script | Görev |
|---|---|
| `setup_services.ps1` | Dağıtılmış yerleşimde üretim kurulumu — `{app}`'ten backend+mosquitto servisleri; `-Mode device\|server\|staging`, `-Uninstall`; Inno `.iss` çağırır |
| `install_backend_service.ps1` | **İkinci desteklenen kurulum yolu** (A-11; sahadaki yol launcher'dır): `PemfBackend`'i NSSM Windows servisi olarak kurar (frozen EXE'yi tercih eder); servis ortamı `deploy\<Mode>.env` profilinden — `setup_services.ps1` ile aynı ayrıştırma (at-rest şifreleme, veri kökü, STM portu, izinli adlar); profil yoksa servise dokunmadan durur; SCM `depend=` YOK; tünel yalnız `-EnableTunnel` ile |
| `install_mosquitto.ps1` | ⛔ **KULLANIMDAN KALKTI** (Y205 · S-D5.15) — eski ağ geçidi broker kurulumu; desteklenen hiçbir yol çağırmaz (D5 H-2 kapısı). Dosya silinmedi; sahada bıraktığı izlerin temizliği sahibin işi |
| `install_mosquitto_service.ps1` | Mosquitto bağımsız oto-başlar servis (offline) |

## Gateway / hotspot (LattePanda klinik mini-PC)
| Script | Görev |
|---|---|
| `setup_gateway.ps1` | ⛔ **KULLANIMDAN KALKTI** (Y205 · S-D5.15) — eski açılış betiği (hotspot + Mosquitto + GUI); desteklenen yol başlatıcıdır. Dosya silinmedi; sahada açılışa bağlanmışsa kaldırılması sahibin işi |
| `start_hotspot.ps1` | `PEMF-Gateway` Wi-Fi hotspot'unu başlat (mobil istemciler katılır; ESP kartları 2026-09-11'de söküldü); logon Scheduled Task (bekçi `-BekciKipi`: backend yoksa ya da `PEMF_HOTSPOT` kapalıysa — süreç / kullanıcı / makine ortamı — hotspot açmaz, INC-E-8). Parola CİHAZ BAŞINA (HU-242.1 · Y538): hotspot kapalıyken ilk açılışta rastgele üretilir — SHP-4: OKUNUR (5 sık Türkçe kelime + 2 rakam, kriptografik; 2.4.2'nin 16 karakterlik parolası hotspot kapalıyken BİR KEZ okunura çevrilir, aynı koşuda uygulanır; dosyaya ancak AP'ye uygulandıktan SONRA yazılır — uygulanamazsa eski parola sürer, INC-E-7; aynı hotspot.json için tek koşu, adlandırılmış kilit) (açık hotspot'ta üretilmez — kapandıktan sonraki koşu üretir ve uygular; R4-A.1), cihazın hotspot.json dosyasına (ProgramData, yazılamazsa LOCALAPPDATA) yazılır; telefon onu cihaz ekranındaki Sistem Durumu'ndan okur. Açık erişim noktası PEMF'in adı değilse (kullanıcının kendi hotspot'u) adını yalnız okuyup hotspot.json'un yanındaki durum dosyasına (hotspot_durum.json, çalışma anında oluşur) yazar — ekran PEMF parolası yerine nedeni söyler (R4b-F.1) |

## Kaldırma / teardown (KVKK-farkında)
| Script | Görev |
|---|---|
| `pemf_footprint.ps1` | **Tek-kaynak** — PEMF'in oluşturduğu her artefakt (servis/task/firewall/registry/data); tüm kaldırıcılar bunu tüketir |
| `pemf_teardown.ps1` | Birleşik teardown motoru (`pemf_footprint.ps1` tüketir; backend/tüm-kapsamlar) |
| `pemf_uninstall_all.ps1` | Bağımsız tam kaldırıcı — üç installer'ın izini tek komutta siler (destek/sıfırlama + KVKK kanıtı) |

## Geliştirici araçları
| Script | Görev |
|---|---|
| `analyze_project.py` | AST-tabanlı proje/import analizi |
| `soak_publish_5hz_8coil.py` | ⛔ Test: sentetik 8-bobin MQTT sensör yükü — ESP kapalıyken (varsayılan) hiçbir canlı yolu ölçmez (`docs/VERIFICATION.md` §7); yerine `scripts/soak_http_ws.py` |
| `soak_http_ws.py` | Soak — **HTTP + WebSocket** yolu (VERIFICATION §7'nin bugünkü mimariye uyarlaması) |
| `saha_test_html_uret.py` | `docs/SAHA-TEST-LISTESI.md` → `docs/saha-test-listesi.html` içindeki `const VERI` bloğunu üretir (liste İKİ dosyada elle tutuluyordu, ayrışıyordu) |
| `b_kaydi_topla.py` | `[BKAYIT]` **seri-port toplayıcı** — S3'ün B kaydını masaüstüne 2 kolonlu CSV yazar (alan + zaman); PWM başlayınca başlar, bitince durur (sahip isteği 2026-09-09) |
| `xai_batch_rapor.py` | **Mod-2 toplu XAI raporu** — klasör/dosya tara → modülün tek-kaynak explain fonksiyonu → PNG/JPG + `summary.csv` + `index.html` (`--pdf` ŞİMDİLİK KAPALI — İG-9.50). ⚠️ Canlı döngüye ağır XAI asla girmez; bu araç seans-SONRASI/araştırma yüzeyidir |
| `ai_service_scratch_smoke_istek.py` | `ai_service` **scratch smoke** (HOST'tan) — gerçek CONTROL-24H TIF → `/infer/scratch`; kapanma metriklerini sahip referanslarıyla toleranslı karşılaştırır |
| `supabase_sql.py` | Supabase'e SQL çalıştır + canlı sorgu/kilit izleme (Management API + PAT); şema özeti/göç kaydı — panele elle-yapıştırma yerine (⚠️PAT git-dışı) |

## Kabin / AI kalibrasyon
| Script | Görev |
|---|---|
| `kabin_marker_a4.py` | **A4 basılabilir ArUco marker sayfası** — kabin kalibrasyonu (bugün **kedi** AI Pro hattı; petri / fantom sabit düzlem kalibrasyonunu kullanır, marker gerekmez) (DICT_5X5_50 · ID 0 · kenar 15,0 cm), 300 DPI. ⚠️ Eski PNG DPI taşımadığı için yazıcının "sayfaya sığdır"ı ölçeği bozuyor, mm/px ve 3B konum yanlış çıkıyordu; %100 basılmalı (alttaki cetvel çubuğu basımı doğrular). [`../ai_hub/KABIN_KURULUM_KILAVUZU.md`](../ai_hub/KABIN_KURULUM_KILAVUZU.md) bunu çağırır (`--masaustu`) |
| `petri_kare_topla.py` | **Kabin kamerası kare toplayıcı** — petri kuyu dedektörünün (YOLO) yeniden eğitimi / ızgara eşikleri için tezgâhta kare toplar (veri kökü DIŞINA yazar; eğitim bu betikte değil) |

## ⚠️ Dikkat
- Cihaz-güvenliği: teardown/uninstall bobinleri **her kill'den önce** E-stop'lar (regresyon yapma).
- `pemf_footprint.ps1` tek-kaynaktır — yeni artefakt eklersen önce burayı güncelle.

---
İlgili: [BUILD.md](../BUILD.md) · [infra/deploy/](../infra/deploy/README.md) · [build_tools/](../build_tools/README.md) · [launcher/](../launcher/README.md)

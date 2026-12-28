# tools/ — Geliştirici · CI · Yayın · Derleme Araçları

Tek araç ağacı (C5, 2026-12-26: eski kök `scripts/`, `build_tools/`, `i18n/` ve `tools/` birleşti). Ürüne yalnız aşağıdaki iki araç girer; kullanıcı makinesinde koşan kurulum / hotspot / kaldırma betikleri [`backend/server/scripts/`](../backend/server/scripts/README.md) altındadır.

| Klasör | İçerik |
|---|---|
| [`build/`](build/README.md) | derleme reçeteleri (PyInstaller spec, Inno `.iss`, katman ve model zip'leri, APK) |
| `ci/` | GitHub iş akışlarının koştuğu kapılar ve sözleşmeler |
| `release/` | yayın hazırlığı, manifest, tam süit, çevrimdışı paket |
| `dev/` | geliştirici / tezgâh araçları, simülatör, e2e |
| [`i18n/`](i18n/KURALLAR.md) | çok dillilik kayıtları ve üreticileri |
| [`python/`](../BUILD.md) | gömülü Python kilitleri ve sürüm kaydı (kurulum `kur.ps1`) |
| [`testkit/`](testkit/README.md) | testlerin ortak aygıtı `pemf_testkit` — pytest eklentisi (yalıtım), aparatlar, paylaşılan parçalar; ürüne girmez |

## Ürüne giren iki araç
| Dosya | Görev |
|---|---|
| `kurtarma.py` | **Felaket kurtarma** — donanım arızasından sonra yedekleri yeni makinede açar. `--kodu-goster` / `--zarf … --kod … --yaz`. **Sahada** (Python yok) launcher'ın kurduğu EXE'nin alt komutu: `PEMF_Backend.exe --kurtarma …` (D2.75; komut `pemf_backend.maintenance.backup_recovery.kurtarma_komutu`). Bkz. [RUNBOOK](../docs/RUNBOOK.md) |
| `destek_paketi.py` | **Destek paketi üretici** (CLI) — backend çökmüşken de çalışır; PII-maskeli `.zip` üretir (`backend/server/src/pemf_backend/maintenance/support_bundle.py`). Arayüzdeki `POST /api/support/bundle` düğmesinin backend-ayakta-değilken alternatifi. `--cikti` / `--veri-dizini` / `--log-tavani`. **Sahada** (Python yok) launcher'ın kurduğu EXE'nin alt komutu: `PEMF_Backend.exe --destek-paketi …` (D6.47 · Y32). Bkz. [RUNBOOK](../docs/RUNBOOK.md) |

## `release/` — yayın
| Script | Görev |
|---|---|
| `make_manifest.py` | `../assets/release/manifest.json` üretir (sha256/size hesaplı) — elle düzenlemeyi bitirir |
| `publish_release.ps1` | GitHub release oluştur + asset yükle + `latest.json` güncelle (`-Branch exe\|mobil`) |
| `yayin_oncesi_suit.ps1` | **Y30 — yayın öncesi ZORUNLU tam süit** (`PEMF_CAPRAZ_KAYNAK_ZORUNLU=1` + `PEMF_GOLDEN_REQUIRED=1`, `-rfEs` — kırmızılar ve atlama nedenleri kısa özette); `publish_release.ps1` kimlik/ağdan ÖNCE çağırır, süit geçmezse yayın DURUR (atlama anahtarı yok). Kapı: `tools/build/tests/test_yayin_oncesi_suit_Y30_D410.py` |
| `katmanli_yayin_hazirla.ps1` | launcher KATMANLI yayın hazırlığı: önce `yayin_oncesi_suit.ps1`, sonra `make_manifest.py` (yükleme betikte YOK) |
| `restore_assets.ps1` | Boş/yeni makinede depoyu çalışır kılar — yayınlardaki AI model ağırlıklarını (`home/vet/research.zip` + deps katmanından çekirdek `cat_organ`) indirip `../assets/models/ai_models`'a açar |
| `site_indirme_dogrula.py` | Yayın **SON adımı** — sitedeki (`frontend/web/src/config.ts`) indirme bağlantıları GERÇEKTEN yayında mı (HTTP 200) doğrular; "yerelde üretildi ama sürümsüz adla yüklendi → 404" tuzağını yakalar |
| `model_butunluk.py` | **AI model bütünlüğü** — SHA256 manifesti üret / dağıtılan kopyayı doğrula. Ağırlıklar tek kaynakta durur (`assets/models/ai_models`) ama sahaya **kopyalanarak** gider (`%LOCALAPPDATA%\PEMF Vet Client\ai_models`) |
| `kart_tutarlilik_kapisi.py` | yayın ön denetimi — `firmware-uyum` kuralı ↔ manifest `firmware.stm32` tutarlılığı (Y322) |
| `surum_notlari.py` | kullanıcıya görünen sürüm notları — iki dil, tek kaynak `docs/surum_notlari.json` |
| `lisans_envanteri_uret.py` | `THIRD_PARTY_LICENSES.md` üreteci — atıf (NOTICE) envanterini yeniden üretir; `--kontrol` yalnız FARKI bildirir (çıkış 1) |

## `ci/` — CI · kapılar
| Script | Görev |
|---|---|
| `paket_yol_tabani.py` (+ `paket_yol_tabani.json`) | paket içi yol listesi tabanı (C0 · Y364) — taşıma aşamasında tek dosya eksik / fazla → KIRMIZI |
| `cevrimdisi_paket_kapisi.py` | çevrimdışı kurulum paketi (Y366-4) yayın kapısı — kilitlerin (Python · npm · cargo) özeti özel depodaki paketle aynı değilse yayın DURUR |
| `check_changelog_surum.py` | Pre-commit kancası — `../versions.json` sürümleri `../CHANGELOG.md`'de geçmeden commit'i durdurur (CI testiyle birebir mantık) |
| `ci_sozlesmesi.json` | CI sözleşmesi — `gerekli_isler` (TEK liste; yayın betiği ve dal koruması aynısını okur) + yayın `on_denetim` maddeleri |
| `ci_hizli_kume.py` | CI kipi (`CI_KIP`): tam süit mi (gece / yayın dalı / geniş etkili değişiklik) yoksa değişen alanlara göre HIZLI küme mi; `ESLEME` tablosu addan kestirilemeyen bağımlılığı ekler (README değişince ya da izlenen dosya silinince / adı değişince README yol kapısı `tools/ci/tests/test_readme_tum_yollar_COZULUR_S242_6.py` — S-242.6; Rust crate lisans envanteri `rust_crate_lisanslari.json` tek başına değişince `tools/build/tests/test_TA_T6_rust_crate_ve_LGPL_lisanslari.py` — R4-E.3, veri dosyası yetim kalmaz kapısı `tools/ci/tests/test_R4E3_hizli_kume_VERI_dosyasi_YETIM_kalmaz.py`) |
| `ci_parca.py` | Backend süitini K paralel CI parçasına dosya düzeyinde, junit sürelerine göre dengeli ve belirlenimci böler (`tools/ci/ci_parca_sureleri.json`) |
| `ci_junit_birlestir.py` · `ci_junit_ozet.py` · `ci_kirmizi_tekrar.py` | parçalı süitte junit birleştirme + KAYBOLAN test denetimi · iş sayfası özeti · kırmızı koşunun düşen testlerini hızlı yeniden koşturma |
| `ci_atlanan_kapisi.py` · `ci_sqlcipher_atlama_kapisi.py` · `ci_gece_atla.py` | sessiz atlama kapıları (atlanan her test gerekçeli defterde olmalı) · değişmemiş uçta gece koşusunu atlama kararı |
| `ci_kisitli_belirtec.py` · `ci_temp_acl.py` | Windows CI koşucusunda yükseltilmemiş belirteç + ACL benzetimi ölçülebilen TEMP |
| `ci_modelleri.py` (+ `ci_modelleri_listesi.json`) | CI'a gizli anahtarla indirilen AI model paketini SHA-256 doğrulamasıyla yerleştirir |
| `ci_audit.py` (+ `audit_borcu.json`) | bağımlılık denetimi bloklayıcı — yalnız gerekçeli listedeki açıklar yoksayılır |
| `fark_kapsami.py` · `kapsam_tabani_kapisi.py` · `firmware_kapsam.py` | değişen satırların %100 kapsamı · kapsam tabanı (`tools/ci/kapsam_tabani.json`) altına inmeme · kart yazılımı (gcov) kapsamı |
| `ci_durum.py` · `yayin_ci_kapisi.ps1` | YAYIN CI kapısı — uç commit'in gerekli işleri yeşil değilse yayın DURUR (`publish_release.ps1` + `katmanli_yayin_hazirla.ps1` çağırır) |
| `mutasyon_kapisi.py` · `yayin_mutasyon_kapisi.ps1` | YAYIN mutasyon kapısı — güvenlik modüllerinin mutasyon skoru tabanın altındaysa yayın DURUR |
| `kilit_denetimi.py` | kurtarma kilidi (`tools/build/myenv-requirements.txt`) sevk paketiyle aynı mı |
| `responsive_kapisi.py` | **Responsive kapısı** — görünüm-alanı taşması + dokunma hedefi (WCAG 2.5.8) + kritik eleman görünürlüğü. CI'da `.github/workflows/site.yml` (site) ve `frontend.yml` (uygulama, `--hedef pf`: giriş + kayıt, TR + EN — dil `localStorage pemf.dil` ile sabit, kritik metinler `giris.json`'dan; SHP-13 KAPI, INC-A-26) koşturur. Ubuntu koşucusu taklidi `--tarayici-dili en-US` (`--lang` yalnız Windows'ta dili belirler). ⚠️ Ölçüm CDP `Emulation.setDeviceMetricsOverride` ile; `--window-size` tek başına düzen görünüm alanını DEĞİŞTİRMEZ |
| `ekran_taramasi.py` | **Ekran taraması kapısı** (SHP-13, istem 136 G5-K) — çalışan arayüzde (kum243, seans sürerken) 22 görünüm × 7 boyut (DS-20: açık menüler, hasta sayfası ve "Seç" kipi dahil — `görünüm+adım`; kayıt yoksa açılamaz, çıkış 2): yatay taşma · ekran dışı · kesik (yatay ya da satır sınırlı metnin dikey kırpılması) · üst üste yazı · < 40 px dokunma hedefi · sayfa sonu ACİL DURDUR altında. INC-A-79: `--bosta` ayrı koşudur, seans BAŞLATILMADAN önce — veteriner Ana Ekran'ı "Ayrıntı" açıkken 360 ve 412'de; iki kart kutusu kesişirse çıkış 1, iş kartları çizilmemişse (seans sürüyor) 2, tabanı yok. Gezinme menü ADIYLA DEĞİL `menu-<rota>` testID ile (B4 G5b-1a: `rota/sekme` görünümü — ör. `gecmis/yapayZeka` — önce menü, sonra ekran içi `<rota>-sekme-<sekme>`; INC-A-43: Ayarlar'ın koşulsuz bölümleri `settings/<bölüm>` → `ayar-bolum-<bölüm>`; INC-A-56: Kontrol'ün Manuel / Kayıtlı ayarım / AI Pro sekmeleri `control/<sekme>` → `kontrol-sekme-<sekme>`); bulgular kararlı anahtarla (piksel sayısı ve değişken içerik — cihaz kimliği, eşleştirme kodu `<kod>`, tarih, saat, yol, e-posta — arınmış) `tools/ci/ekran_taramasi_taban.json` ile karşılaştırılır (çıkış 0 / 1 YENİ / 2 altyapı ya da ölçülemeyen kol — tarayıcı betiği hata verirse temiz SAYILMAZ, taban yazılmaz; taban ilk dolumu 22-12, yenileme 23-12 G5b-1a, 24-12 G5b-2 (14 görünüm, iki koşu kesişimi, gerekçeli istisnalar açıklamada), 24-12 G8.1 (16 görünüm), 25-12 G8.2 (17 görünüm); seans başından ≥ 25 sn sonra). ⚠️ Ölçü paralel ya da DY2 sürerken alınmaz — R243 Y602: ağır kilit altında İKİ koşu, ikisinde çıkan tabana / maddeye, yalnız birinde çıkan "kararsız"; kum243 kökü her KOŞUDA sıfırdan (yeni uçta eski kopyayı sunar; aynı kumda ikinci koşu önceki seansın bildirimlerini bulgu sanır) |

## `dev/` — firmware (STM32 + ESP-S3)
| Script | Görev |
|---|---|
| `stm_workspace_kopyala.py` | Masaüstüne temiz CubeIDE workspace'i çıkarır — derleme artığı TAŞIMAZ (bayat `.elf` flaşlama kazasının kökü) ve kaynağın protokol aşamasını DOĞRULAR: `NUM_COILS=7`, `unipolar_maskesi` (121 bayt), `Coil_KipUygula`, `&_printf_float`. Aynı gün yeniden koşumda eski kopyayı SİLMEZ, `<ad>_yedek_<HHMMSS>`e taşır (yedeği CubeIDE'de açmayın/flaşlamayın) |
| `stm_firmware_kimligi.py` | Karttaki firmware'in açılış banner'ını okur — `7-ch` mi `5-ch` mi (yanlış ikili flaşlandı mı?) |
| `stm_yak.py` | **STM32 güvenli reflash — CLI yüzü.** ⚠️ Mantık burada DEĞİL: [`../backend/server/src/pemf_backend/update/stm_yakma.py`](../backend/server/src/pemf_backend/common/README.md). Sevk edilen pakete yalnız `backend/server/scripts/`'in altı `.ps1`'i girer (`tools/build/make_base_zip.py::ADD_SCRIPTS`; pakette adı `scripts/`), `tools/dev/` **hiç gitmez** — mantık burada kalsaydı sahada hiç bulunmazdı |

## `dev/` — benzetim · e2e · veri üretimi
| Script | Görev |
|---|---|
| `stm32_simulator.py` | Python STM32 emülatörü — TCP **socket 127.0.0.1:5100**, birebir **121 bayt** ikili + CRC32 (7 bobin; sayı kaynakta `PKT_SIZE`, kapı: tools/ci/tests/test_readme_baglanti_ve_sayi_BAYATLAMAZ.py); watchdog/süre/NACK davranışını yansıtır. Donanımsız STM testi (`PEMF_STM_PORT=socket://127.0.0.1:5100`) |
| `com_sniffer.py` | Ham seri döküm — `PORT` sabiti (COM10) @115200, ST-Link VCP → kartın USART3'ü (firmware debug); sessizlikte olası nedenleri (ilk paketten sonra banner kesilir) yazar |
| `generate_test_data.py` | Sentetik AI eğitim/test verisi (ECG/HRV/predictor/monitor `.npy`/`.csv`) |
| `e2e_smoke.py` | Uçtan uca duman testi — gerçek backend'i izole alt-portta (8123, `PEMF_E2E_PORT`) ayrı süreçte başlatır, `PEMF_SIMULATE=1` + geçici veri dizini. Denetim-regresyonlarını kilitler. Çalışan 8000'e DOKUNMAZ |
| `e2e_full.py` | TAM uçtan uca test — `e2e_smoke` denetim-regresyonlarını kilitlerken bu betik **KULLANICI AKIŞLARINI** sınar: hasta CRUD + sayfalama, seans yaşam-döngüsü (STM 1-7 / ESP slot 8 / 8-bobin) ⚠️ 2026-09-11'de topoloji güncellendi; `PEMF_ESP_ENABLED=1` ile koşar ki ESP'ye dönüş yolu da kapsansın, bobin kontrolü, canlı telemetri (WS), geçmiş + KPI, üç profil (ev sahibi/veteriner/araştırma) kapsamları. İzole alt-port (8124, `PEMF_E2E_PORT`) + geçici `PEMF_DATA_DIR`; 8000'e DOKUNMAZ |
| `e2e_ortam.py` | `e2e_smoke` / `e2e_full`'un backend alt süreç ortamı (env) — TEK YERDE (D0Ö.08; gerçek kart / ProgramData cihaz sırrı / üretim `devices` tablosuna dokunmayı engeller). Kapı: tools/dev/tests/test_e2e_alt_surec_ortami.py |
| `ikiz_veri_uret.py` | Dijital ikiz v2 SABİT VERİ üreteci (DI2 · istem 98 · Y436; geliştirici aracı) — `backend/ai/src/pemf_ai/odak/veri/` altına `bobin_geometrisi.json` + `ikiz_arsivi.json` yazar; belirlenimci (`--tarih`) |
| `odak_frekans_tablosu.py` | ODAK frekans başına alan tablosu (`alan_tablosu_f<f>.npz`) üreticisi (FT1 · Y418; CST çözümü + 100 Hz tabandan fark). Çıktı AI model katmanına gider (git'e girmez, Y282) |
| `organize_resources.py` | Eski Qt arayüzü dönemi aracı: betiğin KENDİ dizinindeki (`tools/dev/`) dağınık asset dosyalarını `tools/dev/pemf_gui/resources/{icons,images,styles,templates}`'e kopyalar (hedef `base_dir = Path(__file__).parent`'a göre — kök `pemf_gui/` DEĞİL) |

> **e2e notları (2026-11-14 güncellemesi):** iki betik de ACİL DURDUR senaryosundan sonra mandalı ürünün **Sıfırla** ucuyla (`{"onay": true}`) kaldırır — eskiden kaldırmıyordu ve sonraki başlatmalar 409 ile zincirleme düşüyordu. Smoke, AI Pro onay kapısına varmak için var olmayan bir kabin kamerası indeksini seçili sayar (`PEMF_KABIN_KAMERASI=63`, kamera AÇILMAZ). Full: akım ölçümü varsayılan kapalıyken sim akım uydurmaz (0.0 beklenir; `PEMF_AKIM_OLCUMU=1` ile akar) · sanal kart STOP'u teyit edemediğinde `/api/session/stop` 409 + `hardware_stop_unconfirmed` döner (kabul edilir, bobinlerin durduğu ayrıca doğrulanır) · kayıtlı operatör varken toplu silme `X-PEMF-Operator` jetonu ister · AI test girdileri önce `PEMF_AI_TEST_GIRDILERI`, sonra `backend/ai/src/pemf_ai/PEMF_AI_Test_Girdileri/`, en son masaüstünde aranır.

> ESP simülatörü burada değil — ESP sim [`../backend/server/src/pemf_backend/api/api_server.py`](../backend/server/src/pemf_backend/api/README.md) içindeki `PEMF_SIMULATE` yoludur.

## `dev/` — anahtar emaneti
| Script | Görev |
|---|---|
| `hasta_anahtari_emanet.py` | **Hasta verisi anahtarının makine-DIŞI emaneti** (escrow) + doğrulama. Saha DB'leri gerçekten şifreli (ölçüldü) ama açan anahtar tek bir yerde duruyordu — anakart/disk arızasında geçmiş açılamaz |
| `vault_emanet.py` | **HashiCorp Vault** üzerinde hasta-anahtarı emaneti (yedek) yönetimi. ⚠️ Vault uygulamanın ÇALIŞMA-ANI kaynağı DEĞİLDİR (sahip kararı 2026-09-13): backend hâlâ yerel `pemf_secrets.json` (DPAPI) okur; Vault yalnız makine-dışı kopyayı tutar |

## `dev/` — kurulum · ölçüm · geliştirici
| Script | Görev |
|---|---|
| `ka_fikstur.py` | kabin (KA) test fikstürü üreticisi — test dışı geliştirici aracı |
| `bootstrap.ps1` | **SIFIR bir Windows makinesinde** tüm build+publish araç zincirini kurar (Node.js, Git, GitHub CLI, JDK 17, Inno Setup 6, Rust + cargo-tauri, MSVC C++ Build Tools) — portabilite |
| `urun_senaryolari.py` | **SEVK EDİLEN EXE üzerinde ürün senaryosu ölçümü** — test süiti DEĞİL, onun yerine de geçmez. Süit "fonksiyon doğru mu", bu betik "sevk edilen ikili, gerçek diskte, gerçek açılış sırasıyla doğru mu" diye sorar (2026-09-13: birim testler YEŞİLKEN ürün hasta geçmişini kaybediyordu) |
| `analyze_project.py` | AST-tabanlı proje/import analizi |
| `soak_publish_5hz_8coil.py` | ⛔ Test: sentetik 8-bobin MQTT sensör yükü — ESP kapalıyken (varsayılan) hiçbir canlı yolu ölçmez (`docs/VERIFICATION.md` §7); yerine `tools/dev/soak_http_ws.py` |
| `soak_http_ws.py` | Soak — **HTTP + WebSocket** yolu (VERIFICATION §7'nin bugünkü mimariye uyarlaması) |
| `saha_test_html_uret.py` | `docs/SAHA-TEST-LISTESI.md` → `docs/saha-test-listesi.html` içindeki `const VERI` bloğunu üretir (liste İKİ dosyada elle tutuluyordu, ayrışıyordu) |
| `b_kaydi_topla.py` | `[BKAYIT]` **seri-port toplayıcı** — S3'ün B kaydını masaüstüne 2 kolonlu CSV yazar (alan + zaman); PWM başlayınca başlar, bitince durur (sahip isteği 2026-09-09) |
| `xai_batch_rapor.py` | **Mod-2 toplu XAI raporu** — klasör/dosya tara → modülün tek-kaynak explain fonksiyonu → PNG/JPG + `summary.csv` + `index.html` (`--pdf` ŞİMDİLİK KAPALI — İG-9.50). ⚠️ Canlı döngüye ağır XAI asla girmez; bu araç seans-SONRASI/araştırma yüzeyidir |
| `ai_service_scratch_smoke_istek.py` | `pemf_ai_service` **scratch smoke** (HOST'tan) — gerçek CONTROL-24H TIF → `/infer/scratch`; kapanma metriklerini sahip referanslarıyla toleranslı karşılaştırır |
| `supabase_sql.py` | Supabase'e SQL çalıştır + canlı sorgu/kilit izleme (Management API + PAT); şema özeti/göç kaydı — panele elle-yapıştırma yerine (⚠️PAT git-dışı) |
| `kabin_marker_a4.py` | **A4 basılabilir ArUco marker sayfası** — kabin kalibrasyonu (bugün **kedi** AI Pro hattı; petri / fantom sabit düzlem kalibrasyonunu kullanır, marker gerekmez) (DICT_5X5_50 · ID 0 · kenar 15,0 cm), 300 DPI. ⚠️ Eski PNG DPI taşımadığı için yazıcının "sayfaya sığdır"ı ölçeği bozuyor, mm/px ve 3B konum yanlış çıkıyordu; %100 basılmalı (alttaki cetvel çubuğu basımı doğrular). [`../backend/ai/src/pemf_ai/KABIN_KURULUM_KILAVUZU.md`](../backend/ai/src/pemf_ai/KABIN_KURULUM_KILAVUZU.md) bunu çağırır (`--masaustu`) |
| `petri_kare_topla.py` | **Kabin kamerası kare toplayıcı** — petri kuyu dedektörünün (YOLO) yeniden eğitimi / ızgara eşikleri için tezgâhta kare toplar (veri kökü DIŞINA yazar; eğitim bu betikte değil) |

## `i18n/` — çok dillilik
| Script | Görev |
|---|---|
| `i18n/` | i18n kayıtları (`kapsam.json`, `terimler.json`, `kritik-anahtarlar.json` …) ve üretim / çıkarma araçları (`cikar.py`, `uygula.py`, `katalog.py` …); kurallar [KURALLAR.md](i18n/KURALLAR.md) |

## ⚠️ Not
- Backend'in STM portu `PEMF_STM_PORT` ile seçilir: verilmezse sabit COM10, `auto` ST-Link oto-algılama, `socket://127.0.0.1:5100` simülatör (`backend/server/src/pemf_backend/device/stm32_transport.py` → `serial_for_url`). `stm32_simulator.py --set-port` yalnız bu bilgiyi yazar, ayar UYGULAMAZ. Reconnect/self-heal testi: memory [[pemf-reconnect-selfheal]].

---
İlgili: [BUILD.md](../BUILD.md) · [testler](testkit/README.md) · [firmware/](../firmware/README.md) · [infra/deploy/](../infra/deploy/README.md) · [launcher/](../launcher/README.md) · [backend/server/src/pemf_backend/device/stm32_transport](../backend/server/src/pemf_backend/common/README.md)

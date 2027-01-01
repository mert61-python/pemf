# tools/ — Geliştirici · CI · Yayın · Derleme Araçları

Tek araç ağacı (C5, 2026-12-26: eski kök `scripts/`, `build_tools/`, `i18n/` ve `tools/` birleşti). Ürüne yalnız aşağıdaki iki araç girer; kullanıcı makinesinde koşan kurulum / hotspot / kaldırma betikleri [`backend/server/scripts/`](../backend/server/scripts/README.md) altındadır.

| Klasör | İçerik |
|---|---|
| [`build/`](build/README.md) | derleme reçeteleri (PyInstaller spec, Inno `.iss`, katman ve model zip'leri, APK) |
| `ci/` | GitHub iş akışlarının koştuğu kapılar ve sözleşmeler |
| `release/` | yayın hazırlığı, manifest, yayın kapıları, çevrimdışı paket |
| `dev/` | geliştirici / tezgâh araçları, simülatör, e2e |
| `version/` | sürüm numaralarının tek kaynağı `versions.json`; `VERSION` ile `frontend_version.json`u ondan `build/sync_versions.ps1` yazar |
| [`i18n/`](i18n/RULES.md) | çok dillilik kayıtları ve üreticileri |
| [`python/`](../docs/BUILD.md) | gömülü Python'un sürüm kaydı, özetli kilitler `lock/` ve elle yazılan sürüm listeleri `pins/` (kurulum `dev/setup.ps1`) |
| [`testkit/`](testkit/README.md) | testlerin ortak aygıtı `pemf_testkit` — pytest eklentisi (yalıtım), aparatlar, paylaşılan parçalar; ürüne girmez |

## Ürüne giren iki araç
| Dosya | Görev |
|---|---|
| `recovery.py` | **Felaket kurtarma** — donanım arızasından sonra yedekleri yeni makinede açar. `--kodu-goster` / `--zarf … --kod … --yaz`. **Sahada** (Python yok) launcher'ın kurduğu EXE'nin alt komutu: `PEMF_Backend.exe --kurtarma …` (D2.75; komut `pemf_backend.maintenance.backup_recovery.kurtarma_komutu`). Bkz. [RUNBOOK](../docs/RUNBOOK.md) |
| `support_cli.py` | **Destek paketi üretici** (CLI) — backend çökmüşken de çalışır; PII-maskeli `.zip` üretir (`backend/server/src/pemf_backend/maintenance/support_bundle.py`). Arayüzdeki `POST /api/support/bundle` düğmesinin backend-ayakta-değilken alternatifi. `--cikti` / `--veri-dizini` / `--log-tavani`. **Sahada** (Python yok) launcher'ın kurduğu EXE'nin alt komutu: `PEMF_Backend.exe --destek-paketi …` (D6.47 · Y32). Bkz. [RUNBOOK](../docs/RUNBOOK.md) |

## `release/` — yayın
| Script | Görev |
|---|---|
| `make_manifest.py` | `../assets/release/manifest.json` üretir (sha256/size hesaplı) — elle düzenlemeyi bitirir. Yayın dizinine yalnız aday ucun GitHub TAM koşusu ve gerekli işleri yeşilse, çalışma ağacı temizken yazar (Y877); aday dal başka adla itildiyse `--dal` |
| `publish_release.ps1` | GitHub release oluştur + asset yükle + `latest.json` güncelle (`-Branch exe\|mobil`) |
| `prerelease_suite.ps1` | **Y30 / Y877 — yayın öncesi ZORUNLU yerel süit:** yalnız bu bilgisayarın koşabildiği testler (`PEMF_CAPRAZ_KAYNAK_ZORUNLU=1` + `PEMF_GOLDEN_REQUIRED=1`, `-rfEs`); gerisini GitHub'ın TAM koşusu ölçer. Atlama anahtarı yok. Kapı: `tools/build/tests/test_prerelease_suite_Y30_D410.py` |
| `local_suite.py` (+ `local_suite.json`) | yerel süitin hedefleri: paket, kurucu, güvenlik duvarı, kimlik kasası grupları + GitHub'da atlanan (`ci/ci_skipped_ledger.json`) ama burada koşabilen testler. Burada da koşamayan her kayıt `kosmayanlar`'da gerekçelidir (kapı `tools/build/tests/test_Y877_local_suite.py`) |
| `run_gates.ps1` | yayın kapılarını yan yana koşturur; hepsi biter, düşen her kapı ayrı satırda yazılır, biri bile düşerse yayın DURUR |
| `layered_release_prep.ps1` | launcher KATMANLI yayın hazırlığı: önce bütün kapılar yan yana, sonra `make_manifest.py` (yükleme betikte YOK) |
| `make_elmer_package.py` | Simülasyon sekmesinin indirdiği küçültülmüş Elmer paketini üretir (aynı girdi → bayt bayt aynı dosya) ve `elmer_package.py`nin sabitlerini basar; yükleme elle, yanına kaynak arşivi konur (GPL) |
| `restore_assets.ps1` | Boş/yeni makinede depoyu çalışır kılar — yayınlardaki AI model ağırlıklarını (`home/vet/research.zip` + deps katmanından çekirdek `cat_organ`) indirip `../assets/models/ai_models`'a açar |
| `site_download_check.py` | Yayın **SON adımı** — sitedeki (`frontend/web/src/config.ts`) indirme bağlantıları GERÇEKTEN yayında mı (HTTP 200) doğrular; "yerelde üretildi ama sürümsüz adla yüklendi → 404" tuzağını yakalar |
| `model_seal.py` | **AI model bütünlüğü** — SHA256 manifesti üret / dağıtılan kopyayı doğrula. Ağırlıklar tek kaynakta durur (`assets/models/ai_models`) ama sahaya **kopyalanarak** gider (`%LOCALAPPDATA%\PEMF Vet Client\ai_models`) |
| `board_consistency_gate.py` | yayın ön denetimi — `firmware-uyum` kuralı ↔ manifest `firmware.stm32` tutarlılığı (Y322) |
| `release_notes.py` | kullanıcıya görünen sürüm notları — iki dil, tek kaynak `docs/release_notes.json` |
| `license_inventory.py` | `docs/licenses/THIRD_PARTY_LICENSES.md` üreteci — atıf (NOTICE) envanterini yeniden üretir; `--kontrol` yalnız FARKI bildirir (çıkış 1) |

## `ci/` — CI · kapılar
| Script | Görev |
|---|---|
| `package_path_base.py` (+ `package_path_base.json`) | paket içi yol listesi tabanı (C0 · Y364) — taşıma aşamasında tek dosya eksik / fazla → KIRMIZI |
| `english_names_gate.py` (+ `english_names_gate.json`) | dosya / klasör adı kapısı (C12 · Y773) — Türkçe adlı yol → KIRMIZI; bilerek Türkçe kalan adlar JSON'da gerekçeli |
| `robust_tests_gate.py` (+ `robust_tests_base.json`) | sağlam test kapısı (Y847) — yeni testte sabit uyku, süre sınırı, tohumsuz rastgele, bugünün tarihi … → KIRMIZI, ne yapılacağını söyler; taban yalnız küçülür (`--yaz`) |
| `ci_flaky.py` | gece koşularında bir düşüp bir kalkan testler, adıyla ve tohumuyla (`nightly-conditions.yml` iş özetinde) |
| `dead_line_gate.py` | ölü satır kapısı — `raise` / `return` / `continue` / `break` altında kalan, hiç çalışmayan Python satırı → KIRMIZI (kapsam aracı bunları saymaz) |
| `offline_package_gate.py` | çevrimdışı kurulum paketi (Y366-4) yayın kapısı — kilitlerin (Python · npm · cargo) özeti özel depodaki paketle aynı değilse yayın DURUR |
| `changelog_version.py` | Pre-commit kancası — `version/versions.json` sürümleri `../docs/CHANGELOG.md`'de geçmeden commit'i durdurur (CI testiyle birebir mantık) |
| `secret_scan.py` (+ `gitleaks/`) | sır taraması — gitleaks'i deponun kuralları ve yoksayma listesiyle koşar: itmede yeni commit'ler, elle ve gece bütün geçmiş. Aynı ayarı commit kancası da okur (`pre-commit-config.yaml`; kurulum `dev/setup.ps1`) |
| `ci_contract.json` | CI sözleşmesi — `gerekli_isler` (TEK liste; yayın betiği ve dal koruması aynısını okur) + yayın `on_denetim` maddeleri + `yayin_kimligi` (yalnız bunlar değişince önceki ucun yeşili geçerli kalan dosyalar) |
| `ci_quick_set.py` | CI kipi (`CI_KIP`): tam süit mi (gece / yayın dalı / geniş etkili değişiklik) yoksa değişen alanlara göre HIZLI küme mi (dalın kendisine itmede itmeden önceki uca göre, `--onceki`); `ESLEME` tablosu addan kestirilemeyen bağımlılığı ekler (README değişince ya da izlenen dosya silinince / adı değişince README yol kapısı `tools/ci/tests/test_readme_all_paths_resolve_S242_6.py` — S-242.6; Rust crate lisans envanteri `rust_crate_licenses.json` tek başına değişince `tools/build/tests/test_TA_T6_rust_crate_and_LGPL_licenses.py` — R4-E.3, veri dosyası yetim kalmaz kapısı `tools/ci/tests/test_R4E3_quick_set_no_orphan_data_file.py`) |
| `ci_part.py` | Backend süitini K paralel CI parçasına dosya düzeyinde, junit sürelerine göre dengeli ve belirlenimci böler (`tools/ci/ci_part_times.json`) |
| `ci_junit_merge.py` · `ci_junit_sum.py` · `ci_red_repeat.py` | parçalı süitte junit birleştirme + KAYBOLAN test denetimi · iş sayfası özeti · kırmızı koşunun düşen testlerini hızlı yeniden koşturma |
| `ci_skipped_gate.py` · `ci_sqlcipher_skip_gate.py` · `ci_night_no.py` | sessiz atlama kapıları (atlanan her test gerekçeli defterde olmalı) · zaten yeşil TAM koşmuş uçta zamanlanmış gece koşusunu atlama kararı (`nightly.yml`, `nightly-conditions.yml`) |
| `ci_limited_token.py` · `ci_temp_acl.py` | Windows CI koşucusunda yükseltilmemiş belirteç + ACL benzetimi ölçülebilen TEMP |
| `ci_models.py` (+ `ci_models_list.json`) | CI'a gizli anahtarla indirilen AI model paketini SHA-256 doğrulamasıyla yerleştirir |
| `ci_audit.py` (+ `audit_debt.json`) | bağımlılık denetimi bloklayıcı — yalnız gerekçeli listedeki açıklar yoksayılır |
| `diff_cov.py` · `cov_baseline_gate.py` · `firmware_cov.py` | değişen satırların %100 kapsamı (dalın kendisine itmede taban = yayındaki commit, `ci_contract.json` `yayindaki_uc`) · kapsam tabanı (`tools/ci/cov_baseline.json`) altına inmeme · kart yazılımı (gcov) kapsamı |
| `ci_state.py` · `release_ci_gate.ps1` | YAYIN CI kapısı (Y877) — aday ucun (HEAD ya da farkı yalnız `yayin_kimligi` dosyaları olan atası) GitHub TAM koşusu ve gerekli işleri yeşil değilse, ağaç kirliyse ya da GitHub'a sorulamıyorsa yayın DURUR ve ne yapılacağını yazar (`publish_release.ps1`, `layered_release_prep.ps1`, `make_manifest.py` sorar) |
| `mutation_gate.py` · `release_mutation.ps1` | YAYIN mutasyon kapısı — güvenlik modüllerinin mutasyon skoru tabanın altındaysa yayın DURUR |
| `lock_check.py` | kurtarma kilidi (`tools/build/myenv-requirements.txt`) sevk paketiyle aynı mı |
| `responsive_gate.py` | **Responsive kapısı** — görünüm-alanı taşması + dokunma hedefi (WCAG 2.5.8) + kritik eleman görünürlüğü. CI'da `.github/workflows/site.yml` (site) ve `frontend.yml` (uygulama, `--hedef pf`: giriş + kayıt, TR + EN — dil `localStorage pemf.dil` ile sabit, kritik metinler `login.json`'dan; SHP-13 KAPI, INC-A-26) koşturur. Ubuntu koşucusu taklidi `--tarayici-dili en-US` (`--lang` yalnız Windows'ta dili belirler). ⚠️ Ölçüm CDP `Emulation.setDeviceMetricsOverride` ile; `--window-size` tek başına düzen görünüm alanını DEĞİŞTİRMEZ |
| `screen_scan.py` | **Ekran taraması kapısı** (SHP-13, istem 136 G5-K) — çalışan arayüzde (kum243, seans sürerken) 22 görünüm × 7 boyut (DS-20: açık menüler, hasta sayfası ve "Seç" kipi dahil — `görünüm+adım`; kayıt yoksa açılamaz, çıkış 2): yatay taşma · ekran dışı · kesik (yatay ya da satır sınırlı metnin dikey kırpılması) · üst üste yazı · < 40 px dokunma hedefi · sayfa sonu ACİL DURDUR altında. INC-A-79: `--bosta` ayrı koşudur, seans BAŞLATILMADAN önce — veteriner Ana Ekran'ı "Ayrıntı" açıkken 360 ve 412'de; iki kart kutusu kesişirse çıkış 1, iş kartları çizilmemişse (seans sürüyor) 2, tabanı yok. Gezinme menü ADIYLA DEĞİL `menu-<rota>` testID ile (B4 G5b-1a: `rota/sekme` görünümü — ör. `gecmis/yapayZeka` — önce menü, sonra ekran içi `<rota>-sekme-<sekme>`; INC-A-43: Ayarlar'ın koşulsuz bölümleri `settings/<bölüm>` → `ayar-bolum-<bölüm>`; INC-A-56: Kontrol'ün Manuel / Kayıtlı ayarım / AI Pro sekmeleri `control/<sekme>` → `kontrol-sekme-<sekme>`); bulgular kararlı anahtarla (piksel sayısı ve değişken içerik — cihaz kimliği, eşleştirme kodu `<kod>`, tarih, saat, yol, e-posta — arınmış) `tools/ci/screen_scan_base.json` ile karşılaştırılır (çıkış 0 / 1 YENİ / 2 altyapı ya da ölçülemeyen kol — tarayıcı betiği hata verirse temiz SAYILMAZ, taban yazılmaz; taban ilk dolumu 22-12, yenileme 23-12 G5b-1a, 24-12 G5b-2 (14 görünüm, iki koşu kesişimi, gerekçeli istisnalar açıklamada), 24-12 G8.1 (16 görünüm), 25-12 G8.2 (17 görünüm), 31-12 2.4.5 #Z10 (22 görünüm, taban BOŞ: opak kutunun altında ya da kendi kabında kırpılmış yazı "üst üste" sayılmaz); seans başından ≥ 25 sn sonra). ⚠️ Ölçü paralel ya da DY2 sürerken alınmaz — R243 Y602: ağır kilit altında İKİ koşu, ikisinde çıkan tabana / maddeye, yalnız birinde çıkan "kararsız"; kum243 kökü her KOŞUDA sıfırdan (yeni uçta eski kopyayı sunar; aynı kumda ikinci koşu önceki seansın bildirimlerini bulgu sanır) |

## `dev/` — firmware (STM32 + ESP-S3)
| Script | Görev |
|---|---|
| `stm_workspace_copy.py` | Masaüstüne temiz CubeIDE workspace'i çıkarır — derleme artığı TAŞIMAZ (bayat `.elf` flaşlama kazasının kökü) ve kaynağın protokol aşamasını DOĞRULAR: `NUM_COILS=7`, `unipolar_maskesi` (121 bayt), `Coil_KipUygula`, `&_printf_float`. Aynı gün yeniden koşumda eski kopyayı SİLMEZ, `<ad>_yedek_<HHMMSS>`e taşır (yedeği CubeIDE'de açmayın/flaşlamayın) |
| `stm_firmware_id.py` | Karttaki firmware'in açılış banner'ını okur — `7-ch` mi `5-ch` mi (yanlış ikili flaşlandı mı?) |
| `stm_flash_cli.py` | **STM32 güvenli reflash — CLI yüzü.** ⚠️ Mantık burada DEĞİL: [`../backend/server/src/pemf_backend/update/stm_flash.py`](../backend/server/src/pemf_backend/common/README.md). Sevk edilen pakete yalnız `backend/server/scripts/`'in altı `.ps1`'i girer (`tools/build/make_base_zip.py::ADD_SCRIPTS`; pakette adı `scripts/`), `tools/dev/` **hiç gitmez** — mantık burada kalsaydı sahada hiç bulunmazdı |

## `dev/` — benzetim · e2e · veri üretimi
| Script | Görev |
|---|---|
| `stm32_simulator.py` | Python STM32 emülatörü — TCP **socket 127.0.0.1:5100**, birebir **121 bayt** ikili + CRC32 (7 bobin; sayı kaynakta `PKT_SIZE`, kapı: tools/ci/tests/test_readme_link_and_count_not_stale.py); watchdog/süre/NACK davranışını yansıtır. Donanımsız STM testi (`PEMF_STM_PORT=socket://127.0.0.1:5100`) |
| `com_sniffer.py` | Ham seri döküm — `PORT` sabiti (COM10) @115200, ST-Link VCP → kartın USART3'ü (firmware debug); sessizlikte olası nedenleri (ilk paketten sonra banner kesilir) yazar |
| `generate_test_data.py` | Sentetik AI eğitim/test verisi (ECG/HRV/predictor/monitor `.npy`/`.csv`) |
| `e2e_smoke.py` | Uçtan uca duman testi — gerçek backend'i izole alt-portta (8123, `PEMF_E2E_PORT`) ayrı süreçte başlatır, `PEMF_SIMULATE=1` + geçici veri dizini. Denetim-regresyonlarını kilitler. Çalışan 8000'e DOKUNMAZ |
| `e2e_full.py` | TAM uçtan uca test — `e2e_smoke` denetim-regresyonlarını kilitlerken bu betik **KULLANICI AKIŞLARINI** sınar: hasta CRUD + sayfalama, seans yaşam-döngüsü (STM 1-7 / ESP slot 8 / 8-bobin) ⚠️ 2026-09-11'de topoloji güncellendi; `PEMF_ESP_ENABLED=1` ile koşar ki ESP'ye dönüş yolu da kapsansın, bobin kontrolü, canlı telemetri (WS), geçmiş + KPI, üç profil (ev sahibi/veteriner/araştırma) kapsamları. İzole alt-port (8124, `PEMF_E2E_PORT`) + geçici `PEMF_DATA_DIR`; 8000'e DOKUNMAZ |
| `e2e_env.py` | `e2e_smoke` / `e2e_full`'un backend alt süreç ortamı (env) — TEK YERDE (D0Ö.08; gerçek kart / ProgramData cihaz sırrı / üretim `devices` tablosuna dokunmayı engeller). Kapı: tools/dev/tests/test_e2e_subprocess_env.py |
| `twin_data_make.py` | Dijital ikiz v2 SABİT VERİ üreteci (DI2 · istem 98 · Y436; geliştirici aracı) — `backend/ai/src/pemf_ai/focus/data/` altına `coil_geometry.json` + `twin_archive.json` yazar; belirlenimci (`--tarih`) |
| `focus_freq_table.py` | ODAK frekans başına alan tablosu (`alan_tablosu_f<f>.npz`) üreticisi (FT1 · Y418; CST çözümü + 100 Hz tabandan fark). Çıktı AI model katmanına gider (git'e girmez, Y282) |
| `unit_fields/` | Simülasyon sekmesinin alan dosyası `frontend/dema-simulator/unit-fields/unit-fields.bin`in üreticisi (`make_unit_fields.py`), ölçüsü yazılan kedinin hazır ağı (`make_cat_mesh.py` → `cat-mesh.npz`) ve ikisinin bağımsız Elmer denetimi (`elmer_check.py`, `own_fields.py`); ayrı sanal ortam ister (numpy, scipy, gmsh, vtk). Yöntem ve doğrulama: [alan dosyasının belgesi](../frontend/dema-simulator/unit-fields/README.md) |
| `organize_resources.py` | Eski Qt arayüzü dönemi aracı: betiğin KENDİ dizinindeki (`tools/dev/`) dağınık asset dosyalarını `tools/dev/pemf_gui/resources/{icons,images,styles,templates}`'e kopyalar (hedef `base_dir = Path(__file__).parent`'a göre — kök `pemf_gui/` DEĞİL) |

> **e2e notları (2026-11-14 güncellemesi):** iki betik de ACİL DURDUR senaryosundan sonra mandalı ürünün **Sıfırla** ucuyla (`{"onay": true}`) kaldırır — eskiden kaldırmıyordu ve sonraki başlatmalar 409 ile zincirleme düşüyordu. Smoke, AI Pro onay kapısına varmak için var olmayan bir kabin kamerası indeksini seçili sayar (`PEMF_KABIN_KAMERASI=63`, kamera AÇILMAZ). Full: akım ölçümü varsayılan kapalıyken sim akım uydurmaz (0.0 beklenir; `PEMF_AKIM_OLCUMU=1` ile akar) · sanal kart STOP'u teyit edemediğinde `/api/session/stop` 409 + `hardware_stop_unconfirmed` döner (kabul edilir, bobinlerin durduğu ayrıca doğrulanır) · kayıtlı operatör varken toplu silme `X-PEMF-Operator` jetonu ister · AI test girdileri önce `PEMF_AI_TEST_GIRDILERI`, sonra `backend/ai/src/pemf_ai/PEMF_AI_Test_Girdileri/`, en son masaüstünde aranır.

> ESP simülatörü burada değil — ESP sim [`../backend/server/src/pemf_backend/api/api_server.py`](../backend/server/src/pemf_backend/api/README.md) içindeki `PEMF_SIMULATE` yoludur.

## `dev/` — anahtar emaneti
| Script | Görev |
|---|---|
| `access_file.py` | Hiç internete çıkmayan bilgisayar için imzalı hak dosyası üretir (Ed25519); özel anahtarı yalnız verilen dosyadan okur, depo içindeki anahtarı reddeder |
| `patient_key_escrow.py` | **Hasta verisi anahtarının makine-DIŞI emaneti** (escrow) + doğrulama. Saha DB'leri gerçekten şifreli (ölçüldü) ama açan anahtar tek bir yerde duruyordu — anakart/disk arızasında geçmiş açılamaz |
| `vault_escrow.py` | **HashiCorp Vault** üzerinde hasta-anahtarı emaneti (yedek) yönetimi. ⚠️ Vault uygulamanın ÇALIŞMA-ANI kaynağı DEĞİLDİR (sahip kararı 2026-09-13): backend hâlâ yerel `pemf_secrets.json` (DPAPI) okur; Vault yalnız makine-dışı kopyayı tutar |

## `dev/` — kurulum · ölçüm · geliştirici
| Script | Görev |
|---|---|
| `ka_fixture.py` | kabin (KA) test fikstürü üreticisi — test dışı geliştirici aracı |
| `bootstrap.ps1` | **SIFIR bir Windows makinesinde** tüm build+publish araç zincirini kurar (Node.js, Git, GitHub CLI, JDK 17, Inno Setup 6, Rust + cargo-tauri, MSVC C++ Build Tools) — portabilite |
| `product_cases.py` | **SEVK EDİLEN EXE üzerinde ürün senaryosu ölçümü** — test süiti DEĞİL, onun yerine de geçmez. Süit "fonksiyon doğru mu", bu betik "sevk edilen ikili, gerçek diskte, gerçek açılış sırasıyla doğru mu" diye sorar (2026-09-13: birim testler YEŞİLKEN ürün hasta geçmişini kaybediyordu) |
| `analyze_project.py` | AST-tabanlı proje/import analizi |
| `soak_publish_5hz_8coil.py` | ⛔ Test: sentetik 8-bobin MQTT sensör yükü — ESP kapalıyken (varsayılan) hiçbir canlı yolu ölçmez (`docs/VERIFICATION.md` §7); yerine `tools/dev/soak_http_ws.py` |
| `soak_http_ws.py` | Soak — **HTTP + WebSocket** yolu (VERIFICATION §7'nin bugünkü mimariye uyarlaması) |
| `field_test_html.py` | `docs/FIELD-TEST-LIST.md` → `docs/field-test-list.html` içindeki `const VERI` bloğunu üretir (liste İKİ dosyada elle tutuluyordu, ayrışıyordu) |
| `b_log_collect.py` | `[BKAYIT]` **seri-port toplayıcı** — S3'ün B kaydını masaüstüne 2 kolonlu CSV yazar (alan + zaman); PWM başlayınca başlar, bitince durur (sahip isteği 2026-09-09) |
| `xai_batch_report.py` | **Mod-2 toplu XAI raporu** — klasör/dosya tara → modülün tek-kaynak explain fonksiyonu → PNG/JPG + `summary.csv` + `index.html` (`--pdf` ŞİMDİLİK KAPALI — İG-9.50). ⚠️ Canlı döngüye ağır XAI asla girmez; bu araç seans-SONRASI/araştırma yüzeyidir |
| `ai_service_scratch_smoke_call.py` | `pemf_ai_service` **scratch smoke** (HOST'tan) — gerçek CONTROL-24H TIF → `/infer/scratch`; kapanma metriklerini sahip referanslarıyla toleranslı karşılaştırır |
| `supabase_sql.py` | Supabase'e SQL çalıştır + canlı sorgu/kilit izleme (Management API + PAT); şema özeti/göç kaydı — panele elle-yapıştırma yerine (⚠️PAT git-dışı) |
| `cabin_marker_a4.py` | **A4 basılabilir ArUco marker sayfası** — kabin kalibrasyonu (bugün **kedi** AI Pro hattı; petri / fantom sabit düzlem kalibrasyonunu kullanır, marker gerekmez) (DICT_5X5_50 · ID 0 · kenar 15,0 cm), 300 DPI. ⚠️ Eski PNG DPI taşımadığı için yazıcının "sayfaya sığdır"ı ölçeği bozuyor, mm/px ve 3B konum yanlış çıkıyordu; %100 basılmalı (alttaki cetvel çubuğu basımı doğrular). [`../backend/ai/src/pemf_ai/CABIN_SETUP_GUIDE.md`](../backend/ai/src/pemf_ai/CABIN_SETUP_GUIDE.md) bunu çağırır (`--masaustu`) |
| `petri_frame_get.py` | **Kabin kamerası kare toplayıcı** — petri kuyu dedektörünün (YOLO) yeniden eğitimi / ızgara eşikleri için tezgâhta kare toplar (veri kökü DIŞINA yazar; eğitim bu betikte değil) |

## `i18n/` — çok dillilik
| Script | Görev |
|---|---|
| `i18n/` | i18n kayıtları (`scope.json`, `terms.json`, `critical-keys.json` …) ve üretim / çıkarma araçları (`pull.py`, `apply.py`, `catalog.py` …); kurallar [RULES.md](i18n/RULES.md) |

## ⚠️ Not
- Backend'in STM portu `PEMF_STM_PORT` ile seçilir: verilmezse sabit COM10, `auto` ST-Link oto-algılama, `socket://127.0.0.1:5100` simülatör (`backend/server/src/pemf_backend/device/stm32_transport.py` → `serial_for_url`). `stm32_simulator.py --set-port` yalnız bu bilgiyi yazar, ayar UYGULAMAZ. Reconnect/self-heal testi: memory [[pemf-reconnect-selfheal]].

---
İlgili: [docs/BUILD.md](../docs/BUILD.md) · [testler](testkit/README.md) · [firmware/](../firmware/README.md) · [infra/deploy/](../infra/deploy/README.md) · [launcher/](../launcher/README.md) · [backend/server/src/pemf_backend/device/stm32_transport](../backend/server/src/pemf_backend/common/README.md)

# PEMF Veteriner Cihazı — Proje Kökü (`guii`)

Bu depo, **PEMF veteriner terapi cihazının** tüm yazılımıdır: arayüzsüz (**headless**) Python backend'i,
React Native/Expo mobil+web uygulaması, yapay-zekâ teşhis modelleri, Tauri ince-istemci (launcher) ve
tüm build/dağıtım zinciri — hepsi **tek klasörde**.

> **Yeni geliştiriciysen buradan başla.** Aşağıdaki **dizin haritası** her üst-klasörün kendi `README.md`'sine
> link verir; oradan alt-sisteme inersin. Build için → [`docs/BUILD.md`](../docs/BUILD.md). Mimari için → [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

> **Önemli (AI ağırlıkları):** küçük tabular / ONNX modeller ve scaler'lar kaynakta gömülüdür; büyük ağırlıklar **profil model paketleriyle** gelir (`home.zip` / `vet.zip` / `research.zip` + büyük iki `.pt` için ayrı `research-2.zip` — manifest `model_parts`, [`tools/build/make_model_zip.py`](../tools/build/README.md)). Başlatıcı profile göre indirir; kurulumdan sonra çalışma **çevrimdışıdır** (`backend/server/src/pemf_backend/ai/model_downloader.py` yalnız yerel kökleri arar — **Hugging Face indirmesi yok**). **ODAK** (AI Pro sürüşü) alan tablosu + modelleri **veteriner** (kedi) **ve araştırma** (tamamı) model paketlerindedir — paket yoksa ODAK sürmez ve "AI model paketini kurun / güncelleyin" der (açık depoya girmezler). Parçası olmayan kurulumda XAI zarif düşer ("Açıklama üretilemedi").

---

## Arayüz — Ekran Görüntüleri

Arayüz **React Native / Expo** ile tek kod tabanından **Web + Android + iOS**'te çalışır. Üç profil —
**Evcil Hayvan Sahibi · Veteriner Hekim · Araştırma Modu** — arayüzü kullanıcıya göre uyarlar.

<p align="center">
  <img src="../docs/screenshots/react_login.png" width="620" alt="Giriş / Kimlik Doğrulama" /><br/>
  <em>Kimlik doğrulama — Supabase tabanlı e-posta doğrulama + şifre sıfırlama.</em>
</p>
<p align="center">
  <img src="../docs/screenshots/research_welcome.png" width="215" alt="Profil seçimi" />
  <img src="../docs/screenshots/research_home.png" width="215" alt="Araştırma Modu — ana ekran" />
  <img src="../docs/screenshots/research_aihub.png" width="215" alt="Araştırma Modu — AI Hub" />
  <img src="../docs/screenshots/ai_history.png" width="215" alt="Yapay zekâ sonuç geçmişi" />
</p>
<p align="center"><em>Profil Seçimi · Araştırma Modu ana ekran · Yapay zekâ ile ön değerlendirme (AI Hub; eski adı "Akıllı Teşhis") · Şifreli yapay zekâ sonuç geçmişi (Geçmiş sayfası).</em></p>

---

## Büyük Resim

```
Mobil/Web (frontend/ui → dist)           ──LAN http/ws :8000 · uzak: Cloudflare tünel──▶  PEMF_Backend.exe
                                                                                       (FastAPI+uvicorn, NSSM servis)
   Supabase (yalnız cihaz-registry + şifreli PII)                                        ├─ backend/server/src/pemf_backend/api/  (REST+WS+router'lar)
   GitHub Releases (OTA: base-app/APK/launcher)                                          ├─ backend/server/src/pemf_backend/device/ → STM32 (bobin 1-7, seri)
                                                                                         ├─ backend/server/src/pemf_backend/network/ + backend/server/bin/mosquitto → ESP (slot 8, MQTT) ⚠️ 2026-09-11: ESP SÖKÜLÜ, PEMF_ESP_ENABLED=0
                                                                                         ├─ backend/server/src/pemf_backend/database/ (SQLCipher yerel)
                                                                                         └─ backend/ai/src/pemf_ai/ (gömülü ONNX teşhis)
```
Detaylı bileşen diyagramı, veri akışı ve güven sınırları: [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

## Sürümler — tek kaynak [`tools/version/versions.json`](../tools/version/versions.json)

Güncel sürümler için **`versions.json`'a bak** — bu belgeye sürüm yazılmaz. (Buraya elle yazılan
tablo 2026-08-06'da donmuştu: `1.9.5 / 2.3.3` yazarken gerçek sürümler `1.9.16 / 2.3.17`ydi;
docs/BUILD.md'deki aynı tuzakla birlikte 2026-08-18'de kaldırıldı.)

| Kanal | Hedef dosya |
|---|---|
| Backend / installer (`tools/version/VERSION`) | `PEMF_Backend_Setup.iss`, `docs/version_info.txt` |
| Launcher (client) | `launcher/Cargo.toml`, `launcher/app/tauri.conf.json` |
| Mobil (APK/IPA) | `frontend/ui/app.json` |
| Frontend OTA (kanal **KULLANIM DIŞI**) | `tools/version/frontend_version.json` |

> Sürümü **elle `tools/version/versions.json`'da** değiştir → `tools/build/sync_versions.ps1` hedef dosyalara yazar
> (build başında otomatik). CHANGELOG'suz sürüm yükseltmeyi hem pre-commit kancası
> (`tools/ci/changelog_version.py`) hem CI (`backend/server/tests/test_version_visibility.py`) durdurur.

## Depo düzeni (2026-08-18'den beri: TEK depo)

- **`mert61-python/pemf`** = bu depo. Eskiden ayrı depolarda duran **`frontend/ui/`** (mobil/web istemci)
  ve **`frontend/web/`** (ödeme/indirme sitesi) artık **burada izleniyor**; eski `pemf-frontend`
  ve `frontend/web` depoları **silindi** (tam aynaları `../*-arsiv-2026-08-18.bundle` paketlerinde).
- Varsayılan dal: **`production-hardening`**. Aktif geliştirme dalı **`duzeltme/dalga-2`**; her yayında
  ikisi de yayının commit'ine getirilir. Eski `main`/`vet-client`/`upload-testflight`
  uçları `arsiv/*-2026-08-18` etiketlerinde; `esp` dalı silindi — içindeki eğitim arşivi önce
  `training_archive/`'e kurtarıldı; KU2 (Y364-4, 2026-12) ile depodan kaldırıldı — yalnız SSD arşivinde (+ git geçmişi).
- **Yayın varlıkları hâlâ [`pemf-update`](https://github.com/mert61-python/pemf-update)**
  deposuna yüklenir: istemcilere **derlenmiş** sabitler orayı gösterir (`launcher/core/src/net.rs`),
  değiştirilemez. O depoya dokunma.
- Site (Vercel) bu deponun `frontend/web/` alt dizininden, `production-hardening` push'uyla
  otomatik deploy edilir (Root Directory ayarlı).

---

## Yeni bilgisayarda başlamak

```powershell
.\tools\dev\setup.ps1            # Python, paketler, npm, modeller, git kancaları: hepsi kilitli sürüm + SHA-256 (internetsiz: -Kaynak <dizin> -Cevrimdisi)
.\tools\dev\setup.ps1 -SadeceDogrula   # hiçbir şey yazmaz, eksikleri söyler
.\tools\dev\test.ps1 -Tam     # bütün testler; tek alan: .\tools\dev\test.ps1 -Alan backend
```

Derleyiciler (MSVC, JDK, Android, Inno) için `tools/dev/bootstrap.ps1`; sıralı akış: [`docs/CLEAN-MACHINE.md`](../docs/CLEAN-MACHINE.md).

---

## Dizin Haritası — Neyin Ne Olduğu

Ağacın tamamı, yeni dosyanın nereye konacağı ve eski adların karşılığı: [`docs/FOLDER-LAYOUT-PLAN.md`](../docs/FOLDER-LAYOUT-PLAN.md).
Kökte klasörler ile yalnız dört dosya durur: `.gitignore`, `.gitattributes`, `pyproject.toml`, `conftest.py` (kapı `tools/ci/tests/test_repo_root_stays_empty_Y840.py`).
Dosya ve klasör adları İngilizcedir; Türkçe adlı yeni dosyayı [`tools/ci/english_names_gate.py`](../tools/ci/english_names_gate.py) durdurur.

### Backend (Python, headless)
| Klasör | Ne işe yarar |
|---|---|
| `backend/server/src/pemf_backend/backend_service.py` · `backend/server/src/pemf_backend/headless_core.py` · `backend/server/src/pemf_backend/event_bus.py` | **Giriş noktası** (main), Qt-siz çekirdek (STM seri + kuyruk), pub/sub olay veri yolu |
| [`backend/server/src/pemf_backend/api/`](../backend/server/src/pemf_backend/api/README.md) | FastAPI uygulaması: REST + WebSocket + tüm router'lar |
| [`backend/server/src/pemf_backend/device/`](../backend/server/src/pemf_backend/device/README.md) | STM32 bobin kontrol choke-point'i (keep-alive + süre-watchdog + garantili STOP) |
| [`backend/server/src/pemf_backend/network/`](../backend/server/src/pemf_backend/network/README.md) | Mosquitto/ağ-durumu/UDP-keşif süpervizörleri + mDNS + tünel + bulut eşitleme. ⚠️ Mosquitto yolu `PEMF_ESP_ENABLED=0` iken KULLANILMAZ (ESP söküldü) |
| [`backend/server/src/pemf_backend/database/`](../backend/server/src/pemf_backend/database/README.md) | Yerel SQLite/**SQLCipher** kalıcılık (hasta/seans/sensör/auth) + MQTT outbox |
| [`backend/server/src/pemf_backend/common/`](../backend/server/src/pemf_backend/common/README.md) | Herkesin kullandığı yardımcılar: yollar, ayar birleştirme, konsolsuz alt süreç, Türkçe metin, çeviri |
| [`backend/server/src/pemf_backend/`](../backend/server/README.md) (öteki klasörler) | `ai/` · `cabin/` · `field/` · `simulation/` · `session/` · `security/` · `maintenance/` · `reports/` · `update/` · `modules/`: görevleri bağlantıdaki tabloda |
| [`backend/server/config/`](../backend/server/config/README.md) | Uygulama config'i (MQTT/timer/performans) + `credentials/` (sır) |
| [`backend/server/modules/`](../backend/server/modules/README.md) | Geliştirici modüllerinin tanımları (paketle gelen) |

### Yapay Zekâ
| Klasör | Ne işe yarar |
|---|---|
| [`backend/ai/src/pemf_ai/`](../backend/ai/src/pemf_ai/README.md) | Teşhis modeli **kodu** (14+ model; Yara Kapanma / Scratch CPN dahil) + gömülü küçük ağırlıklar + **ODAK** (`backend/ai/src/pemf_ai/focus/` — AI Pro petri / fantom / kedi faz + duty'si: CST bobin alanı + tezgâh MLX kalibrasyonu + KNN, fizikle denetimli) + **kabin kamerası sabit düzlem kalibrasyonu** (`backend/ai/src/pemf_ai/cv_common/fixed_plane.py`) + `PEMF_AI_Test_Girdileri/` |
| [`backend/ai/src/pemf_ai/recommendation/`](../backend/ai/src/pemf_ai/recommendation/README.md) | Kural-tabanlı **tedavi-parametre önerisi** + global AI config (teşhis DEĞİL) |
| [`backend/ai/src/pemf_ai_service/`](../backend/ai/src/pemf_ai_service/README.md) | Bağımsız **GPU (CUDA) inference mikroservisi** (:8100, onnxruntime-gpu + torch cu128 — scratch CPN; opsiyonel) |
| [`assets/models/`](../assets/README.md) | **Model ağırlık deposu (~3,9 GB) TEK-KAYNAK** — git'te yalnız [`assets/models/ai_models/`](../assets/models/ai_models/) altındaki küçük dosyalar + `ai_models_sha256.json` izlenir; büyük ağırlıklar yalnız yerelde |

### Frontend / Web
| Klasör | Ne işe yarar |
|---|---|
| [`frontend/ui/`](../frontend/ui/README.md) | **ANA KAYNAK** — mobil (APK/IPA) + web bundle üreten React Native/Expo kaynağı; `dist/` (ÜRETİLEN) = backend'in `/` kökünden sunduğu web bundle |
| [`frontend/web/`](../frontend/web/README.md) | **Canlı pazarlama/indirme sitesi** (Vite+React, Vercel, iyzico ödeme) |
| [`frontend/dema-simulator/`](../frontend/dema-simulator/README.md) | Simülasyon sekmesi: Adnan Kaya'nın PEMF / DEMA Studio'su (MIT) + uyarlama katmanımız (Vite); derlenmişi üründe `/simulator` adresinde |
| [`frontend/digital-twin/`](../frontend/digital-twin/README.md) | Dijital ikiz paketinin konacağı yer ve örnek tanımı; paket varsa üründe `/ikiz` adresinde |

### Build / Dağıtım / Launcher
| Klasör/Dosya | Ne işe yarar |
|---|---|
| [`docs/BUILD.md`](../docs/BUILD.md) | **Ana build rehberi** (backend/katmanlı paket/launcher/APK/installer + yayın) |
| `tools/dev/bootstrap.ps1` | Sıfır-makinede tüm toolchain'i tek komutla kurar (Node/Rust/MSVC/JDK/Android/Inno/gh) |
| [`tools/version/`](../tools/version/versions.json) | **Sürüm tek kaynağı**: `versions.json` (elle değişen tek yer) + ondan üretilen `VERSION`, `frontend_version.json` (pakette `_internal/` kökünde) |
| [`tools/build/`](../tools/build/README.md) | Derleme reçeteleri (PyInstaller spec, Inno .iss, `make_base_zip.py`, `build_apk.ps1`, sürüm-lock) |
| [`backend/server/scripts/`](../backend/server/scripts/README.md) | Ürün betikleri: servis kurulumu / hotspot / teardown-uninstall (pakette `scripts/`) |
| `PEMF_BUILD/` | **ÜRETİLEN** — kanonik frozen-backend çıktısı (`dist/PEMF_Backend`, katmanlı paket girdisi) |
| `build/` · `dist/` | **ÜRETİLEN** — PyInstaller varsayılan-konum ikizleri (regenerable) |
| [`assets/release/`](../assets/release/README.md) | Güncelleme-sunucusu hazırlık: `base-app.zip` + `base-deps.zip` + `manifest.json`; `PEMF_Vet_Mobil.apk` ve kurucu EXE de burada (ikililer yalnız yerelde) |
| [`launcher/`](../launcher/README.md) | **Tauri v2 ince istemci** ("PEMF Vet Client") — indirir/doğrular/backend'i başlatır, kendini günceller |
| [`infra/deploy/`](../infra/deploy/README.md) | `device.env` / `server.env` / `staging.env` dağıtım profilleri (pakette `_internal/deploy/`) · `.env.example`: geliştirici ortam değişkenleri örneği (pakete girmez) |
| [`infra/supabase/`](../backend/server/src/pemf_backend/database/README.md) | Kurulumdan sonra ELLE uygulanan Supabase SQL yamaları (sıra ve gerekçe: bağlantıdaki README) |
| `infra/docker/` | Yalnız yerel Vault anahtar emaneti (`docker-compose.vault.yml` + `vault/config/vault.hcl`) — uygulama Docker dağıtımı Y344 ile EMEKLİ (git geçmişinde) |
| `backend/server/bin/` | Gömülü ikililer: mosquitto (MQTT — ESP kapalıyken kullanılmaz), cloudflared (tünel), nssm (servis) — git'te yalnız `backend/server/bin/mosquitto/` izlenir |
| `lattekurulum/` | **YEREL** (git'te izlenmez, gitignore'lu) — LattePanda klinik mini-PC kurulum yardımcıları |

### Firmware · Test · CI · Diğer
| Klasör | Ne işe yarar |
|---|---|
| [`firmware/`](../firmware/README.md) | STM32F429 bobin-sürücü firmware'i (`main.c`, yazılım DDS PWM + güvenlik watchdog) |
| [testler](../tools/testkit/README.md) | her kodun yanındaki `tests/` klasörü (pytest; yeni test nereye: `tools/testkit/README.md`; sayı belgede TUTULMAZ — `pytest --collect-only -q`; protokol-güvenlik, auth, KVKK, seans, OTA, CI-kapıları, i18n kapıları). Kapsam eşikleri CI'da ve yalnız YÜKSELİR (backend · istemci jest · site vitest · başlatıcı cargo) |
| [`tools/`](../tools/README.md) | Tek araç ağacı: `build/` derleme · `release/` yayın · `ci/` kapılar, sır taraması, commit kancası ayarı · `version/` sürüm · `i18n/` · `python/` kilitler (`lock/`) · `dev/` geliştirici araçları (STM32 simülatör :5100, COM sniffer, test-verisi) + **uçtan uca testler** `tools/dev/e2e_smoke.py` / `tools/dev/e2e_full.py` (gerçek backend ayrı süreçte, alt port, sanal donanım) |
| [`.github/`](workflows/README.md) | Bu belge (deponun ana sayfası) + CI (tests/lint/security/**frontend/site**/launcher) + dependabot — **yalnız KÖK `.github/` geçerli** (TestFlight iş akışı arşivli, S-4B.4) |
| [`docs/`](../docs/README.md) | Dokümanlar (mimari, launcher-sözleşmesi, runbook, doğrulama, sistem-raporu) + ekran görüntüleri |
| [`assets/icons/`](../assets/icons/README.md) · `assets/brand/` | Simge kaynakları · EXE / kurucu simgesi, resimler, kullanım kılavuzu |
| `docs/licenses/` · [`docs/licenses/THIRD_PARTY_LICENSES.md`](../docs/licenses/THIRD_PARTY_LICENSES.md) | Üçüncü taraf lisans metinleri ve envanteri (kurulumla gider) |
| `pyproject.toml` | Tek Python yapılandırması: test kökleri (`testpaths`), import yolları, lint, tip, kapsam · `conftest.py`: bütün testlerin ortak başlangıcı. İkisi de kökte durmak zorunda |

---

## Build & Dağıtım (özet)

> **Sıfırdan bir makinede mi başlıyorsunuz?** → **[`docs/CLEAN-MACHINE.md`](../docs/CLEAN-MACHINE.md)**:
> klinikte kurup-kullanma (Yol A) ile build/yayın (Yol B, sır geri-yükleme dahil) akışını
> temiz ve sıralı anlatır. Aşağısı ve `docs/BUILD.md` başvuru derinliğidir.

Tam adım-adım: **[`docs/BUILD.md`](../docs/BUILD.md)**. En kısa hâli (guii kökünden):

| Hedef | Komut | Çıktı |
|---|---|---|
| Backend (frozen EXE) | `.\tools\build\build_backend_exe.ps1` | `PEMF_BUILD\dist\PEMF_Backend\` |
| Katmanlı runtime (base-app + base-deps) | `python tools\build\make_base_zip.py` | `assets\release\base-app.zip` + `base-deps.zip` |
| Launcher (installer) | `cd launcher\app; npx @tauri-apps/cli build` | `...\nsis\...setup.exe` |
| Web frontend | `cd frontend/ui; npm run export:web` | `frontend\ui\dist` |
| Android APK | `.\tools\build\build_apk.ps1` | `assets\release\PEMF_Vet_Mobil.apk` |

- **Runtime taşınabilir:** frozen EXE / offline installer Python KURULU OLMADAN her makinede çalışır.
- **Build taşınabilir değil ama otomatik:** `tools/dev/bootstrap.ps1` boş bir Windows'ta tüm araç zincirini kurar.
- **Build Python'ı = gömülü** (klasör kökündeki `python.exe`; myenv + sistem Python **kaldırıldı**, gerekmez).
- Dağıtım (device/server): [`infra/deploy/README.md`](../infra/deploy/README.md).

## Önemli Kurallar (yeni geliştirici — bunları bozma)

- 🔒 **Cihaz güvenliği:** bobinler her kill/kaldırmadan **önce** E-stop'lanır (launcher + teardown). Süre-watchdog + keep-alive + firmware "Ölü Adam Devresi" katmanlı korumadır.
- 🔒 **Backend Python-tarafı MAKS DUTY clamp'i YOK** (bilinçli, `STM32_DUTY_MAX_RATIO = None`; sıcaklık eşiği / termal kesme de YOK — A-47) — duty üst sınırı firmware'dedir ve TAŞIYICIDIR (kip tavanının üstü NACK: bipolar 0,5 · unipolar 1,0; ISR bipolar klempi `tpp/2 − DDS_BIPOLAR_GAP_TICKS` — shoot-through). **Frekans ise Python'da kırpılır:** STM 1-25000 Hz (`normalize_frequency_hz`), ESP 1-1000 Hz (`normalize_esp_frequency_hz`, 8266 firmware sınırı), AI Pro duty tavanı %50 (`AI_PRO_DUTY_MAX_RATIO`). Sınır sabitleri `backend/server/src/pemf_backend/device/stm32_protocol_limits.py`.
- 🔒 **PII maskeleme varsayılan KAPALI** (bilinçli sahip kararı) — `PEMF_MASK_HISTORY_PII=1` ile açılır.
- 🌐 **AI offline** — `backend/server/src/pemf_backend/ai/model_downloader.py` yalnız yerel kökleri arar; internetten model çekmez.
- ✏️ Web/mobil UI'yi **`frontend/ui/`'te düzenle** — `frontend/` kökünde kaynak durmaz; üretilen `frontend/ui/dist` elle düzenlenmez.
- 🚀 **Launcher AYRI yayınlanır** (base-app/APK republish onu güncellemez).
- 🌍 **Çok dillilik (TR + EN):** kullanıcıya görünen her metin katalogdan gelir; yeni metin **iki dilde birlikte** eklenir, var olan Türkçe bayt bayt aynı kalır. İngilizce **AÇIK** (`tools/i18n/flag.json` → `I18N_EN_ACIK: true`). Kısa kural: [`.claude/CLAUDE.md`](../.claude/CLAUDE.md) · ayrıntı: [`tools/i18n/RULES.md`](../tools/i18n/RULES.md) · göç durumu: `tools/i18n/scope.json` · araçlar `tools/i18n/`.

---
İlgili: [docs/BUILD.md](../docs/BUILD.md) · [docs/ (doküman indeksi)](../docs/README.md) · [ARCHITECTURE.md](../docs/ARCHITECTURE.md) · [RUNBOOK.md](../docs/RUNBOOK.md)

## Son değişiklikler — Kasım 2026 (06-12 yayınıyla yayında; sürüm için versions.json)

Ayrıntı ve yayın durumu: [`docs/CHANGELOG.md`](../docs/CHANGELOG.md). Eski "2026-08-06" tablosu CHANGELOG'da.

| Alan | Değişiklik |
|---|---|
| **AI Pro → ODAK** | Petri (kuyucuk / tüm petri), fantom ve kedi için **faz + duty** artık `backend/ai/src/pemf_ai/focus/` modelinden: CST bobin alanı × tezgâhta MLX ile ölçülen kalibrasyon (veri kökünde `kabin_kalibrasyonu/alan_kalibrasyonu.json`) → KNN (k = 1, yerel alan). Kullanıcı **dozu seçer** (tepe \|B\| mT; üst sınır o konumda duty ≤ %50 tavanı); her öneri **fizikle denetlenir** (zaman domeni tepe \|B\|, doz sapması > %10 → SÜRMEZ, eylem söyleyen neden). Onay ekranı: doz ± konum payı, tavan, çevre oranı, frekans seçici, petride 24 kuyu haritası. Hocanın em_* doz modelleri **Y369 / KU2 (04-12) ile koddan silindi** (CV tespiti kalır, doz / alan yalnız ODAK'tan). Fantom AI Pro sürüşü 06-12 yayınıyla açıldı; kedi sürüşü de artık açık (Y764; kapatma: `PEMF_KEDI_AIPRO_SURUS=0`). |
| **Kabin kamerası** | Üst kapağa sabit kamera + **sabit düzlem kalibrasyonu** (iki konumlu, ArUco'suz; araştırma profilinde kalibrasyon ekranı, "Doğrula" ≤ 2 cm), kör bölge uyarısı, numune altlığı, kamera kimliği ad + VID/PID ile (sıra değişse de doğru kamera). Kedi hattı ArUco'yu kullanmaya devam eder. |
| **Manyetik alan sensörü** | MLX90393 sıfır kayması backend'de çıkarılır (bobinler kapalıyken ölçülen eksen merkezi); firmware kayıp sensörü kendisi yeniden arar, 10 sn içinde dönmezse uygulama bir kez "sensör düştü" uyarısı verir. |
| **Güncelleme** | Yeni sürüm **kullanıcı onayıyla** iner ve kurulur (tek pencere, "Şimdi değil"); seans sürerken bekler, bitince bobinler durdurulup kurulur ve uygulama yeniden başlar. |
| **İkinci Windows hesabı** | Başlatıcıdaki paylaşım kartı veri dizinini "PEMF Data Users" grubuyla ikinci hesaba açar (tek yönetici onayı); erişim yokken uygulama sonsuz yüklenmek yerine nedenini söyler. Güvenlik duvarı "İzin ver" yalnız PEMF'in kendi backend'i ve mosquitto'su için Windows engel kuralını kaldırıp izin kurar. |
| **Bağlantı / ACİL DURDUR** | Mobil yeniden bağlanma hızlandı; boşta kapanışta ve bağlantı yokken gereksiz mandal bandı kalktı; ESP satırları gizli (ESP kodu silinmedi). Çevrimdışı açılan istemci ağ gelince çevrimiçine döner. |
| **Dil** | İngilizce arayüz açık; her yeni metin TR + EN birlikte. |

Yayındaki sürümler için **[`tools/version/versions.json`](../tools/version/versions.json)**'a bakın — bu belgeye sürüm yazılmaz
(bkz. yukarıdaki *Sürümler* bölümü). Senkronizasyon: `tools/build/sync_versions.ps1`.

> ⚠️ Burada elle yazılmış bir sürüm tablosu vardı ve **üçüncü kez** bayatlamıştı: `1.9.5 /
> 1.9.9 / 2.3.3` yazarken gerçek sürümler `1.9.50 / 1.9.51 / 2.3.34`tü. Aynı belgenin 47.
> satırı zaten "bu belgeye sürüm yazılmaz" diyordu — kural vardı, **onu zorlayan kapı yoktu**.
> Artık var: `tools/ci/tests/test_readme_version_current.py`.

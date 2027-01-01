# docs/ — Doküman İndeksi

PEMF Vet projesinin teknik dokümanları. (Kod alt-sistemleri için ilgili klasörün kendi `README.md`'sine bak — indeks: [`../.github/README.md`](../.github/README.md).)

## Belgeler
| Dosya | İçerik | Kime |
|---|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Bileşen diyagramı, veri akışı, **güven sınırları**, kritik güvenlik mekanizmaları, tek giriş noktası | Sistemi devralan geliştirici |
| [`LAUNCHER_SPEC.md`](LAUNCHER_SPEC.md) | Launcher (PEMF Vet Client) sözleşmesi — Windows/macOS/Linux, tek kaynak, geriye-uyum | Launcher üzerinde çalışan |
| [`RUNBOOK.md`](RUNBOOK.md) | Saha **operasyon / olay-müdahale** rehberi (klinik PC, `PemfBackend` NSSM servisi, hızlı komutlar) | Saha/destek |
| [`VERIFICATION.md`](VERIFICATION.md) | Üretim **doğrulama checklist'i** (çalıştırılabilir adımlar; cihaz/panel gerektirenler işaretli) | Sürüm-öncesi doğrulama |
| [`BUILD.md`](BUILD.md) | **Derleme ve yayın rehberi**: backend, katmanlı paket, başlatıcı, APK, kurucu | Derleyen / yayınlayan |
| [`CHANGELOG.md`](CHANGELOG.md) | **Sürüm geçmişi** — her sürümde ne değişti; sürüm numarası burada geçmeden commit atılamaz | Herkes |
| [`licenses/THIRD_PARTY_LICENSES.md`](licenses/THIRD_PARTY_LICENSES.md) | Üçüncü taraf bileşenlerin lisans envanteri (üretilir: `tools/release/license_inventory.py`); metinler aynı klasörde | Sahip/hukuk |
| [`CLEAN-MACHINE.md`](CLEAN-MACHINE.md) | **Temiz makinede sıfırdan** — kur-kullan (Yol A) ve build/yayın (Yol B, sır geri-yükleme) akışlarını ayrık anlatır | Yeni makine / build |
| [`TOKEN-SYSTEM.md`](TOKEN-SYSTEM.md) | **Jeton (token) ücretlendirme** sistemi — sahip kararı; ⚠️ `PEMF_TIER_ENFORCED` varsayılan **KAPALI** (bugün üretimde koşmuyor) | Ürün/ücretlendirme |
| [`AGPL-DECISION.md`](AGPL-DECISION.md) | Ultralytics **AGPL-3.0** durum tespiti + karar notu (**AÇIK**; `tools/build/tests/test_license_surface.py` yüzey kapısı) | Sahip/hukuk |
| [`HARDWARE-COMPAT-2026-08-19.md`](HARDWARE-COMPAT-2026-08-19.md) | Donanım↔backend **protokol uyum** denetim raporu (14 iddia → 12 gerçek uyumsuzluk) | Donanım/protokol |
| [`FIELD-TEST-LIST.md`](FIELD-TEST-LIST.md) | Elle koşulan **saha test** senaryoları — otomatik süitlerin göremediği gerçek donanım/OS/kullanıcı sınıfı | Saha/QA |
| [`open-items-2026-09-12.md`](open-items-2026-09-12.md) | **Açık işler** — docs/ tam taraması: sahip kararı / tezgâh / mühendislik / hiç bakılmayan katmanlar + ölçülen belge bayatlıkları | Sahip |
| [`FAULT-LIST.md`](FAULT-LIST.md) | **Gerçek arıza listesi** — `REPO-AUDIT-2026-09-15.md`ten türeyen çalışma takipçisi (A = bugün zarar verir · B = olgunluk · C = hijyen) | Mühendislik |
| [`FIELD-WORK-GUIDE.md`](FIELD-WORK-GUIDE.md) | **Saha işleri indeksi** — sende kalan 8 iş; derin adımlar kendi belgelerinde durur (ikinci kaynak değildir) | Sahip/saha |
| [`VAULT-KEY-ESCROW.md`](VAULT-KEY-ESCROW.md) | **Hasta anahtarı emaneti** — Vault kurulumu, kurtarma token'ı, disk kaybı sonrası adım adım kurtarma | Sahip |
| `version_info.txt` | Windows EXE sürüm kaynağı (`sync_versions.ps1` yazar) | Build |
| `release_notes.json` | Kullanıcıya görünen **sürüm notları** — TEK KAYNAK, iki dil (`notes` TR + `notes_en` EN); güncelleme onay penceresi (manifest) ve yayın betiği (`tools/release/publish_release.ps1`) buradan okur. `app.<sürüm>.kart` / `kart_en` = başlatıcı onay kartının KISA uygulama notu (K7 — tam not 880 × 600 karta sığmaz; `tools/release/release_notes.py uygulama <manifest>` manifest köküne yazar) | Yayın |
| `screenshots/` | Arayüz ekran görüntüleri (kök README + TÜBİTAK raporu kullanır) | — |
| `field-test-list.html` | `FIELD-TEST-LIST.md`'nin tarayıcıda koşulan/yazdırılabilir sürümü (ürün tasarım dizgesiyle) | Saha/QA |
| `arsiv/` (KU2 · Y364-2: kaldırıldı — git geçmişi + SSD, `SSD-ARCHIVE-OLD-Y364.tsv`) | ⚠️ **TARİHÇE** — bitmiş iş kayıtları; **bugünün kaynağı DEĞİLDİR**. Ölçüt "tarihli isim" değil, **kim atıf veriyor** | — |

## Donanım / STM32 sözleşmeleri
| Dosya | İçerik | Kime |
|---|---|---|
| [`stm32-pin-map.md`](stm32-pin-map.md) | **TAM pin haritası** (Nucleo-144 F429ZIT6) — ⚠️ `stm32_pemf_unipolar` ayna projesi 2026-09-11'de KALDIRILDI | Donanım |
| [`stm32-sensor-protocol.md`](stm32-sensor-protocol.md) | STM32 **sensör telemetri sözleşmesi** | Donanım/protokol |
| [`stm32-remote-update-plan.md`](stm32-remote-update-plan.md) | Uzaktan firmware güncelleme + firmware↔client uyumsuzluğu — §1 (09-18), Faz 2 ve Faz 3 (09-22) **uygulandı** (Faz 3 = açılış denetimi; otomatik yakma `PEMF_FW_AUTO_UPDATE` tanımsızken kurulu üründe varsayılanı `"1"` — AÇIK, Y321 · kaynakta `"0"`, Y2) · Faz 4 yayına bağlı | Donanım/yayın |
| [`stm32-7-coil-switch-plan-2026-09-10.md`](stm32-7-coil-switch-plan-2026-09-10.md) | ESP'leri devre dışı bırak → **7 bobinin tamamını STM32'den sür** | Donanım |

## Planlar (durum belgelerin kendi başındadır)
| Dosya | İçerik | Kime |
|---|---|---|
| [`FOLDER-LAYOUT-PLAN.md`](FOLDER-LAYOUT-PLAN.md) | **Depodaki klasör düzeni** (uygulandı 2026-12-27): ağaç, yeni dosya nereye, kaynak ↔ paket yolu, eski adlar | Mimari |
| [`research-ai-pro-phantom-petri-plan.md`](research-ai-pro-phantom-petri-plan.md) | Araştırma modu AI Pro — fantom + petri entegrasyonu; ✅ tüm fazlar (app 1.9.44). ⚠️ Kasım 2026'dan beri sürüş faz / duty'si **ODAK**'tan (`backend/ai/src/pemf_ai/focus/` — bkz. [`../backend/ai/src/pemf_ai/README.md`](../backend/ai/src/pemf_ai/README.md)); bu plandaki em_* sürüş yolu artık sürüş kaynağı değil | AI |
| [`xai-integration-plan.md`](xai-integration-plan.md) | XAI (açıklanabilirlik) entegrasyonu — Faz 1 ✅ + Faz 2 çekirdeği ✅ | AI |
| [`scratch-integration-plan.md`](scratch-integration-plan.md) | Scratch / wound-healing entegrasyonu — ✅ Faz 1-4.5 (2026-08-27) | AI |
| [`ai-hub-image-stage-plan-2026-09-10.md`](ai-hub-image-stage-plan-2026-09-10.md) | AI Hub görsel sahnesi — ✅ **tamamlandı** (2026-09-12), 13 AI modülü | Ön-yüz/AI |

## Denetim raporları — ⚠️ TARİHLİ KAYIT
> Bunlar **o günün** ölçümüdür, bugünün durumu değil. `arsiv/`e taşınmadılar çünkü
> kapılar ve kardeş belgeler onları **dosya adıyla pinliyor** (bkz. `arsiv/README.md` — KU2 · Y364-2 ile kaldırıldı, git geçmişinde).
> Güncel açık işler: [`open-items-2026-09-12.md`](open-items-2026-09-12.md) ·
> [`FAULT-LIST.md`](FAULT-LIST.md).

| Dosya | İçerik | Kime |
|---|---|---|
| [`REPO-AUDIT-2026-09-15.md`](REPO-AUDIT-2026-09-15.md) | Depo denetimi — disk + kod organizasyonu + yapılandırma/sır hijyeni. ⚠️ Başındaki **DURUM** bloğu neyin sonradan kapandığını sayar | Sahip/mühendislik |
| [`audit-findings.md`](audit-findings.md) · [`audit-findings-2.md`](audit-findings-2.md) · [`audit-findings-3.md`](audit-findings-3.md) | Hata denetimi 1./2./3. tur (2026-08-17 · 08-19/20 · 08-24) — yalnız **kırık davranış** | Mühendislik |
| [`audit-update-infra-2026-08-23.md`](audit-update-infra-2026-08-23.md) | Güncelleme altyapısı denetimi — client + mobil | Mühendislik |
| [`owner-requests-2026-09-12.md`](owner-requests-2026-09-12.md) | Sahip istekleri — kod + kapı testleri + mutasyon kanıtı tamam; ⚠️ **yayın YAPILMADI** | Sahip |
| [`react_installer_gap_report.md`](react_installer_gap_report.md) | ⚠️ **TARİHÇE** (2026-06-04) — ana bulgu KAPANDI | — |
| [`PEMF_SYSTEM_REPORT.md`](PEMF_SYSTEM_REPORT.md) | ⚠️ **TARİHÇE** — kapsamlı tam sistem raporu (tarihi belgenin kendisinde); o günün topolojisini anlatır (ESP32-S3 ×8 bobin, PyQt6 GUI). Başındaki bant bugünü söyler; güncel mimari [`ARCHITECTURE.md`](ARCHITECTURE.md) | Yönetici/genel |

## Nereden başlamalı
1. **Kod tabanını tanı:** [`../.github/README.md`](../.github/README.md) dizin haritası → alt-klasör README'leri.
2. **Nasıl çalışıyor:** [`ARCHITECTURE.md`](ARCHITECTURE.md).
3. **Nasıl derlenir/yayınlanır:** [`BUILD.md`](BUILD.md).
4. **Sahada nasıl işletilir:** [`RUNBOOK.md`](RUNBOOK.md).

---
İlgili: [proje geneli](../.github/README.md) · [build rehberi](BUILD.md)

# tools/build/ — Derleme Reçeteleri (spec / iss / ps1 / lock)

Tüm build tarifleri. **Tam adım-adım rehber: [`../../docs/BUILD.md`](../../docs/BUILD.md)** — burası dosya-referansıdır.

## Dosyalar
| Dosya | Görev |
|---|---|
| `make_base_zip.py` | Frozen backend'i (`../../PEMF_BUILD/dist/PEMF_Backend`) → **`../../assets/release/base-app.zip` + `base-deps.zip`** (katmanlı) paketler (ZIP_STORED, `_internal/ai_models` HARİÇ — çekirdek `cat_organ` deps'te —, setup/hotspot/teardown scriptleri app'e eklenir); `.tmp`'de doğrular, yalnız PASS'te yerine koyar, `APPZIP_*`/`DEPSZIP_*` basar. Tek-parça yalnız `--monolith` ile (1.9.48'den beri YAYINLANMAZ) |
| `firmware_build.py` | Her iki firmware'i de **gerçekten derler** (arm-none-eabi-gcc + arduino-cli), CubeIDE/Arduino IDE açmadan. ⚠️ Bağlanan ELF'te `_printf_float` sembolünü **ARAR**; yoksa derlemeyi DÜŞÜRÜR — o sembol olmadan tüm STM sensör telemetrisi sessizce ölür (2026-09-11 saha arızası). ⚠️ Bayrağı KENDİ vermez: CubeIDE'nin üreteceği ikiliyi ölçmek için |
| `build_backend_exe.ps1` | **(Pipeline 1)** PyInstaller frozen backend → `../../PEMF_BUILD/dist/PEMF_Backend`; env izole, headless-guard, taze web export |
| `check_headless_imports.py` | **Guard** — statik AST import-grafiği: headless backend'e Qt/GUI sızmadığını doğrular (kırmızıysa build durur) |
| `pyz_protect_gate.py` | **(5. koruma kapısı, `build_backend_exe.ps1`)** — sevk EXE'nin PYZ arşivinde düz `pemf_ai` bytecode'u KALMADIĞINI denetler. Önceki 4 kapı yalnız "diskte düz .py kaldı mı?" soruyordu; ölçülünce PYZ içinde 87 pemf_ai girişi okunabilir bytecode olarak duruyordu (Cython koruma katkısı=0) → gerçek koruma bu kapıyla kanıtlanır (denetim 2026-08-28 #07) |
| `ship_tree_ai_hub_gate.py` | **(6. koruma kapısı, `build_backend_exe.ps1`)** — kaynaktaki HER `pemf_ai` modülünün sevk ağacına girdiğini doğrular. `../../backend/ai/src/pemf_ai/xai_tabular/ig_torch.py` adında "torch" geçtiği için torch-eleme filtresine takılıp üründe yalnız PYZ bytecode'u olarak yaşıyordu → yol-çıpasız filtrenin sessiz düşürmesini yakalar (denetim 2026-08-28 #07) |
| `embedded_values_gate.py` | **Gömülü değer kapısı** — derlenen arayüzün içindeki sürüm, `app.json` ve `EXPO_PUBLIC_*` değerleri kaynakla aynı değilse derleme durur. Üç yerde koşar: web çıktısı (`build_backend_exe.ps1`), paket zip'inin içi (`make_base_zip.py`), APK (`build_apk.ps1`). Neden: Metro'nun ortak önbelleği 2.4.4 çıktısına 2.4.3 gömmüştü (2026-12-29). Anahtar değeri yazdırmaz |
| `build_apk.ps1` | Android release APK — `frontend/ui\`'i kısa yola (`C:\pb`, MAX_PATH kaçışı) aynala → `gradle assembleRelease` → **`../../assets/release/PEMF_Vet_Mobil.apk`** |
| `build_installer.ps1` | **Inno offline installer** (PyInstaller onedir + Inno Setup); `-Mode device\|server`; sürümü `../version/VERSION`/`../version/versions.json`'dan senkronlar |
| `sync_versions.ps1` | **`../version/versions.json` (tek-kaynak)** değerlerini hedef dosyalara (`frontend/ui\app.json` vb.) yazar; `build_apk.ps1`/`build_installer.ps1` otomatik çağırır; PS 5.1 için ASCII-only |
| `PEMF_Backend_onedir.spec` | PyInstaller **onedir** spec (birincil) — mosquitto, cloudflared, web arayüzü (`frontend/ui/dist`), `infra/deploy/` env, ai_models gömer |
| `PEMF_Backend_Setup.iss` | Inno Setup scripti → `PEMFBackendSetup_device_vX.exe` (DiskSpanning `.bin` dilimleri); `[Run]`'da `setup_services.ps1` çağırır |
| `make_model_zip.py` | Profil model paketlerini üretir → **`home.zip`/`vet.zip`/`research.zip`** (manifest `models`/`profiles`); `inference_cat_organ` çekirdek modelinin hangi zip'te olduğunu kilitler. **ODAK** alan tablosu + KNN modelleri (`backend/ai/src/pemf_ai/focus/data/` adları; 2.4.2'den kalibrasyon başına set de — `_ODAK_R1D_SETI`) **research** (tamamı) ve **vet** (kedi modelleri) paketlerine girer — paketsiz kurulumda ODAK sürmez. Her profil kendi ekranının bütün modellerini taşır; ortak dosya birden çok pakette aynı yolda durur (Y791, kapı `../../backend/ai/tests/test_Y791_each_profile_screen_modules_weights_in_own_package.py`) |
| `compile_pyd.py` | Kaynak koruması — `.py → .pyd` **NATIVE (Cython) derleme**; kaynağı geri-alınamaz biçimde yok eder |
| `encrypt_sources.py` + `source_crypto.py` | Kaynak koruması — build çıktısındaki `.py`'leri şifreler (`.pyenc`); çözücü `../../backend/server/src/pemf_backend/security/source_crypto.py`'de durur (frozen EXE'ye bundle edilen o) |
| `make_cloud_provision.py` | E-stop **bulut aynası** sır provizyonu → `../../data/cloud_mqtt_provision.json` (git-dışı; varsa spec'e gömülür — ⚠️sahip kararı) |
| `secrets_backup.py` | Makine-özel sırların taşınabilir yedeği → tek `.pemfsec` arşivi (⚠️PAROLASIZ base64, sahip kararı 2026-08-19); yeni makinede `restore` |
| `hook-paho.mqtt.py` | PyInstaller hook — tüm `paho.mqtt` alt-modül/verisini dahil eder |
| `myenv-requirements.txt` | Gömülü Python build ortamının **pinli pip kilidi** (kurtarma için; myenv/sistem Python silindi) |
| `Output/` | **Inno installer çıktısı** (derlemede oluşur, git-dışı) — `PEMFBackendSetup_<mod>_v<sürüm>.exe` + `-1.bin`/`-2.bin` DiskSpanning dilimleri (`PEMF_Backend_Setup.iss` `OutputBaseFilename`) |
| `tools/Autologon64.exe` | Sysinternals Autologon (klinik mini-PC gözetimsiz oturum yardımcısı) |

## ⚠️ Dikkat
- **`build-launcher.bat` YOKtur** — launcher `npx @tauri-apps/cli build` ile derlenir (bkz. [`../../launcher/README.md`](../../launcher/README.md)).
- Sürüm elle değil `../version/versions.json`'dan; önce onu değiştir, sonra build al (`sync_versions.ps1` propagasyon yapar).

---
İlgili: [docs/BUILD.md (ana rehber)](../../docs/BUILD.md) · [tools/](../README.md) · [backend/server/scripts/](../../backend/server/scripts/README.md) · PEMF_BUILD/ · [assets/release/](../../assets/release/README.md)

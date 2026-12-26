# build_tools/ — Derleme Reçeteleri (spec / iss / ps1 / lock)

Tüm build tarifleri. **Tam adım-adım rehber kökte: [`../BUILD.md`](../BUILD.md)** — burası dosya-referansıdır.

## Dosyalar
| Dosya | Görev |
|---|---|
| `make_base_zip.py` | Frozen backend'i (`../PEMF_BUILD/dist/PEMF_Backend`) → **`../pemf-app-packages/base-app.zip` + `base-deps.zip`** (katmanlı) paketler (ZIP_STORED, `_internal/ai_models` HARİÇ — çekirdek `cat_organ` deps'te —, setup/hotspot/teardown scriptleri app'e eklenir); `.tmp`'de doğrular, yalnız PASS'te yerine koyar, `APPZIP_*`/`DEPSZIP_*` basar. Tek-parça yalnız `--monolith` ile (1.9.48'den beri YAYINLANMAZ) |
| `build_apk.ps1` | Android release APK — `apps/ui\`'i kısa yola (`C:\pb`, MAX_PATH kaçışı) aynala → `gradle assembleRelease` → **`../release_assets/PEMF_Vet_Mobil.apk`** |
| `build_installer.ps1` | **Inno offline installer** (PyInstaller onedir + Inno Setup); `-Mode device\|server`; sürümü `../VERSION`/`../versions.json`'dan senkronlar |
| `sync_versions.ps1` | **`../versions.json` (tek-kaynak)** değerlerini hedef dosyalara (`apps/ui\app.json` vb.) yazar; `build_apk.ps1`/`build_installer.ps1` otomatik çağırır; PS 5.1 için ASCII-only |
| `PEMF_Backend_onedir.spec` | PyInstaller **onedir** spec (birincil) — mosquitto, cloudflared, web `frontend/dist`, `infra/deploy/` env, ai_models gömer |
| `PEMF_Backend_Setup.iss` | Inno Setup scripti → `PEMFBackendSetup_device_vX.exe` (DiskSpanning `.bin` dilimleri); `[Run]`'da `setup_services.ps1` çağırır |
| `make_model_zip.py` | Profil model paketlerini üretir → **`home.zip`/`vet.zip`/`research.zip`** (manifest `models`/`profiles`); `inference_cat_organ` çekirdek modelinin hangi zip'te olduğunu kilitler. **ODAK** alan tablosu + KNN modelleri (`ai_hub/odak/veri/` adları; 2.4.2'den kalibrasyon başına set de — `_ODAK_R1D_SETI`) **vet + research** paketlerine girer — paketsiz kurulumda ODAK sürmez |
| `compile_pyd.py` | Kaynak koruması — `.py → .pyd` **NATIVE (Cython) derleme**; kaynağı geri-alınamaz biçimde yok eder |
| `encrypt_sources.py` + `source_crypto.py` | Kaynak koruması — build çıktısındaki `.py`'leri şifreler (`.pyenc`); çözücü `../apps/backend/utils/source_crypto.py`'de durur (frozen EXE'ye bundle edilen o) |
| `make_cloud_provision.py` | E-stop **bulut aynası** sır provizyonu → `../data/cloud_mqtt_provision.json` (git-dışı; varsa spec'e gömülür — ⚠️sahip kararı) |
| `secrets_backup.py` | Makine-özel sırların taşınabilir yedeği → tek `.pemfsec` arşivi (⚠️PAROLASIZ base64, sahip kararı 2026-08-19); yeni makinede `restore` |
| `hook-paho.mqtt.py` | PyInstaller hook — tüm `paho.mqtt` alt-modül/verisini dahil eder |
| `myenv-requirements.txt` | Gömülü Python build ortamının **pinli pip kilidi** (kurtarma için; myenv/sistem Python silindi) |
| `Output/` | **Inno installer çıktısı** (derlemede oluşur, git-dışı) — `PEMFBackendSetup_<mod>_v<sürüm>.exe` + `-1.bin`/`-2.bin` DiskSpanning dilimleri (`PEMF_Backend_Setup.iss` `OutputBaseFilename`) |
| `tools/Autologon64.exe` | Sysinternals Autologon (klinik mini-PC gözetimsiz oturum yardımcısı) |

## ⚠️ Dikkat
- **`build-launcher.bat` YOKtur** — launcher `npx @tauri-apps/cli build` ile derlenir (bkz. [`../launcher/README.md`](../launcher/README.md)).
- Sürüm elle değil `../versions.json`'dan; önce onu değiştir, sonra build al (`sync_versions.ps1` propagasyon yapar).

---
İlgili: [BUILD.md (ana rehber)](../BUILD.md) · [scripts/](../scripts/README.md) · PEMF_BUILD/ · [pemf-app-packages/](../pemf-app-packages/README.md)

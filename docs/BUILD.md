# PEMF Vet — Build Rehberi

Tüm build zinciri **`guii` içinde tek yerde**: kaynaklar + scriptler + build çıktıları + paketler.
`guii` klasörünü taşırsan/zip'lersen her şey birlikte gelir. (Tek istisna: APK için geçici kısa-dizin
scratch — aşağıda "MAX_PATH" bölümü.)

> **TEK KAYNAK `tools/version/versions.json`** — güncel sürümler için **oraya** bakın; bu belgeye sürüm yazmayın.
> (Buraya elle yazılan anlık görüntü 2026-08-06'da donmuştu: `1.9.5 / 2.3.3 / 1.9.9` yazarken gerçek
> sürümler `1.9.16 / 2.3.17 / 1.9.31`ti. Belge okuyanı yanılttığı için kaldırıldı.)
> Sürüm değiştirmek için `versions.json`u düzenleyip `.\tools\build\sync_versions.ps1` çalıştırın;
> hedef dosyaları (`tools/version/VERSION`, `frontend/ui/app.json`, `launcher/app/tauri.conf.json`) o yazar — build
> scriptleri de başlarken otomatik çağırır.

**Depo yerleşimi (2026-08-18, tek depo):** mobil/web istemci `frontend/ui/`, ödeme sitesi `frontend/web/`
artık **bu deponun içinde**; ayrı `pemf-frontend` / `frontend/web` depoları arşivlendi.
CI yapılandırması **yalnız kök `.github/`** altında durur — GitHub alt dizindeki workflow'ları
okumaz, orada bırakılan bir dosya sessizce hiç koşmaz (`tools/ci/tests/test_ci_workflow_gate.py` bunu kilitler).
Yayın varlıkları hâlâ **`pemf-update`** deposuna yüklenir (istemciye derlenmiş sabitler orayı gösterir).

---

## Hızlı özet

| # | Hedef | Komut (guii kökünden) | Çıktı |
|---|-------|------------------------|-------|
| 1 | **Backend** (frozen EXE) | `.\tools\build\build_backend_exe.ps1` | `PEMF_BUILD\dist\PEMF_Backend\PEMF_Backend.exe` |
| 2 | **Katmanlı runtime** (base-app + base-deps) | `python tools\build\make_base_zip.py` | `assets\release\base-app.zip` + `base-deps.zip` (+ sha/size) |
| 3 | **Installer** (launcher/Tauri) | `cd launcher\app; npx @tauri-apps/cli build` | `launcher\target\release\bundle\nsis\PEMF Vet Client_<sürüm>_x64-setup.exe` |
| 3b | **Installer** (Inno offline) | `.\tools\build\build_installer.ps1 [-Mode device\|server]` | Inno Setup .exe (her şeyi bundle) |
| 4 | **Web frontend** | `cd frontend/ui; npm run export:web` | `frontend\ui\dist` (+ kurulu runtime'a kopya) |
| 5 | **Android APK** | `.\tools\build\build_apk.ps1` | `assets\release\PEMF_Vet_Mobil.apk` |

> Tüm PowerShell komutları **guii kök dizininden** çalıştırılır. Scriptler kendi konumlarından
> `guii` kökünü bulur; hard-code `C:\` yol yoktur (APK scratch hariç, o da otomatik).

---

> **Akış mı arıyorsunuz (ne, hangi sırayla)?** → **[`docs/CLEAN-MACHINE.md`](CLEAN-MACHINE.md)**
> temiz makinede klinik-kurulum (Yol A) ve build/yayın (Yol B) adımlarını sıralı verir.
> Bu dosya (BUILD.md) başvurudur: her adımın nedeni + tuzakları.

## 0. Sıfır Makine Kurulumu

İki betik, iki ayrı iş:

| Betik | Ne kurar |
|---|---|
| `tools/dev/setup.ps1` | Python + kilitli paketler, npm, modeller, git kancaları. Sürümler ve SHA-256 depodan; internetsiz de çalışır (`-Kaynak <dizin> -Cevrimdisi`). Denetim: `-SadeceDogrula` |
| `tools/dev/bootstrap.ps1` | Derleyiciler ve araçlar: Node, Git, gh, JDK, Inno, Rust, MSVC, Android |

Kurulumdan sonra `.\tools\dev\test.ps1 -Tam` CI ile aynı bayraklarla bütün testleri koşar.

### 0a. Araç zinciri — `tools/dev/bootstrap.ps1`

**Boş bir Windows laptopta** (hiçbir toolchain yokken) tüm build+publish araç zincirini tek komutla kurar.
Bu embeddable-python klasörünü kopyala, sonra **guii kökünden**:

```powershell
.\tools\dev\bootstrap.ps1                 # her şeyi kur (idempotent — tekrar çalıştırılabilir)
.\tools\dev\bootstrap.ps1 -SkipAndroid    # APK toolchain'i (NDK ~1GB) atla → backend+launcher+installer yeter
.\tools\dev\bootstrap.ps1 -SkipMsvc       # MSVC zaten kuruluysa atla
.\tools\dev\bootstrap.ps1 -VerifyOnly     # hiçbir şey kurma, sadece durum tablosu ver
```

- **Kurar:** Node.js (LTS), Git, GitHub CLI, JDK 17, Inno Setup 6, Rust (+`cargo-tauri`), MSVC C++ Build Tools, Android `cmdline-tools` + **NDK `27.1.12297006`** + **CMake `3.22.1`**.
- **Kurmaz:** Python — **embedded** klasörde self-contained (kök `python.exe` + `python311.zip` + tüm build-deps **pinli**). ⚠️ myenv + sistem Python **KALDIRILDI** (2026-08-01 konsolidasyon); build artık embedded'ı kullanır, sistem Python GEREKMEZ. Kilit dosya: `tools\build\myenv-requirements.txt`. Deps eksik/bozuksa geri-kur: `.\python.exe -m pip install --no-deps -r guii\tools\build\myenv-requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu` (zeroconf dahil: 0.149.16'nın cp310 win_amd64 tekerleği VAR — 2026-10-22 YH D2'de `--no-deps --only-binary :all:` ile kuruldu; eski "tekerlek yok, 0.148 kalır" notu geçersizdi ve sahaya CVE düzeltmesiz mDNS yığını gidiyordu). Kilit, `tools/python/pins/requirements.txt` ve kurulu sürümün aynılığını `tools/build/tests/test_YH_D2_dependency_pins_same_as_installed.py` korur. Kilit sevk edilen paketin TAMAMINI kapsar (D3.41 — 10-25'e dek 12 sevk dağıtımı eksikti): `tools/ci/lock_check.py` derleme betiğinde PyInstaller'dan önce `--ortam`, sonra `--sevk` koşar, fark → DUR. `opencv-contrib-python` 4.9.0.80 bayat ikiz meta veridir: kilitte gerekçeli istisna (kilitten KURULMAZ — cv2'yi 4.9'a düşürür; `pip uninstall` YAPMA — paylaşılan cv2\ dosyalarını siler).
- **Taşınmaz:** `gh`/Vercel **oturumu** makineye özeldir → her makinede bir kez `gh auth login` (bootstrap sonunda hatırlatır).
- **Gerekir:** yönetici PowerShell (MSVC + winget için) + internet (crates.io / npm / Android CDN indirmeleri).

> **İki taşınabilirlik ayrımı — karıştırma:**
> **(a) Runtime** — frozen EXE / offline installer Python KURULU OLMADAN her makinede çalışır (✅ zaten öyle; klinik laptopuna kurulan bu).
> **(b) Build** — bu klasör *kaynağı + AI modelini + Python env'i + npm cache'i* taşır, ama derleme **araçlarını** (Node/Rust/MSVC/JDK/Android/Inno/gh) taşımaz. `bootstrap.ps1` o boşluğu doldurur → **klasör + bootstrap + internet = herhangi bir laptopta build+publish.**

### 0b. `git clone`'dan gelen makinede — `tools\release\restore_assets.ps1`

Yukarıdaki (b) maddesi **klasörü kopyalayarak** taşımayı anlatır. **Git'ten** gelindiğinde bir
parça eksiktir: AI model ağırlıkları.

⚠️ **Neden git'te yoklar (ölçüldü 2026-08-26):** `assets/models/ai_models` ~3.940 MB ve içinde
100 MiB'ı aşan altı dosya var (`ginoro_CpnResNeXt101UNet-…pt` tek başına 872 MiB, `v22_kmc_classictrio_kmc` .onnx/.pt ~857 MiB). GitHub tek
dosyada 100 MiB'ı **sert** reddediyor; Git LFS ise **ücretli** (public depo muafiyeti LFS'e
geçmiyor). Bu yüzden bölünme şöyle:

| Nerede | Ne |
|---|---|
| **git** | kaynak kod + yayınlanmış hiçbir pakette kopyası **olmayan** 8 küçük model (6 MB) |
| **Releases** | büyük ağırlıklar — `home.zip` / `vet.zip` / `research.zip` **+ `research-2.zip`** (FAZ 4.5, launcher 1.9.39): iki büyük `.pt` (renal ~858 MB + scratch CPN ~872 MB) 2 GiB tek-asset sınırı gereği ana zip'e sığmaz, **ayrı parça zip'iyle** iner (manifest `model_parts`; eski launcher'lar alanı yok sayar, davranışları değişmez) |

`backend/ai/tests/test_backup_scope.py` bu ayrımı kilitler: yedeği olmayan bir dosya `.gitignore`'a düşerse
ya da 100 MiB üstü bir dosya git'e girerse test kırılır.

**Boş makinede sıra:**

```powershell
git clone https://github.com/mert61-python/pemf.git guii
cd guii
.\tools\dev\bootstrap.ps1                  # toolchain (Node/Rust/MSVC/JDK/Android/Inno/gh)
.\tools\dev\setup.ps1 -ModelAtla           # Python + kilitli paketler + npm + git kancaları
.\tools\release\restore_assets.ps1     # AI model ağırlıkları (Releases'ten, SHA256 doğrulamalı; model_parts parçaları dahil — D4.16)
.\tools\build\build_backend_exe.ps1  # artık derlenebilir
```

- Betik indirme adresini **manifest'ten okur**, etiketi tahmin etmez: `home.zip` bugün
  `client-app-v1.9.11`de, `vet`/`research` ise `client-app-v1.8.0`de (sha değişmeyince
  `make_manifest` eski URL'yi korur — bkz. "değişmeyen paket URL'i" kuralı).
- **SHA256 doğrulaması zorunludur ve atlanamaz:** yarım/bozuk indirme sessizce yanlış ağırlık
  kurar; bu bir tıbbi cihaz, yanlış ağırlıkla çalışan model yanlış klinik çıktı üretir.

---

## Ön koşullar (toolchain)

> Bunları elle kurmak yerine `bootstrap.ps1` (yukarıda) tek komutla halleder. Aşağıdaki tablo neyin neden gerektiğini gösterir.

| Araç | Ne için | Not |
|------|---------|-----|
| **embedded python** (klasör kökü) | Backend build + katmanlı paket | guii'nin **üstünde** `python.exe` — self-contained, tüm deps pinli (myenv/sistem Python GEREKMEZ). Override: `tools\build\build_backend_exe.ps1 -Python <path>` |
| **PyInstaller** | Backend frozen EXE | Yoksa script otomatik `pip install` eder |
| **Node.js + npm + npx** | Web export + APK + launcher | `npm ci --legacy-peer-deps` |
| **Rust + cargo** (1.97+) | Launcher (Tauri) | `npx @tauri-apps/cli` (tauri-cli 2.11.4) |
| **Android SDK + NDK 27 + JDK** | APK | `ANDROID_HOME`/SDK kurulu; CMake 3.22.1 SDK'da |
| **Inno Setup (ISCC)** | Offline installer | Sadece `build_installer.ps1` için |
| **gh CLI** (authed) | Yayınlama | `mert61-python` |
| **LongPathsEnabled=1** | Backend build | Kayıt defteri açık (238<260 için ekstra güvence) |

---

## 1. Backend — frozen EXE

```powershell
.\tools\build\build_backend_exe.ps1              # embedded python otomatik seçilir; web TAZE export edilir
.\tools\build\build_backend_exe.ps1 -SkipWeb     # web zaten güncel frontend\ui\dist'te ise (hızlı)
.\tools\build\build_backend_exe.ps1 -BuildRoot C:\PEMF_BUILD   # derin/uzun hedefte MAX_PATH kaçışı
```

- **Çıktı:** `guii\PEMF_BUILD\dist\PEMF_Backend\PEMF_Backend.exe` (+ `_internal\` = mosquitto + cloudflared + web + ai_models ~3,9GB).
- Guard: önce `check_headless_imports.py` (Qt sızıntısı KIRMIZI ise build durur).
- İzolasyon: `PYTHONNOUSERSITE=1` + `PYTHONPATH=""` (Conda/Roaming sızıntısı yok).
- **PyInstaller onedir = kendi kendine yeter** → boş Windows'ta Python KURULU OLMADAN çalışır.
- **Çıktı kökü guii içinde** (`PEMF_BUILD`); önceki `C:\PEMF_BUILD` yerine (tek-yer + taşınabilir).

**Doğrulama (temiz-makine, şart):** izole env'de farklı portta çalıştır → `/api/health` **200** olmalı.
```powershell
$env:PYTHONPATH=""; $env:PYTHONHOME=""; $env:PYTHONNOUSERSITE="1"
& .\PEMF_BUILD\dist\PEMF_Backend\PEMF_Backend.exe --port 8213
# başka pencerede:  curl http://127.0.0.1:8213/api/health   → 200
```
> ⚠️ Health endpoint'i **`/api/health`** — `/health` DEĞİL (404).

---

## 2. Katmanlı runtime paketleri (base-app.zip + base-deps.zip)

Önce **1. Backend build** yapılmış olmalı (paketler onu böler).

```powershell
python .\tools\build\make_base_zip.py
# override:      python .\tools\build\make_base_zip.py <DIST_YOLU>   (veya PEMF_DIST env)
# varsayilan YALNIZ katmanlar (D4.32): diskteki bayat tek-parca SILINIR ki yanlislikla yayinlanmasin
# tek-parca monolit (1.9.48'den beri YAYINLANMAZ; yalniz bilincli inceleme icin): --monolith
```

**KATMANLI PAKET (2026-08-08).** Eskiden tek `base.zip` (~1,32 GB) vardı ve tek satırlık bir yazı
değişikliği bile her kliniğe o boyutu indiriyordu. Ölçüldü: ~1,19 GB'ı **hiç değişmeyen**
bağımlılıklar (torch 271 MB, xgboost 137, cv2 111, llvmlite 85, ffmpeg 84, scipy 63,
mosquitto/cloudflared 60…), yalnız ~71 MB'ı bizim kodumuz. Paket ikiye ayrıldı:

| Paket | Boyut | Ne zaman değişir |
|---|---|---|
| `base-app.zip` | ~71 MB | **her sürümde** — exe + `pemf_ai` .pyd + web arayüzü + scriptler |
| `base-deps.zip` | ~1,19 GB | yalnız `requirements` değişince |

> ⚠️ **TEK SÜRÜM, TEK YAZILIM (2026-08-09 denetimi — TARİHSEL).** Tek-parça `base.zip` o tarihte yalnız `--monolith`
> ile üretiliyordu ve "normalde GEREKMEZ" deniyordu. Sonuç ölçüldü: yayındaki tek-parça paket ile
> `base-app`+`base-deps` **53 dosyada farklıydı — `PEMF_Backend.exe` dahil**. Yani eski client'lar
> (`runtimes`/`base` okur) ile yeni client'lar (`layers` okur) aynı sürüm numarası altında
> **farklı yazılım** alıyordu. Tıbbi cihazda bir arızanın hangi kodda olduğu bilinemez hale gelir.
> O gün monolit varsayılan yapıldı; 1.9.48'de (2026-09-11, sahip kararı) KALICI olarak yayından çıktı. D4.32'den
> beri `make_base_zip.py` tek-parçayı **varsayılan olarak ÜRETMEZ** (diskteki bayat kopyayı siler); `--monolith` verilirse
> aynı dosya kümesinden üretir ve `base.zip == app+deps` (yalnız `--monolith`) eşitliğini doğrulayıp uyuşmazsa DURUR.

- **Çıktı:** `guii\assets\release\base-app.zip` + `base-deps.zip` + ekranda `APPZIP_SHA/SIZE` ve
  `DEPSZIP_SHA/SIZE` (yalnız `--monolith` ile ayrıca tek-parça ve `BASEZIP_SHA/SIZE`). Zip'ler önce `.tmp`'ye yazılır,
  doğrulama `.tmp`'lerde koşar, yalnız PASS'te yerine konur (D4.31) — FAIL'de önceki paketler aynen kalır.
- **Kayıp dosya kapısı:** her dosya tam bir katmana gitmeli; script toplamı doğrular ve
  uyuşmazsa **durur** (ikisine de girmeyen bir dosya kurulumdan sessizce düşerdi).
- Katman kapıları otomatik: `katmanlar KESISMIYOR`, `exe/web/pemf_ai APP'te`, `torch DEPS'te`,
  `_app_roots.json var` + eski kontroller (mosquitto, ai_models hariç, **pemf_ai KORUMALI**).
- **`_app_roots.json`:** app paketi kendi sınırını taşır. Launcher app katmanını yenilerken
  DİSKTEKİ eski marker'ı okuyup o kökleri siler → yeni sürümde kaldırılan dosyalar (bayat `.pyd`,
  eski web bundle parçaları) diskte yaşamaz. Sınır değişirse launcher'ı elle güncellemek gerekmez.

**manifest.json güncelle:**
- `layers.<platform>.deps` ve `layers.<platform>.app` → yeni `sha256` + `size`.
- ⚠️ **TEK-PARÇA `base.zip` 1.9.48'DEN BERİ YAYINLANMIYOR** (sahip kararı; yayın 1,55 GB → 210 MB).
  manifest `runtimes` **BOŞ** bırakılır, yalnız `layers` taşınır. Sonuç: client ≤1.9.12 kurulum
  yapamaz — **BİLİNEN ve KABUL EDİLEN** durum (launcher ≥1.9.51 katmanları da sayar).
  `make_base_zip.py` tek-parçayı varsayılan olarak üretmez ve diskteki bayat kopyayı siler; `make_manifest.py`
  Windows tek-parçasını manifeste HİÇ koymaz (D4.32). Tek-parça dosyayı ASLA yükleme (YAYINLANMAZ).
- ⚠️ Manifest'i **elle düzenlemeyin** — `python tools/release/make_manifest.py` üretir. Betik artık
  `layers` + `mobile` bloklarını da taşır/üretir, `rollout` geri-çekmesini korur ve şu iki
  durumda **manifest yazmadan HATA verir**: (a) önceki manifest'te olan bir bölüm kaybolacaksa,
  (b) katmanlar yeni ama aynı platformun (linux/mac) tek-parçası eskiden taşınıyorsa; (c) yerel app katmanında
  platform ikilisi / `_app_roots.json` yoksa (D4.31).
- Doğrulama: `cargo test -p pemf-launcher-core --lib uretim_manifesti` — üretim manifestini
  gerçekten ayrıştırır; katman/url/boyut değişmezlerini ve platformda **katman YA DA tek-parça**
  ile kurulabilir bir şey olduğunu kontrol eder (`runtimes` BOŞ olabilir — monolit 1.9.48'de kaldırıldı).

> Eski **çift-base gotcha'sı** (aynı sha'yı `runtimes.win-x64` 6-boşluk **ve** `base` 4-boşluk
> girintiye yazma) `make_manifest.py` kullanıldığında kendiliğinden doğru yazılır.

---

### Bozuk bir yayını geri çekmek (rollout)

Ölçek iki AYRI karardır; ikisi de `tools/release/make_manifest.py` ile yönetilir:

```powershell
# runtime (base/app/deps) yayınını durdur:
python tools/release/make_manifest.py --dir assets/release ... --rollout 0
# CLIENT (launcher) yayınını durdur:
python tools/release/make_manifest.py --dir assets/release ... --launcher-rollout 0
```

> ⚠️ **Launcher rollout'u neden ayrı ve neden kritik (2026-08-09 denetimi):** runtime katmanlarında
> bu fren vardı ama **güncellemeyi yöneten bileşenin kendisinde yoktu** — launcher self-update'i,
> sürüm yeniyse koşulsuz, sessizce ve %100'e uygulanıyordu. Bozuk bir client yayını bir sonraki
> açılışta sahadaki **her** cihaza gider ve runtime'ın aksine **geri dönüş yolu kalmaz**: yeni
> launcher artık eskisini çalıştırmıyor. `--launcher-rollout 0` bu durumdan dönmenin TEK yoludur
> (henüz güncellememiş cihazlar durur). Yeni bir client yayınını önce `10` ile küçük bir dilime
> açıp izlemek iyi bir alışkanlıktır; cihaz dilimi kurulum kimliğinden türer, yani **kararlıdır**.
>
> ⚠️ **Otomatik geri alma (rollback) YOK:** runtime'da sağlık kapısı başarısız kurulumu eski
> sürüme döndürür, ama launcher kendini değiştirdiği için aynı şey ONUN için yapılamaz. Elimizdeki
> korumalar: deneme sayacı (sonsuz "indir-kur-geri al" döngüsünü kırar) + bu rollout anahtarı.

### Platform çıkarma / geri getirme

```powershell
python tools/release/make_manifest.py --dir assets/release ... `
  --drop-platform mac-arm64 --drop-platform linux-x64
```

> ⚠️ **SAHİP KARARI 2026-08-09 — `mac-arm64` ve `linux-x64` manifest'ten ÇIKARILDI.** Sebep
> (ölçüldü): o platformlarda `layers` yoktu → **rollout freni çalışmıyordu**, ve client
> self-update'i Windows'a özel (`"Bu platformda oto-güncelleme desteklenmiyor"`) → kurulan cihaz
> **eski sürümde kalıcı olarak kilitleniyor** ve bozuk bir yayın geri çekilemiyordu. Site zaten
> "Yakında" diyordu (donanım desteği Windows-özel), yani manifest'in paket sunması tutarsızdı.
> Client artık "bu platform için paket yok" deyip **durur** — sessizce kilitli bir cihaz kurmaktansa
> açık hata.
>
> **Geri getirmek için:** paketleri CI ile üret — ⚠️ `linux-backend.yml` / `mac-backend.yml` **Y320 ile
> (26-11) KALDIRILDI** (CI yalnız Windows ürün hattı; iş akışları git geçmişinde: `git log --diff-filter=D --
> .github/workflows/linux-backend.yml`), önce onları geri getir (eskiden `workflow_dispatch` veya `backend-linux-v*` /
> `backend-mac-v*` tag'i), **`layers` + `rollout` ekle**, sonra bu iki testi güncelle: `manifest.rs::depodaki_gercek_manifest_ayristirilir` ve
> `real_artifacts.rs::uretilen_manifest_launcher_tarafindan_okunur` — ikisi de şu an platformların
> **yokluğunu** kilitliyor ki yanlışlıkla geri sızmasın. Client self-update'i yine Windows'a özel
> kalır (mac/linux için .dmg/.deb self-update yolu yazılmadı).

## 3. Installer — Launcher (Tauri, ANA dağıtım)

Kullanıcının indirdiği ince-client (katmanlı runtime paketlerini — `base-app.zip` + `base-deps.zip` — internetten çeker).

```powershell
cd launcher\app
npx @tauri-apps/cli build          # cargo + NSIS, ~60sn (incremental)
# eşdeğer (npx sorun çıkarırsa): cargo tauri build
```

> **`MODULE_NOT_FOUND` / `requireNative` hatası alırsan — npx cache'i bozuktur, tauri değil.**
> `@tauri-apps/cli` platform binary'sini (`@tauri-apps/cli-win32-x64-msvc`) *optionalDependency*
> olarak çeker. İnternet o an kesik/throttle'lıysa npm lock'u yazar ama binary'yi indiremez ve
> **bozuk ağacı `_npx` cache'ine kalıcı olarak yazar**; sonraki her çağrı yeniden çözmeden o
> cache'i kullanır → hata sonsuza dek tekrarlar. Teşhis ve çözüm:
> ```powershell
> # Teşhis: yalnız 'cli' varsa (yanında 'cli-win32-x64-msvc' yoksa) cache bozuktur
> dir $env:LOCALAPPDATA\npm-cache\_npx\*\node_modules\@tauri-apps
> # Çözüm: bozuk girdiyi sil, npx temiz kursun
> Remove-Item -Recurse -Force $env:LOCALAPPDATA\npm-cache\_npx\81a0b12969b730e4
> npx --yes @tauri-apps/cli --version    # tauri-cli 2.11.4 yazmalı
> ```
> (Bu makinede 2026-07-31'deki ağ kesintisinde oluşmuştu; 2026-08-05'te temizlendi.)

- **Çıktı:** `launcher\target\release\bundle\nsis\PEMF Vet Client_<sürüm>_x64-setup.exe` (`<sürüm>` = `versions.json` → `launcher`).
- **Yayın için İKİ ada kopyala:** `PEMFVetClient-Setup.exe` (**self-update** bu adı okur —
  `manifest.launcher.installer_url`) **ve** `PEMFVetClient-Setup-<sürüm>.exe` (**site** bu adı
  bekler — `config.ts::windowsAsset` adı `windowsTag`ten türetir). İkisi de aynı ikili olmalı.
  ⚠️ Yalnız birini yüklemek karşı tarafı sessizce 404 yapar (2026-08-22'de yaşandı).
- ⚠️ **`withGlobalTauri: true` ŞART** (`tauri.conf.json` app bloğu). Tauri v2'de varsayılan `false` → `window.__TAURI__` enjekte edilmez → UI "Ortam algılanıyor…"da DONAR.
- ⚠️ **Launcher AYRI yayınlanır:** base-app/APK republish launcher binary'yi GÜNCELLEMEZ. Launcher kaynağı (net.rs / index.html / main.rs) değişince EXE'yi ayrıca rebuild+reupload et.
- **Doğrulama:** binary'yi çalıştır + screencap → profil-UI (home/vet/research) geliyor mu? (Runtime-test edilmezse bug kullanıcıya ulaşır.)

### Oto-güncelleme (self-update) — client kendini günceller

Client v1.9.3'ten itibaren **açılışta kendini otomatik günceller** (kullanıcı tekrar indirip kurmaz):
- Açılışta manifest çekilir; `manifest.launcher.version` çalışan sürümden yeniyse ve `installer_url` varsa →
  yeni setup **sessizce indirilir** (host-pinli) → **SHA256 doğrulanır** → `/S` sessiz kurulur (currentUser =
  UAC yok) → uygulama otomatik yeniden başlar. Yoksa/başarısızsa normal açılış sürer.
- **İnternet yoksa** manifest çekilemez → güncelleme **sessizce atlanır**, uygulama yine açılır.
- Kod: `apply_self_update` komutu (`launcher/app/src/main.rs`) + `trySelfUpdate` (boot, `ui/index.html`) +
  `LauncherInfo.installer_url/sha256/size` (`launcher/core/src/manifest.rs`).

**Yeni launcher sürümü yayınlama (versiyon-bump disiplini):**
1. `launcher/Cargo.toml` (`[workspace.package] version`) **ve** `launcher/app/tauri.conf.json` (`version`) → yeni sürüm (örn. `1.9.4`). İKİSİ AYNI olmalı.
2. Launcher'ı derle (yukarıdaki `npx @tauri-apps/cli build`) → `PEMF Vet Client_<sürüm>_x64-setup.exe`.
3. `PEMFVetClient-Setup.exe` **ve** `PEMFVetClient-Setup-<sürüm>.exe` adlarına kopyala +
   `gh release upload launcher-v<sürüm>` (yeni tag). ⚠️ İkisi de gerekir: ilkini self-update,
   ikincisini site indirir.
4. **`assets/release/manifest.json` → `launcher` alanını güncelle:**
   ```json
   "launcher": {
     "version": "1.9.4",
     "url": "https://pemf-vet-web.vercel.app/",
     "installer_url": "https://github.com/mert61-python/pemf-update/releases/download/launcher-v1.9.4/PEMFVetClient-Setup.exe",
     "sha256": "<setup exe'nin sha256'sı>",
     "size": <setup exe boyutu>
   }
   ```
   sha256/size = yayınlanan setup exe'nin değerleri (`Get-FileHash`, `(Get-Item).Length`).
5. Manifest'i yayınla (`gh release upload client-app-v1.8.0 --clobber ... manifest.json`).
6. **Web sitesi (yeni kullanıcılar da alsın):** `frontend/web/src/config.ts` → `DOWNLOAD_HOST.windowsTag` yeni tag'e + `CLIENT.version` + `releaseDate`; sonra **push yeter** — Vercel projesi GitHub deposuna BAĞLI, `production-hardening`'e push üretim deploy'unu kendisi tetikliyor (2026-08-18'de ölçüldü: push → 17 sn'de Ready). CLI yalnız bağlantı kopmuşsa gerekir: `cd frontend/web; npx vercel --prod --yes`. ⚠️ **`windowsTag` AYRI** (self-update Windows-only) → `launcherTag`'i (mac/linux/android ortak) DEĞİŞTİRME, yoksa onlar 404.
> ⚠️ **Bootstrapping:** oto-güncelleme kodu OLMAYAN eski client'lar (≤1.9.2) kendini güncelleyemez → bir kez ELLE 1.9.3+'a geçmeli (site indirmesi). 1.9.3'ten sonra tüm güncellemeler otomatik.
> ⚠️ `installer_url` YOKSA (yalnız version/url) client sadece "yeni sürüm var" bildirir (otomatik kurmaz) — geriye uyumlu.

## 3b. Installer — Inno offline (alternatif, her şeyi bundle)

```powershell
.\tools\build\build_installer.ps1                # device (varsayılan)
.\tools\build\build_installer.ps1 -Mode server   # server profili
```
- PyInstaller (onedir) + Inno Setup (`tools\build\PEMF_Backend_Setup.iss`). Sürümü `tools\version\VERSION`'dan senkronlar.
- İnternetsiz tam kurulum (backend + web + ai_models gömülü). Launcher'ın aksine indirme yapmaz.

---

## 4. Web frontend (backend'in localhost:8000'de sunduğu React UI)

```powershell
cd frontend/ui
npm run export:web                 # boş önbellekle expo export + postexport → frontend/ui\dist
```
PyInstaller spec'i ve kaynaktan koşan backend doğrudan `frontend\ui\dist`'i okur (kök `frontend\dist` aynası C6'da kalktı, 2026-12-26).
Kurulu uygulamada denemek için çıktıyı **mirror**'la (robocopy /MIR):
- kurulu `runtime\PEMF_Backend\_internal\frontend\dist` (backend buradan StaticFiles ile sunar → EXE rebuild GEREKMEZ, sadece hard-refresh).

> `build_backend_exe.ps1` (-SkipWeb'siz) bu export'u zaten çalıştırır; ayrı web-deploy için yukarıdaki komut.

---

## 5. Android APK

```powershell
.\tools\build\build_apk.ps1                  # guii\pf → C:\pb aynala + assembleRelease + APK'yı geri getir
.\tools\build\build_apk.ps1 -Clean           # scratch'i sıfırdan (tam yeniden kopyala)
.\tools\build\build_apk.ps1 -RemoveScratch   # build sonrası C:\pb'yi sil (C: temiz; sonraki build yavaş)
.\tools\build\build_apk.ps1 -ShortDir C:\x   # farklı kısa kök
```

- **Çıktı:** `guii\assets\release\PEMF_Vet_Mobil.apk`.
- **NEDEN kısa-dizin (MAX_PATH):** Android CMake/ninja, obje dosyası yoluna **kaynak yolunun tamamını gömer** → yol ~2 katına çıkar. ninja `Stat()` **ANSI Win32 API** → 260 sınırını `LongPathsEnabled` açık olsa bile **aşamaz**. guii derin (58 char) → `:app:buildCMakeRelWithDebInfo` (safe-area-context codegen) patlar. **Çözüm:** kaynağı kısa köke (`C:\pb`, 5 char) aynala, orada derle.
- Script `.cxx / .gradle / .transforms`'u kopyadan **hariç tutar** (hız + kısa-kökte TAZE CMake config = kısa obje yolları). node_modules'ün ön-derlenmiş `build` JS'i KORUNUR.
- **KAYNAK guii'de kalır**; `C:\pb` yalnızca geçici build-scratch (varsayılan korunur → hızlı incremental; `-RemoveScratch` ile temizlenir).
- ⚠️ `gradlew clean` YAPMA (rnasyncstorage codegen bozulur). Script zaten clean yapmaz.

---

## 6. Yayınlama (GitHub Releases + Vercel)

> **Sürüm numarası (Y370, 01-12):** her yayının TEK numarası olur; o yayında DEĞİŞEN bileşen (app / başlatıcı / telefon) bu numarayı alır, değişmeyen eski numarasında kalır (2.4.0'da üçü eşitlendi).

```powershell
# 0) Kapilar + manifest — TEK betik. Once kapilar YAN YANA kosar; biri bile GECMEZSE manifest YAZILMAZ (atlama anahtari YOK):
#    yerel suit (yalniz bu bilgisayarin kosabildigi testler) · GitHub'in TAM kosusu (Y877) · mutasyon · lisans · cevrimdisi paket.
#    Tam Python suiti burada KOSMAZ: aday ucun GitHub TAM kosusu (tests.yml, kip=tam) ve gerekli isler YESIL olmali. Aday uc =
#    HEAD; HEAD'in farki yalniz manifest / CHANGELOG ise atasi (`tools/ci/ci_contract.json` `yayin_kimligi`). Yesil degilse betik
#    ne yapilacagini yazar. TAM kosuyu elle baslatma: gh workflow run tests.yml --ref <dal> -f kip=tam
#    Sonra manifest'i URET (surum-basina etiketle): sha DEGISMEYEN paketlerin URL'si korunur ve "URL KORUNDU" satiriyla
#    bildirilir → onlar YENIDEN YUKLENMEZ (eski etiketlerinde durur). make_manifest.py dogrudan cagrilirsa da GitHub'i kendisi sorar.
#    ⚠️ Calisma agaci TEMIZ olmali: CHANGELOG'a `buildId` satiri manifestten SONRA yazilir, ikisi AYNI commit'te atilir. Manifest
#    yeniden uretilecekse once eldeki manifest farki commit'lenir ya da geri alinir.
#    ⚠️ `-ManifestArgs:` iki noktali yazilir (deger `--` ile basliyor). Aday dal baska adla itildiyse degere `--dal,<dal>` eklenir.
#    Elle seri yerel suit: prerelease_suite.ps1 -Isci 0.
pwsh -File tools\release\layered_release_prep.ps1 -ManifestArgs:"--dir,assets/release,--version,<sürüm>,--tag,client-app-v<sürüm>,--repo,mert61-python/pemf-update"
# 1) ONCE paketler → client-app-v<sürüm> ETIKETI  (siradan surumde YALNIZ base-app.zip degisir)
#    ⚠️ 2. TUR DENETIMI [3.4] (2026-08-20): burasi eskiden SABIT client-app-v1.8.0 diyordu —
#    1.9.16'dan beri paket URL'leri SURUM-BASINA etikete yazilir; v1.8.0'a yuklenen paket
#    manifest'in isaret ettigi adreste OLMAZ → sahadaki her guncelleme + taze kurulum 404 alir
#    (net.rs 404'u deterministik sayar, TEKRAR DENEMEZ). Sabit olan YALNIZ manifest'in adresi
#    (asagida adim 2). Kilit: tools/build/tests/test_release_runbook_tag.py
gh release create client-app-v<sürüm> -R mert61-python/pemf-update --title "PEMF app <sürüm>" --notes "..."
gh release upload client-app-v<sürüm> -R mert61-python/pemf-update assets\release\base-app.zip
#    (bagimliliklar degistiyse ayrica:)  ... assets\release\base-deps.zip
#    make_manifest ciktisiyla KARSILASTIR: hangi paketin URL'si hangi etiketi gosteriyorsa dosya
#    ORADA olmali; "URL KORUNDU" denenler zaten eski etiketinde duruyor, dokunma.
#    dogrulama: gh release view client-app-v<sürüm> -R mert61-python/pemf-update --json assets
# 2) paketler YUKLENDIKTEN ve DOGRULANDIKTAN SONRA manifest → SABIT adres client-app-v1.8.0
#    (launcher manifesti HEP buradan okur; sabit olan budur, paketler DEGIL) ← SIRA ONEMLI (asagi bak)
gh release upload client-app-v1.8.0 -R mert61-python/pemf-update --clobber assets\release\manifest.json
# 3) launcher setup + APK                 → launcher-v<surum>
#    ⚠️ HER VARLIK IKI ADLA YUKLENIR — ikisi FARKLI tuketici icindir:
#      · SURUMSUZ ad  -> makine okur:   manifest.launcher.installer_url (self-update) + mobile.android.url (OTA)
#      · SURUMLU  ad  -> SITE okur:     config.ts adi ETIKETTEN/SURUMDEN turetir (windowsAsset/androidAsset)
#    Yalniz surumsuzu yuklemek indirme butonunu SESSIZCE 404 yapar. 2026-08-22'de once APK'da,
#    sonra EXE'de (1.9.34) TAM BU OLDU. Kilit: frontend/web/tests/test_site_download_asset_produced.py (uretim)
#    + adim 5 (yukleme). Silme YOK, yalniz ek ad -> --clobber GEREKMEZ.
# ⚠️ SURUMSUZ Setup.exe de assets\release\'ten (TAZE) alinir — APK ile SIMETRIK (denetim 2026-08-24, C7):
#    depo KOKUNDEKI PEMFVetClient-Setup.exe gitignore'lu ve BAYAT (hicbir build tazelemiyor); kokten
#    yuklenirse ayni etikete eski launcher gider ve manifest sha taze kopyadan alininca saha
#    self-update'i fail-closed 404 duser. Kilit: tools/build/tests/test_release_runbook_tag.py (C7 kapisi).
gh release create launcher-v1.9.13 -R mert61-python/pemf-update --title "PEMF Vet Client 1.9.13" --notes "..." assets\release\PEMFVetClient-Setup.exe assets\release\PEMF_Vet_Mobil.apk
gh release upload launcher-v1.9.13 -R mert61-python/pemf-update assets\release\PEMFVetClient-Setup-1.9.13.exe assets\release\PEMF_Vet_Mobil-2.3.22.apk
# 3b) APK YUKLENDIKTEN SONRA manifest'in mobil blogunu tazele ve manifest'i YENIDEN yukle.
#    ⚠️ make_manifest `mobile` blogunu URETMEZ, onceki manifest'ten TASIR (CARRY_ONLY) — yani
#    elle guncellenmezse OTA sessizce ONCEKI versionCode'da DONAR. Manifest'in kendi notu da
#    sirayi sart kosuyor: "APK'yi yukledikten SONRA burayi guncelleyin; ters sirada 404".
#    Alanlar: mobile.android.version / versionCode / url / sha256 / size  (versionCode frontend/ui/app.json
#    ile AYNI olmali; kucuk/esit birakmak guncellemeyi sessizce kapatir).
gh release upload client-app-v1.8.0 -R mert61-python/pemf-update --clobber assets\release\manifest.json
# 4b) HESAP SAYFALARI (sifre sifirlama / e-posta onayi) — GitHub Pages, SAHIBIN ELLE kopyasi (betik / is akisi YOK):
#    frontend/ui/auth-pages'teki ÜÇ DOSYA BİRLİKTE kopyalanir: reset.html · verified.html · i18n_catalog.js
#    (HTML'de metin YOK — katalog eksikse sayfa metinsiz acilir). Kapi: frontend/ui/tests/test_YH_B5_auth_page_deploy.py
# 4) web sitesi (indirme sayfasi)
#    ⚠️ SIRA: site EN SON. config.ts surumleri (windowsTag/androidVersion) yayindaki dosya
#    adlarini belirler; varliklar yuklenmeden deploy edilirse butonlar 404 verir.
cd frontend/web; git push                        # Vercel GitHub'a BAGLI -> push = uretim deploy
#   (dogrulama: npx vercel ls  ->  en ustteki Production kaydi 'Ready' olmali)
#   ⚠️ ESKI NOT DUZELTILDI (2026-08-18): burada 'git-remote YOK -> CLI sart' yaziyordu.
#      Remote eklendi ve Vercel'e baglandi; CLI ile ikinci bir deploy acmak gereksiz.
# 5) INDIRME DOGRULAMASI — yayin BU ADIM YESIL OLMADAN bitmis SAYILMAZ.
#    Sitenin URETTIGI her indirme adresine gercekten bakar (yerel testler yalniz "uretildi mi"
#    diye sorar; 1.9.34 arizasinda dosya URETILMIS ama YUKLENMEMISTI).
..\python.exe tools\release\site_download_check.py    # cikis 0 = tum butonlar canli
```

> ⚠️ **SIRA: paketler ÖNCE, manifest SONRA.** Manifest yeni sha'yı ilan ettiği anda tüm client'lar
> onu indirmeye çalışır. Paket henüz yüklenmemişse client 404 alır. Ters sırada yayınlama,
> yükleme süresi boyunca (1,2 GB ≈ 20 dk) sahadaki her client'ı kırar.

> **Client'lar güncellemeyi KENDİ alır (≥1.9.12).** Açılışta manifest'i diskteki
> `installed_packages.json` ile karşılaştırır; farklı olanı indirir. "Onar" gerekmez.
> Seans sürerken ertelenir. Yani yayın = dağıtım.

### Güncelleme davranışı (≥1.9.14)

| Aşama | Ne olur |
|---|---|
| Açılış, paketler İNMEMİŞ | **Arka planda** iner, ekran ele geçirilmez; kullanıcı hemen "Başlat"a basabilir |
| Açılış, paketler HAZIR | Kurulum yapılır (yalnız açma, saniyeler) |
| Kurulum | Yeni ağaç `runtime.new`'de hazırlanır → **atomik takas** → `runtime.old` yedekte bekler |
| Sağlık kapısı | Backend başlatılır (`start_and_wait` `/api/health` bekler). **Açılırsa** yedek silinir ve sha kaydedilir; **açılmazsa** eski sürüme dönülür |
| Seans sürüyorsa | Hiçbir dosyaya dokunulmaz, güncelleme ertelenir |

⚠️ **sha kaydı sağlık kapısından SONRA yazılır.** Çalışmayan bir sürüm asla "kurulu"
işaretlenmez — yoksa bir sonraki açılış onu güncel sanıp düzeltmeye çalışmazdı.

### 🔴 GERİ ÇEKME ANAHTARI (bozuk yayını durdurma)

Güncelleme otomatik uygulandığı için bozuk bir yayın bir sonraki açılışta **sahadaki her cihaza**
gider. Freni `manifest.json` → `layers.<platform>.rollout` (0-100):

```powershell
# 1) DURDUR: manifest'te rollout: 0 yap, sonra YALNIZ manifest'i yeniden yükle
gh release upload client-app-v1.8.0 -R mert61-python/pemf-update --clobber assets\release\manifest.json
# 2) Düzeltilmiş paketi yayınla, sonra kademeli aç: 10 → 50 → 100 (her adımda manifest'i yükle)
```

- `rollout: 0` → **henüz güncellememiş hiçbir cihaz almaz** (güncellemiş olanlar geri alınmaz;
  gerekirse `layers`'ı eski sha'lara geri çevirin — o zaman "yeni sürüm" olarak eskiye dönerler).
- Cihaz dilimi `install_id.txt`'ten türer → **kararlıdır**; yüzde artınca sıra sırayla gelir,
  cihazlar dilimler arasında zıplamaz.

> ⚠️⚠️ **`--clobber` KESME TUZAĞI:** `--clobber` önce eski asset'i SİLER, sonra yenisini yükler. Büyük dosya (base-deps.zip ~1,4 GB) yüklenirken süreci kesersen **asset TAMAMEN EKSİK kalır** → manifest sha'ya işaret eder ama dosya yok → **taze Windows kurulumları BOZUK**. Büyük `--clobber` yüklemesini **asla yarıda kesme**; kesersen bittikten sonra `gh release view --json assets` ile varlığını + boyutunu DOĞRULA.

---

## MAX_PATH özeti (260 karakter)

| Build | guii'den doğrudan? | Neden |
|-------|--------------------|-------|
| Backend / katmanlı paket / Installer | ✅ **Evet** | En uzun yol 238<260 + LongPathsEnabled=1 |
| **APK** | ❌ **Hayır → kısa-dizin** | ninja/CMake ANSI 260; LongPaths işe yaramaz. `build_apk.ps1` otomatik çözer |

---

## Klasör haritası (build ile ilgili)

```
guii\
├─ docs\BUILD.md               # bu dosya
├─ pyproject.toml              # Python yapılandırması (test kökleri, import yolları, lint, tip, kapsam)
├─ tools\version\versions.json # ⭐ TÜM sürümlerin TEK KAYNAĞI; yanındaki VERSION (app/backend) ve frontend_version.json ondan yazılır
├─ tools\dev\setup.ps1 · test.ps1 # geliştirici ortamını kurar · bütün testleri koşar
├─ backend\server\src\         # sunucu paketi pemf_backend (EXE'nin kaynağı)
├─ backend\ai\src\             # yapay zekâ paketi pemf_ai (pakette .pyd)
├─ backend\server\scripts\     # ürün betikleri (servis kurulumu / hotspot / kaldırma; pakette scripts\)
├─ tools\release\              # manifest, yayın, yayın kapıları (yerel süit, GitHub, mutasyon), çevrimdışı paket
├─ tools\python\               # gömülü Python sürümü; lock\ = özetli kilitler (setup.ps1 kurar), pins\ = elle yazılan sürüm listeleri
├─ tools\build\
│  ├─ build_backend_exe.ps1    # (1) frozen backend → PEMF_BUILD
│  ├─ check_headless_imports.py# guard (Qt sızıntısı)
│  ├─ make_base_zip.py         # (2) katmanlı paket (base-app + base-deps) paketleyici
│  ├─ embedded_values_gate.py  # guard (çıktıya gömülen sürüm / app.json / sunucu adresi kaynakla aynı mı)
│  ├─ build_installer.ps1      # (3b) Inno offline installer
│  ├─ PEMF_Backend_Setup.iss   # Inno script
│  ├─ build_apk.ps1            # (5) APK (kısa-dizin otomasyonu)
│  └─ PEMF_Backend_onedir.spec # PyInstaller spec
├─ launcher\app\               # (3) Tauri client (installer) kaynağı
├─ frontend\ui\                # mobil + web React (Expo) kaynağı; dist\ = (4) web export çıktısı
├─ frontend\web\               # tanıtım / indirme sitesi (Vite)
├─ frontend\dema-simulator\    # Simülasyon sekmesi: PEMF / DEMA Studio + uyarlama (Vite; paket içi yeri dema-simulator\dist, APP katmanı)
├─ infra\deploy\               # kurulum profilleri (pakette _internal\deploy)
├─ PEMF_BUILD\dist\PEMF_Backend# (1) frozen backend çıktısı (katmanlı paket kaynağı)
├─ assets\release\            # base-app.zip + base-deps.zip + manifest.json + PEMF_Vet_Mobil.apk + kurucu EXE
└─ assets\models\ai_models\   # AI ağırlıkları (~3,9 GB; git'te yalnız küçükler)
```

Deponun tamamı ve kaynak yolu ↔ paket yolu tablosu: [`docs/FOLDER-LAYOUT-PLAN.md`](FOLDER-LAYOUT-PLAN.md).

---

## 7. Kaynak şifreleme (opsiyonel, 2026-08-06)

⚠️ **NE KORUR, NE KORUMAZ:** çözme anahtarı üründe (frozen EXE'de) gider. Bu katman klasörü
kopyalayıp kaynağı doğrudan okumayı engeller; **tersine mühendisliği ENGELLEMEZ.** Asıl koruma
`.py → .pyd` native derlemedir (Cython/Nuitka). "Kod şifreli" demek "kaynak çıkarılamaz" demek değildir.

**Neden `pemf_ai` (ölçüldü):** frozen build'de sunucu paketi (`backend/server/src/pemf_backend/`) EXE'ye gömülü
`.pyc` olarak gider — diskte kaynak YOKTUR. Ama `pemf_ai/` **~79 dosya / ~630 KB düz `.py`** (ölçüm 2026-08-26; XAI + scratch modülleri dahil) olarak
`_internal/pemf_ai/` altına kopyalanıyordu; yani tüm AI çıkarım pipeline'ları okunabilir durumdaydı
(bu açık 1.9.32'de `.pyd` derlemesiyle kapatıldı — aşağıya bak).
Şifreleme tam olarak bu açığı hedefler.

### Kurulum (bir kez)
```powershell
copy tools\build\_static_password.example.py tools\build\_static_password.py
# içine SOURCE_PASSWORD = "..." yazın  (.gitignore'lu; öteki sırlarla birlikte elle YEDEKLEYİN)
```
⚠️ Parola kaybolursa şifrelenmiş build'ler açılamaz.

### Build akışı
```powershell
.\tools\build\build_backend_exe.ps1                      # 1) EXE (spec parolayı gömer)
python tools\build\encrypt_sources.py --dry-run      # 2) neyin şifreleneceğini gör
python tools\build\encrypt_sources.py --verify       # 3) şifrele (.py → .pyenc, düz kaynak SİLİNİR)
python tools\build\make_base_zip.py                  # 4) paketle
```
- Betik **yalnız `dist` içeren yolda** çalışır → kaynak ağacını yanlışlıkla şifrelemek imkânsız.
- `__init__.py` şifrelenmez (paket keşfi bozulur).
- Şifresiz build normal çalışır: parola yoksa yükleyici sessizce devre dışı kalır.

### Doğrulandı (2026-08-06, frozen EXE üzerinde)
`_internal/pemf_ai` → 49 `.pyenc`, 0 düz `.py`; dosyada `def predict` / `PhantomPredictor`
görünmüyor. EXE çalıştırıldı ve **em_fantom · disease · kidney_ct · histopath · em_petri**
uçlarının hepsi `success` döndü → runtime çözücü frozen ortamda çalışıyor.

### ✅ `.pyd` derleme — YAPILDI (1.9.32)
Asıl koruma `tools/build/compile_pyd.py`; `tools/build/build_backend_exe.ps1` build sırasında onu
otomatik çalıştırır. Korumasız düz `.py` kalırsa `tools/build/make_base_zip.py` /
`tools/build/build_installer.ps1` / `tools/build/pyz_protect_gate.py` paketi ÜRETMEZ.
Şifreleme (`.pyenc`) bunun tamamlayıcısıdır.

# Klasör Yapısı Planı — monorepo düzeni

> Denetim: [`DEPO-DENETIMI-2026-09-15.md`](DEPO-DENETIMI-2026-09-15.md)
> Bu belge **kısmen UYGULANDI**: F1 (`apps/web` + `apps/ui`) ve F4 (`apps/backend`)
> 2026-09-18'de, `bootstrap.ps1` taşıması 2026-09-19'da yapıldı.
> **KALAN:** F2 (`apps/launcher/`) · F3 (`ai/hub` + `ai/service`) · ~~F5 (`tools/` üçe
> bölünmesi)~~ ⛔ İPTAL (sahip kararı Y27 — klasör taşıma riski) · `libs/` (paylaşılan göç + cv_ortak) · derleme çıktılarının ağaç dışına
> alınması. (Ölçüldü 2026-09-22: `launcher/`, `ai_hub/`, `ai_service/`, `build_tools/`
> hâlâ kökte; `libs/` yok. 2026-12-26 C5: `build_tools/` + `scripts/` + kök `i18n/` → `tools/{build,ci,dev,i18n,release}`, ürün betikleri
> `backend/server/scripts/`.)

---

## Önce cevap: evet, ayrılmalı — ama tek depo içinde

"Frontend / backend / client / web sitesi ayrılsın mı?" sorusunun cevabı evet. Ama **ayrı
depolara bölmek değil** — bu, kayıtlı sahip kararına aykırı (`PEMF Tek Depo`: CI yalnız kök
`.github/`, sürüm tek `versions.json`). Ayrıca dört ürün aynı anda sürümleniyor: backend 1.9.50,
launcher 1.9.51, mobil 2.3.34 tek manifestten dağıtılıyor. Depoyu bölmek bu tek-sürüm
sözleşmesini kırar.

Doğru çözüm **monorepo düzeni**: tek depo, ama kökte sevk edilen ürünler net ayrılmış.

### ⚠️ Ama bunu ÖNCE yapmak yanlış olur

Dürüst olmak gerekirse: klasör taşımak, denetimde bulunan gerçek arızaların **hiçbirini**
çözmez. Göç kodu hâlâ beş kopya kalır, `api_server.py` hâlâ 5.139 satır olur, sır kırılganlığı
aynen durur. Klasör düzeni **gezinmeyi** ve dışarıya verdiğin izlenimi düzeltir.

Dahası: şimdi taşırsan, sonra birleştireceğin kopyaları **taşınmış hâlleriyle** birleştirmek
zorunda kalırsın — iki kat iş. Bu yüzden sıra şu:

| Sıra | İş | Neden önce |
|---|---|---|
| **1** | `pyproject.toml` + `__init__.py` | Paket sınırları tanımlanmadan taşıma yapılamaz |
| **2** | Kopyaları birleştir (göç kodu, CV modülleri) | Taşınacak dosya sayısını **azaltır** |
| **3** | Derleme çıktılarını ağaç dışına al | Taşıma sırasında 20 GB'ı sürüklemezsin |
| **4** | **Klasör düzeni** (bu belge) | Artık taşınacak şey sade |
| **5** | Dev dosyaları böl | Yeni sınırlar içinde doğal yerlerine düşer |

---

## Hedef düzen

```
guii/
├─ apps/                        ← SEVK EDİLEN ÜRÜNLER (her biri bağımsız derlenir)
│  ├─ backend/                  Python servis — frozen EXE'nin kaynağı
│  │  ├─ pemf_backend/          (paket: servers, services, database, utils, controllers)
│  │  ├─ pyproject.toml
│  │  └─ README.md
│  ├─ launcher/                 Rust/Tauri istemci  ← bugünkü launcher/
│  ├─ ui/                       React Native/Expo   ✅ TAŞINDI 2026-09-18
│  │                            (masaüstü arayüzü de buradan üretilip EXE'ye gömülüyor)
│  └─ web/                      Pazarlama sitesi    ✅ TAŞINDI 2026-09-18
│
├─ firmware/                    stm32_pemf · esps3_pemf_coil · esp8266_pemf_coil  (değişmiyor)
│
├─ libs/                        PAYLAŞILAN KOD — birden fazla yerden kullanılan
│  ├─ goc/                      tek göç modülü (bugün 5 kopya)
│  └─ cv_ortak/                 coord_transform · mqtt_publish · cabin_config (bugün 2-3 kopya)
│
├─ ai/                          MODELLER VE ÇIKARIM
│  ├─ hub/                      ← ai_hub/
│  ├─ service/                  ← ai_service/ (ayrı GPU servisi)
│  └─ models/                   ← release_assets/ai_models (ağırlıklar, tek kaynak)
│
├─ tools/                       GELİŞTİRİCİ ARAÇLARI
│  ├─ build/                    ← build_tools/
│  ├─ gates/                    CI kapıları (make_manifest, responsive_kapisi, …)
│  └─ ops/                      saha/operasyon betikleri (vault_emanet, firmware_derle, …)
│
├─ deploy/                      env dosyaları, docker, supabase  (değişmiyor)
├─ docs/                        (değişmiyor)
├─ tests/                       (değişmiyor — konumu değil, içeriği apps'e göre bölünebilir)
├─ .github/                     CI — TEK yer  (değişmiyor)
└─ versions.json · CHANGELOG.md · README.md · LICENSE
```

### Kökten kalkacaklar

| Bugün | Nereye | Not |
|---|---|---|
| `apps/backend/backend_service.py` · `apps/backend/headless_core.py` · `apps/backend/event_bus.py` | **kökte KALDI** | Giriş noktaları; `apps/backend/backend_service.py` `apps/backend`i import yoluna ekler |
| ~~`servers/` `services/` `database/` `utils/` `controllers/`~~ | ✅ **`apps/backend/` — TAŞINDI 2026-09-18** | ⚠️ **`pemf_backend/` ARA KATMANI YAPILMADI** (sahip kararı): import adları değişmedi → 1140 import ifadesi ve PYZ/`hiddenimports`/kod-koruma zinciri hiç ellenmedi. Kazanç teorikti: 638 site-package'ta ad çarpışması ÖLÇÜLDÜ, yok |
| ~~`pf/`~~ | ✅ **`apps/ui/` — TAŞINDI 2026-09-18** | ⚠️ `apps/web`den GENİŞ: donmuş EXE build'i, installer, APK build'i ve **sır yedeği listesi** de bu yolu kullanıyordu |
| ~~`pemf-vet-web/`~~ | ✅ **`apps/web/` — TAŞINDI 2026-09-18** | ⚠️ Sıra önemliydi: **önce Vercel panosunda `rootDirectory`**, sonra push — çünkü push'un kendisi deploy'u tetikler; ters sırada canlı satış sitesinin deploy'u kırılırdı |
| ~~`bootstrap.ps1`~~ | ✅ **`scripts/bootstrap.ps1` — TAŞINDI 2026-09-19** | ⚠️ **DİZİN taşımasından FARKLI bir sınıf:** betiğin KENDİ konum mantığı bir kademe yanlışa düştü. `$GuiRoot = $ScriptDir` artık `scripts/`i gösteriyordu → `$EmbRoot` = depo kökü → `python.exe` BULUNAMAZ → adım 5/5b/5c (**pre-commit hook + skip-worktree sır koruması**) `if (Test-Path $embPy)` yüzünden **sessizce atlanır**, betik yine `exit 0` döner. Yani yeni makinede sır koruması kurulmamış olurdu ve tablo "TÜM ARAÇ ZİNCİRİ HAZIR" derdi. Düzeltme: `Split-Path -Parent $ScriptDir` + 5 `$PSScriptRoot` → `$GuiRoot`. Doğrulama: `-VerifyOnly` yeni konumdan koştu, 5b/5c **gerçekten çalıştı** (hook kurulu + 4 sır dosyasına skip-worktree). Kapı: `tests/test_bootstrap_konumu.py` — beklenen `Split-Path` adımı dosyanın **gerçek derinliğinden türetilir**, sabit sayı yok · **7 mutasyon** |
| `launcher/` | `apps/launcher/` | |
| `ai_hub/` `ai_service/` | `ai/hub/` `ai/service/` | |
| `build_tools/` `scripts/` `tools/` | ~~`tools/build` `tools/gates` `tools/ops`~~ ⛔ **İPTAL (F5 · Y27)** — üç dizin yerinde kalır (2026-12-26 C5: C planıyla `tools/{build,ci,dev,i18n,release}`) | Bugün üçü karışık: derleme kapıları `scripts/`te, operasyon aracı `build_tools/`ta (bilinçli kabul — taşıma riski kazançtan büyük) |
| `PEMF_BUILD/` `firmware_cikti/` `offline dağıtım/` | **ağaç dışı** → `../pemf-build/` | Derleme çıktısı kaynakla aynı yerde durmamalı |
| `pemf-app-packages/` `release_assets/*.exe` | **ağaç dışı** → `../pemf-dist/` | Dağıtım artefaktı; GitHub Releases zaten arşiv |
| `training_archive/` | **ayrı depo** ya da Git LFS | 297 MiB (311 MB), 435 takipli dosya (`git ls-files training_archive \| wc -l`, 2026-10-28); her klon indiriyor |
| `bin/` | ~~`tools/build/bin/`~~ (F5 İPTAL — Y27; `bin/` yerinde) + LFS | 60 MB üçüncü-parti ikili (cloudflared 52 MB) |

> ## ⚠️ TAŞIMA DERSİ — dizin adı BEŞ biçime girer (2026-09-18 ölçüldü)
>
> `pf/` → `apps/ui/` taşımasında ad **beş ayrı biçimde** geçti ve her biri AYRI bir ağ istedi:
>
> | # | Biçim | Örnek | Neyle yakalandı |
> |---|---|---|---|
> | 1 | ayraçlı dize | `pf/dist`, ters-bölülü `pf\app.json` | ilk regex |
> | 2 | yalın çift-tırnak | `Join-Path $GuiRoot "pf"` | elle liste |
> | 3 | `Path` **parçası** | `parents[1] / "pf" / "src"` | süit **toplama hatası** |
> | 4 | yalın/tek-tırnak | `working-directory: pf`, `context: ../pf` | kapılar |
> | 5 | **`.sh` içinde yalın** | `[[ -d pf ]]`, `cd pf`, `cp -R pf/dist` | **HİÇBİRİ** — elle tarama |
>
> 5. biçim `build_mac.sh` içindeydi ve **3112 test yeşil döndükten sonra bile** duruyordu; Windows'ta
> hiç koşmadığı için sessizdi (Mac paketi 4/7. adımda ölürdü). Kalıcı ağ artık
> `tests/test_tasinmis_dizin_calisan_kodda_YOK.py`: **F3/F4/F5'te yeni taşıma yapan, `TASINMIS`
> tablosuna ekleyip `TASINMIS_SAYISI`yı da güncellemeli.** Kapı KODA pinlidir — `#` yorumları ve
> Python docstring'leri (`ast` ile) kapsam dışı; ilk hâli 10'dan fazla yanlış-kırmızı vermişti.
>
> ⚠️ Toplu değiştirme **kendi kayıt satırlarını da yer**: bu turda `.gitignore` yorumu
> "`apps/ui/` → `apps/ui/` taşınınca" hâline geldi ve KAYNAK ad kayboldu. Taşımadan sonra
> `X → X` biçimindeki cümleleri ayrıca tara.

> ## ⛔ SILINECEKLER LISTESI YANLISTI — düzeltme 2026-09-17
>
> Yukarıdaki tablo altı dizini silinmeye aday gösteriyordu. Her biri referans taramasıyla
> ölçüldü: **altıdan beşi CANLI.** "0 takipli dosya" ya da "son commit eski" olmak ölü
> demek **değildir** — üretilen çıktı dizinleri git'te görünmez ama **ürün onları sunar.**
>
> | Dizin | Gerçek durum | Kanıt |
> |---|---|---|
> | `frontend/` | ⛔ **CANLI — ürünün ANA React arayüzü** | `api_server.py` → `app.mount("/")`; `dist` 11 MB |
> | `dema-terapi-simülatörü/` | ⛔ **CANLI** | `api_server.py` → `app.mount("/simulator")` + spec onu **EXE'ye koyuyor** |
> | `web_static/` | ⛔ CANLI | `PEMF_Backend_onedir.spec` datas döngüsünde |
> | `lattekurulum/` | ⛔ CANLI | `build_installer.ps1` → VC++ redist hedefi |
> | `pemf_vet_landing/` | ⚠️ referanslı | `tests/test_kontrol_bayti_kapisi.py` üretilmiş çıktı olarak listeler |
> | `website/` | ⛔ **SİLİNMEYECEK** | referanssız **ama** kendi `README.md`si *"silme, bırak — tarihsel referans"* diyor (v1.2 installer indirme sayfası). **Karar kaydı da bir referanstır** — ölçüldü 2026-09-17 |
>
> ⚠️ **`frontend/` silinseydi** backend `/` adresinde *"Frontend derlemesi bulunamadı!"*
> uyarısı basıp **boş sayfa** sunardı — klinikte arayüz açılmazdı ve sebebi "silinen ölü
> dizin" olarak akla gelmezdi.
>
> Kapı: `tests/test_silinecek_sanilan_dizinler_CANLI.py`

### ~~Silinecekler~~ (⚠️ bu liste YANLIŞTI — yukarıdaki düzeltmeye bakın)

| Dizin | Kanıt |
|---|---|
| `website/` `web_static/` `pemf_vet_landing/` | 3 · 3 · 13 takipli dosya, son commit 2026-08-10, canlı yolda değil |
| `frontend/` | 0 takipli dosya — yalnız üretilen `dist` aynası; `apps/ui` build çıktısı yeter |
| `ai/config.py` | Üretimde hiç import edilmiyor; tek tüketicisi donmuş arşiv → arşive taşı |
| `scripts/analyze_project.py` | Qt tarıyor; projede Qt yok |
| `scripts/ai_service_scratch_smoke_istek.py` | Depo genelinde sıfır referans |
| `dema-terapi-simülatörü/` | 8.998 dosya / 12 takipli — ayrı bir çalışma, ayrı depoya |
| `lattekurulum/` | Tek bir `VC_redist.x64.exe` — `tools/build/` altına ya da indirme adımına |

### Yeniden adlandırılacak

| Bugün | Yarın | Neden |
|---|---|---|
| `pemf_gui/` | `apps/backend/pemf_backend/config/` | **Adı yalan**: projede Qt sıfır, ama içindeki `config.py` canlı backend yolunda |
| ~~`pf/`~~ | ✅ `apps/ui/` (TAŞINDI 2026-09-18) | "pf" dışarıdan hiçbir şey anlatmıyordu. ⚠️ CLI hedef adı (`responsive_kapisi --hedef pf`) BİLEREK `pf` kaldı — o bir kimlik, dizin adı değil; değiştirmek workflow'ları ve baseline anahtarlarını kırardı |

---

## Taşıma nasıl yapılır — büyük patlama DEĞİL

⚠️ 1.944 takipli dosyayı tek seferde taşımak, PyInstaller spec'ini, 10 CI workflow'unun yol
süzgeçlerini, 170 `.gitignore` desenini ve launcher'ın Rust yollarını **aynı anda** kırar.
Hangisinin neyi bozduğunu ayırt edemezsin.

Her faz tek başına doğrulanır ve **yeşil bitmeden sonrakine geçilmez.**

| Faz | İş | Doğrulama kapısı |
|---|---|---|
| **F0** | `git mv` ile taşı (geçmiş korunur), hiçbir içerik değiştirme | `git status` yalnız R (rename) göstersin |
| **F1** | `apps/web` + `apps/ui` (backend'e dokunmaz) | `site.yml` + `frontend.yml` yeşil |
| **F2** | `apps/launcher` | `cargo test --workspace --locked` yeşil |
| **F3** | `ai/hub` + `ai/service` | `/api/ai/hazirlik?derin=1` → 16/16 modül |
| **F4** | `apps/backend` (en riskli — spec + import kökü) | **tam süit 2979** + `urun_dogrula.py` |
| ~~**F5**~~ | ~~`tools/` üçe bölünmesi~~ ⛔ **İPTAL — sahip kararı Y27** (klasör taşıma riski) | ~~CI'ya bağlı 3 betik yolu güncel, `lint.yml` yeşil~~ — yapılmayacak |
| **F6** | Derleme çıktıları ağaç dışına | `build_backend_exe.ps1` baştan sona yeşil + EXE ürün doğrulaması |

**Her fazda güncellenmesi gerekenler** (unutulursa sessizce kırılır):
`build_tools/PEMF_Backend_onedir.spec` (pathex + hiddenimports) · `.github/workflows/*.yml`
(`paths:` süzgeçleri) · `.gitignore` · `pyproject.toml` (`[tool.coverage] source`) ·
`tests/conftest.py` (`sys.path.insert`) · `launcher/core/src/install.rs` (paket yolları) ·
`apps/ui/android/keystore.properties`

---

## Ne kazandırır, ne kazandırmaz

**Kazandırır**
- Depoyu ilk kez açan biri dört ürünü ve sınırlarını beş saniyede görür.
- CI `paths:` süzgeçleri gerçek sınırlara oturur → gereksiz koşu azalır.
- Paylaşılan kod (`libs/`) kopyalanmak yerine **import edilir** — göç kodunun beş kopyası
  bir daha oluşamaz.
- Derleme çıktıları ağaç dışında → depo bir daha 48 GB'a şişmez.
- Tıbbi cihaz denetiminde "yazılım öğeleri" tanımı yapılabilir hâle gelir (IEC 62304).

**Kazandırmaz — bunları ayrıca yapmak gerekir**
- Sır kırılganlığı (`skip-worktree`) taşımayla düzelmez.
- `api_server.py` 5.139 satır olarak kalır, yalnız yeri değişir.
- BLE/firmware güvenliği ayrı bir iş.
- Lisans envanteri ayrı bir iş.

---

## Önerilen ilk adım

Hepsini birden yapma. **F1 ile başla** (`apps/web` + `apps/ui`): backend'e hiç dokunmaz, iki
CI workflow'u ile doğrulanır, yanlış giderse `git mv` geri alınır. Bir fazın ne kadar sürdüğünü
ve neyi kırdığını gördükten sonra kalanına karar verirsin.

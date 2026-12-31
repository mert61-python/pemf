# Klasör Yapısı — depodaki düzen ve dosyanın nereye konacağı

> **UYGULANDI (C planı, C0–C12, 2026-12-28).** Bu dosya 2026-09'da bir plandı (`KLASOR-YAPISI-PLANI.md`); artık gerçekleşen düzeni
> anlatır. İlk planın metni git geçmişindedir.
>
> **KALAN:** yok. Son iki madde (kullanılmayan `web_static/` + `templates/`, simülatörün Türkçe harfli paket adı) 2.4.4'te kapandı.

Dört ürün (sunucu, arayüz, site, başlatıcı) ve kart yazılımı **tek depodadır**: CI yalnız kök `.github/`'dan koşar, sürümler tek
`tools/version/versions.json`'dan dağılır. Depo ürünlere bölünmez; ürünler depo içinde klasörle ayrılır.

---

## Düzen

```
guii/
├─ backend/
│  ├─ server/        Sunucu: src/pemf_backend/ (işe göre klasörler) · config/ · bin/ · modules/ · scripts/ (kurulum betikleri) · tests/
│  └─ ai/            Yapay zekâ: src/pemf_ai/ (modeller, focus/ (ODAK), recommendation/) · src/pemf_ai_service/ (isteğe bağlı GPU servisi) · tests/
├─ frontend/
│  ├─ ui/            Telefon + masaüstü arayüzü (Expo / React Native) · tests/
│  ├─ web/           Tanıtım ve indirme sitesi (Vite, Vercel) · tests/
│  ├─ dema-simulator/  Simülasyon sekmesi: DEMA Studio + uyarlama (Vite)
│  └─ digital-twin/  Dijital ikiz paketinin yeri ve örneği
├─ launcher/         Başlatıcı (Rust / Tauri): core/ · app/ · tests/
├─ firmware/         Kart yazılımı: stm32_pemf/ · esps3_pemf_coil/ · esp8266_pemf_coil/ · tests/ (koşum takımı tests/host/)
├─ tools/            Tek araç ağacı
│  ├─ build/         derleme ve paketleme · tests/
│  ├─ release/       yayın, manifest, yayın öncesi tam süit, çevrimdışı paket
│  ├─ ci/            CI kapıları ve defterleri · tests/
│  ├─ i18n/          iki dillilik · tests/
│  ├─ dev/           geliştirici ve tezgâh araçları; ortam kurulumu setup.ps1, bütün testler test.ps1 · tests/
│  ├─ version/       sürüm numaralarının tek kaynağı versions.json; VERSION ve frontend_version.json ondan yazılır
│  ├─ python/        gömülü Python sürümü · lock/ (özetli kilitler: runtime, test, dev, build) · pins/ (elle yazılan sürüm listeleri)
│  └─ testkit/       testlerin ortak paketi (pemf_testkit)
├─ assets/           models/ (AI ağırlıkları) · icons/ · brand/ · release/ (yayın hazırlığı)
├─ infra/            deploy/ (kurulum profilleri) · supabase/ (bulut SQL yamaları) · docker/ (yerel Vault)
├─ docs/             belgeler, derleme rehberi (BUILD.md) · licenses/ (lisans envanteri ve metinleri)
├─ .github/          deponun tanıtımı README.md (GitHub ana sayfası) · workflows/ (CI) · dependabot.yml
├─ .claude/          yapay zekâ oturumlarının okuduğu kurallar (CLAUDE.md)
└─ .gitignore · .gitattributes · pyproject.toml · conftest.py
```

Üretilen ve git'te izlenmeyen klasörler: `PEMF_BUILD/` (derleme), `frontend/ui/dist`, `frontend/web/dist`, `launcher/target`.

## Yeni dosya nereye

Dosya ve klasör adları İngilizcedir (C12); yeni dosya da İngilizce adla açılır, Türkçe adı
[`english_names_gate.py`](../tools/ci/english_names_gate.py) durdurur. Kodun içindeki adlar, yorumlar ve ekran metinleri
Türkçe kalır. Paketin içindeki ve kullanıcının diskindeki adlar çevrilmedi (aşağıdaki tablo).

| Ne ekliyorsun | Nereye |
|---|---|
| Sunucu kodu | `backend/server/src/pemf_backend/<iş>/` (klasörlerin görevi: [`backend/server/README.md`](../backend/server/README.md)); import `from pemf_backend.<iş>.<modül>` |
| Yapay zekâ kodu | `backend/ai/src/pemf_ai/` ([README](../backend/ai/src/pemf_ai/README.md)); import `from pemf_ai.<modül>` |
| Model ağırlığı | `assets/models/ai_models/` + bütünlük listesi `ai_models_sha256.json` (büyük dosya git'e girmez) |
| Müşteri bilgisayarında koşan betik | `backend/server/scripts/` |
| Derleme · yayın · CI · geliştirici aracı | `tools/build/` · `tools/release/` · `tools/ci/` · `tools/dev/` ([README](../tools/README.md)) |
| Test | ölçtüğü kodun yanındaki `tests/` ([kural](../tools/testkit/README.md)); arayüz birim testleri kaynağın yanında `__tests__/` |
| Testlerin ortak parçası | `tools/testkit/src/pemf_testkit/` |
| Belge | `docs/`; bir klasörü anlatıyorsa o klasörün `README.md`'si |
| Ayar dosyası | onu okuyan aracın yanı: CI ve commit kancası `tools/ci/`, sır taraması `tools/ci/gitleaks/`, Python kilidi `tools/python/lock/`, kurulum profili `infra/deploy/` |

**Depo köküne dosya konmaz.** Kökte yalnız `.gitignore`, `.gitattributes`, `pyproject.toml` ve `conftest.py` durur: Git ve pytest onları
başka yerde aramaz. Fazlasını ve eski kök yolunu okuyan kodu [`test_repo_root_stays_empty_Y840.py`](../tools/ci/tests/test_repo_root_stays_empty_Y840.py)
durdurur.

## Kaynak yolu ≠ paket yolu

Kurulu üründeki yerler kaynak düzeninden bağımsızdır ve tek tabloda durur:
[`package_paths.py`](../backend/server/src/pemf_backend/common/package_paths.py). Kaynak klasörü taşınınca paket içi yol **değişmez**; değişirse
[`package_path_base.py`](../tools/ci/package_path_base.py) kırmızı olur, çünkü sahadaki başlatıcı ve güncelleme eski yolu arar.

| Kaynak | Paketteki yeri (`_internal/` altında) |
|---|---|
| `frontend/ui/dist` | `frontend/dist` |
| `frontend/dema-simulator/dist` | `dema-simulator/dist` (uygulama katmanı; 2.4.3'e dek kütüphane katmanında `dema-terapi-simülatörü/dist`) |
| `backend/server/config` · `bin` · `modules` | `config` · `bin` · `moduller` |
| `backend/server/src/pemf_backend/i18n` | `i18n` |
| `backend/ai/src/pemf_ai` | `pemf_ai` (derlenmiş `.pyd`; 2.4.x'e kadar `ai_hub`) |
| `assets/models/ai_models` | `ai_models` |
| `infra/deploy` | `deploy` |
| `tools/version/VERSION` · `tools/version/frontend_version.json` | `VERSION` · `frontend_version.json` |
| `assets/release` | `board_firmware` (yalnız kart uyum kuralı ve kuralın önerdiği kart yazılımı imajı) |

`ai_hub` adı **model verisinde** yaşamaya devam eder (`ai_hub/<modül>/<ağırlık>`): değişseydi klinikler ~2,5 GB modeli yeniden indirirdi.

## Eski adlar

Eski dala, eski belgeye ya da `git log`'a bakarken:

| Eski | Yeni |
|---|---|
| `apps/backend/` (`servers/` `services/` `utils/` `database/` `controllers/`) · `pemf_gui/config.py` | `backend/server/src/pemf_backend/` |
| `config/` · `bin/` · `moduller/` | `backend/server/` altında (`moduller/` → `modules/`) |
| `ai_hub/` · `ai/` · `ai_service/` | `backend/ai/src/pemf_ai/` · `pemf_ai/recommendation/` · `backend/ai/src/pemf_ai_service/` |
| `pf/` → `apps/ui/` · `pemf-vet-web/` → `apps/web/` · `dema-terapi-simülatörü/` | `frontend/ui/` · `frontend/web/` · `frontend/dema-simulator/` |
| `scripts/` · `build_tools/` · kök `i18n/` | `tools/{build,ci,dev,i18n,release}/` (ürün betikleri `backend/server/scripts/`) |
| `release_assets/` · `pemf-app-packages/` · `pemf_gui/resources/` | `assets/models/` · `assets/release/` · `assets/brand/` |
| `deploy/` · `supabase/` · `docker/` | `infra/` altında aynı adla |
| Türkçe dosya ve klasör adları (`stm_yak.py`, `pemf_ai/odak/` …) | İngilizce (`stm_flash_cli.py`, `pemf_ai/focus/`); bir dosyanın eski adı: `git log --follow --name-status -- <yol>` |
| kökteki `versions.json` · `VERSION` · `frontend_version.json` | `tools/version/` altında aynı adla (2.4.5) |
| kökteki `setup.ps1` · `test.ps1` | `tools/dev/` |
| kökteki `README.md` · `CLAUDE.md` · `CHANGELOG.md` · `.env.example` | `.github/README.md` (CI belgesi `.github/workflows/README.md` oldu) · `.claude/CLAUDE.md` · `docs/CHANGELOG.md` · `infra/deploy/.env.example` |
| kökteki `.gitleaks.toml` · `.gitleaksignore` · `.pre-commit-config.yaml` | `tools/ci/gitleaks/` (ikisi aynı adla) · `tools/ci/pre-commit-config.yaml` |
| `tools/python/requirements-{lock,test,dev,build}.txt` | `tools/python/lock/{runtime,test,dev,build}.txt` |
| kökteki tek `tests/` klasörü | on `tests/` klasörü, liste `pyproject.toml` `testpaths` |

Eski bir dal birleştirilirken onun eklediği dosya eski yerinde kalabilir, git bunu çakışma saymaz. Yakalayan kapılar:
[`test_C10_test_layout.py`](../tools/ci/tests/test_C10_test_layout.py) (testler) ·
[`test_moved_dir_not_in_live_code.py`](../tools/ci/tests/test_moved_dir_not_in_live_code.py) (kodda eski ad) ·
[`test_repo_root_stays_empty_Y840.py`](../tools/ci/tests/test_repo_root_stays_empty_Y840.py) (kökte dosya, eski kök yolu) ·
[`test_C12_english_names_gate.py`](../tools/ci/tests/test_C12_english_names_gate.py) (Türkçe ad).

---

## İlk planın fazları ne oldu

| Faz | Sonuç |
|---|---|
| **F1** site + arayüz `apps/` altına | ✅ 2026-09-18; C planında `frontend/` oldu |
| **F2** `apps/launcher` | ⛔ Yapılmadı, yapılmayacak: `launcher/` kökte kalır (Tauri ayarındaki göreli yollar ve yayın iş akışı ona bağlı) |
| **F3** AI kodu ve servisi | ✅ 2026-12-27; `ai/hub` + `ai/service` yerine `backend/ai/src/{pemf_ai,pemf_ai_service}` |
| **F4** sunucu | ✅ 2026-09-18 `apps/backend`; 2026-12-27 tek paket `pemf_backend` |
| **F5** `tools/` üçe bölünmesi | ⛔ **İPTAL — sahip kararı Y27.** C planı farklı bir düzen kurdu: tek `tools/`, işe göre alt klasörler |
| **F6** derleme çıktısı ağaç dışına | ⛔ Yapılmadı: `PEMF_BUILD/` depo klasöründe, git'te izlenmez; gerekirse `build_backend_exe.ps1 -BuildRoot <dizin>` |
| `libs/` (ortak kod klasörü) | ⛔ Açılmadı: ortak parçalar sahibinin paketinde (`pemf_backend/common/`, `pemf_ai/cv_common/`) |

---

## Taşıma dersleri (yeni bir klasör taşıyacaksan)

1. **Dosya ve onu anan her satır aynı commit'te.** `git mv` geçmişi korur; anışlar sonraya kalırsa ara commit derlenmez.
2. **Dizin adı en az beş biçimde geçer** ve her biri ayrı ağ ister (`pf/` → `apps/ui/` taşımasında ölçüldü):

   | Biçim | Örnek |
   |---|---|
   | ayraçlı dize | `pf/dist`, `pf\app.json` |
   | yalın tırnak | `Join-Path $GuiRoot "pf"` |
   | yol parçası | `parents[1] / "pf" / "src"` |
   | YAML değeri | `working-directory: pf` |
   | kabuk betiğinde yalın | `cd pf`, `[[ -d pf ]]` |

   Beşincisi Windows'ta hiç koşmayan bir betikteydi ve tam süit yeşilken bile duruyordu. Yeni taşıma, `TASINMIS` tablosuna satır ekler
   (yukarıdaki kapı).
3. **Kör kapı en sinsi sonuçtur.** Depo kökünü dosya derinliğinden bulan ya da eski klasörü tarayan test, taşımadan sonra boş kümeye
   bakıp yeşil kalır. Kök `pemf_testkit.kok()` ile bulunur; tarayan test kaç dosya gördüğünü de doğrular.
4. **Toplu değiştirme tarihî yolu da çevirir.** `git show <commit>:<yol>` içindeki yol o günün yoludur; çevrilirse okuyan test sessizce
   atlanır. Atlanan test listesi taşımadan önce ve sonra kıyaslanır.
5. **Ürünü tarayan kapı test kodunu ayırır** (`suit_yolu_mu()`): test kökleri artık ürün klasörlerinin içindedir.
6. **Paket yol tabanı taşımadan önce ve sonra birebir olmalı**; fark bilerek kabul edilir, sessizce değil.

> ## ⛔ SILINECEKLER LISTESI YANLISTI — ders, 2026-09-17
>
> İlk plan altı dizini "donmuş ya da ölü" diye silinmeye aday göstermişti. Referans taramasında **altıdan beşi CANLI çıktı**: o günkü
> `frontend/` ürünün sunduğu arayüz çıktısıydı, `dema-terapi-simülatörü/` EXE'ye giriyordu, `web_static/` ve `lattekurulum/` derleme
> betiklerinin girdisiydi. "Git'te izlenen dosyası yok" ya da "son commit'i eski" olmak ölü demek değildir: üretilen çıktı git'te görünmez
> ama ürün onu sunar. Silinseydi klinikte arayüz boş sayfa açılırdı.
>
> Kapı: [`test_dirs_thought_deletable_alive.py`](../tools/ci/tests/test_dirs_thought_deletable_alive.py). `website/` ve
> `pemf_vet_landing/` sonradan sahip kararıyla kalktı (Y364-2; dosyaları SSD arşivinde).

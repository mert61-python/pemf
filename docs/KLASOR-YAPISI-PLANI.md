# Klasör Yapısı — depodaki düzen ve dosyanın nereye konacağı

> **UYGULANDI (C planı, C0–C11, 2026-12-27).** Bu dosya 2026-09'da bir plandı; artık gerçekleşen düzeni anlatır (adı, ona bağlanan
> belgeler kırılmasın diye aynı kaldı). İlk planın metni git geçmişindedir.
>
> **KALAN:** kullanılmayan `web_static/` + `templates/` ve DEMA simülatörünün paket içindeki Türkçe harfli klasör adı. İkisi de büyük
> bağımlılık katmanındadır: tek bayt değişirse kliniklerde ~1,5 GB yeniden iner, bu yüzden o katmanın zaten değiştiği ilk yayını bekler.

Dört ürün (sunucu, arayüz, site, başlatıcı) ve kart yazılımı **tek depodadır**: CI yalnız kök `.github/`'dan koşar, sürümler tek
`versions.json`'dan dağılır. Depo ürünlere bölünmez; ürünler depo içinde klasörle ayrılır.

---

## Düzen

```
guii/
├─ backend/
│  ├─ server/        Sunucu: src/pemf_backend/ (işe göre klasörler) · config/ · bin/ · moduller/ · scripts/ (kurulum betikleri) · tests/
│  └─ ai/            Yapay zekâ: src/pemf_ai/ (modeller, ODAK, oneri/) · src/pemf_ai_service/ (isteğe bağlı GPU servisi) · tests/
├─ frontend/
│  ├─ ui/            Telefon + masaüstü arayüzü (Expo / React Native) · tests/
│  ├─ web/           Tanıtım ve indirme sitesi (Vite, Vercel) · tests/
│  ├─ dema-simulator/  DEMA simülatörü (Vite)
│  └─ ikiz/          Dijital ikiz paketinin yeri ve örneği
├─ launcher/         Başlatıcı (Rust / Tauri): core/ · app/ · tests/
├─ firmware/         Kart yazılımı: stm32_pemf/ · esps3_pemf_coil/ · esp8266_pemf_coil/ · tests/ (koşum takımı tests/host/)
├─ tools/            Tek araç ağacı
│  ├─ build/         derleme ve paketleme · tests/
│  ├─ release/       yayın, manifest, yayın öncesi tam süit, çevrimdışı paket
│  ├─ ci/            CI kapıları ve defterleri · tests/
│  ├─ i18n/          iki dillilik · tests/
│  ├─ dev/           geliştirici ve tezgâh araçları · tests/
│  ├─ python/        gömülü Python sürümü ve kilitli paket listeleri
│  └─ testkit/       testlerin ortak paketi (pemf_testkit)
├─ assets/           models/ (AI ağırlıkları) · icons/ · brand/ · release/ (yayın hazırlığı)
├─ infra/            deploy/ (kurulum profilleri) · supabase/ (bulut SQL yamaları) · docker/ (yerel Vault)
├─ docs/ · licenses/ · .github/
├─ web_static/ · templates/      kullanılmıyor, yukarıdaki KALAN maddesi
└─ kur.ps1 · test.ps1 · pyproject.toml · versions.json · README.md · BUILD.md · CLAUDE.md · CHANGELOG.md
```

Üretilen ve git'te izlenmeyen klasörler: `PEMF_BUILD/` (derleme), `frontend/ui/dist`, `frontend/web/dist`, `launcher/target`.

## Yeni dosya nereye

Dosya ve klasör adları C12'de İngilizceye çevriliyor; yeni dosya İngilizce adla açılır.

| Ne ekliyorsun | Nereye |
|---|---|
| Sunucu kodu | `backend/server/src/pemf_backend/<iş>/` (klasörlerin görevi: [`backend/server/README.md`](../backend/server/README.md)); import `from pemf_backend.<iş>.<modül>` |
| Yapay zekâ kodu | `backend/ai/src/pemf_ai/` ([README](../backend/ai/src/pemf_ai/README.md)); import `from pemf_ai.<modül>` |
| Model ağırlığı | `assets/models/ai_models/` + bütünlük listesi `ai_models_sha256.json` (büyük dosya git'e girmez) |
| Müşteri bilgisayarında koşan betik | `backend/server/scripts/` |
| Derleme · yayın · CI · geliştirici aracı | `tools/build/` · `tools/release/` · `tools/ci/` · `tools/dev/` ([README](../tools/README.md)) |
| Test | ölçtüğü kodun yanındaki `tests/` ([kural](../tools/testkit/README.md)); arayüz birim testleri kaynağın yanında `__tests__/` |
| Testlerin ortak parçası | `tools/testkit/src/pemf_testkit/` |

## Kaynak yolu ≠ paket yolu

Kurulu üründeki yerler kaynak düzeninden bağımsızdır ve tek tabloda durur:
[`paket_yollari.py`](../backend/server/src/pemf_backend/common/paket_yollari.py). Kaynak klasörü taşınınca paket içi yol **değişmez**; değişirse
[`paket_yol_tabani.py`](../tools/ci/paket_yol_tabani.py) kırmızı olur, çünkü sahadaki başlatıcı ve güncelleme eski yolu arar.

| Kaynak | Paketteki yeri (`_internal/` altında) |
|---|---|
| `frontend/ui/dist` | `frontend/dist` |
| `frontend/dema-simulator/dist` | `dema-terapi-simülatörü/dist` |
| `backend/server/config` · `bin` · `moduller` | `config` · `bin` · `moduller` |
| `backend/server/src/pemf_backend/i18n` | `i18n` |
| `backend/ai/src/pemf_ai` | `pemf_ai` (derlenmiş `.pyd`; 2.4.x'e kadar `ai_hub`) |
| `assets/models/ai_models` | `ai_models` |
| `infra/deploy` | `deploy` |

`ai_hub` adı **model verisinde** yaşamaya devam eder (`ai_hub/<modül>/<ağırlık>`): değişseydi klinikler ~2,5 GB modeli yeniden indirirdi.

## Eski adlar

Eski dala, eski belgeye ya da `git log`'a bakarken:

| Eski | Yeni |
|---|---|
| `apps/backend/` (`servers/` `services/` `utils/` `database/` `controllers/`) · `pemf_gui/config.py` | `backend/server/src/pemf_backend/` |
| `config/` · `bin/` · `moduller/` | `backend/server/` altında aynı adla |
| `ai_hub/` · `ai/` · `ai_service/` | `backend/ai/src/pemf_ai/` · `pemf_ai/oneri/` · `backend/ai/src/pemf_ai_service/` |
| `pf/` → `apps/ui/` · `pemf-vet-web/` → `apps/web/` · `dema-terapi-simülatörü/` | `frontend/ui/` · `frontend/web/` · `frontend/dema-simulator/` |
| `scripts/` · `build_tools/` · kök `i18n/` | `tools/{build,ci,dev,i18n,release}/` (ürün betikleri `backend/server/scripts/`) |
| `release_assets/` · `pemf-app-packages/` · `pemf_gui/resources/` | `assets/models/` · `assets/release/` · `assets/brand/` |
| `deploy/` · `supabase/` · `docker/` | `infra/` altında aynı adla |
| kökteki tek `tests/` klasörü | on `tests/` klasörü, liste `pyproject.toml` `testpaths` |

Eski bir dal birleştirilirken onun eklediği dosya eski yerinde kalabilir, git bunu çakışma saymaz. Yakalayan kapılar:
[`test_C10_test_yerlesimi.py`](../tools/ci/tests/test_C10_test_yerlesimi.py) (testler) ·
[`test_tasinmis_dizin_calisan_kodda_YOK.py`](../tools/ci/tests/test_tasinmis_dizin_calisan_kodda_YOK.py) (kodda eski ad).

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
| `libs/` (ortak kod klasörü) | ⛔ Açılmadı: ortak parçalar sahibinin paketinde (`pemf_backend/common/`, `pemf_ai/cv_ortak/`) |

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
> Kapı: [`test_silinecek_sanilan_dizinler_CANLI.py`](../tools/ci/tests/test_silinecek_sanilan_dizinler_CANLI.py). `website/` ve
> `pemf_vet_landing/` sonradan sahip kararıyla kalktı (Y364-2; dosyaları SSD arşivinde).

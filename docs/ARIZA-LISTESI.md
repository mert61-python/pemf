# Gerçek Arıza Listesi — çalışma takipçisi

> Kaynak denetim: [`DEPO-DENETIMI-2026-09-15.md`](DEPO-DENETIMI-2026-09-15.md)
> Klasör düzeni: [`KLASOR-YAPISI-PLANI.md`](KLASOR-YAPISI-PLANI.md) — ✅ uygulandı 2026-12-27 (C planı)
> Her satır 2026-09-15'te yeniden ölçüldü. "Belgede öyle yazıyor" kanıt sayılmadı.

Ayrım şu: **A = bugün zarar verebilir ya da sessizce kırılır.** B = ticari olgunluk.
C = hijyen. Klasör taşıma hiçbirini çözmez, o yüzden en sonda.

---

## A — Gerçek arızalar

### ✅ A1 · Göç kodu beş yerde — bu zaten hasta geçmişi kaybettirdi (2026-09-15 KAPANDI)
| | |
|---|---|
| **Kanıt (2026-09-15 AST ile ölçüldü)** | **935 satır göç kodu, 18 fonksiyon, 5 dosya:**<br>`sqlcipher_util.py` 285 · `treatment_history_db.py` 342 · `path_utils.py` 174 · `api_server.py` 75 · `pemf_gui/config.py` 59 |
| ⚠️ **Denetim düzeltmesi** | Denetim §2.3 *"göç kodu beş yerde"* diyordu — **bu ifade gevşek**. Ölçüldü: ortada **tek bir gerçek kopya** var, kalan dördü *farklı* göçler (anahtar göçü, veri-kökü göçü, AI JSONL, eski config dizini) — sadece dağınıklar. Gerçek kopya:<br>`sqlcipher_util.migrate_to_encrypted_if_needed` (129 anlamlı satır) ↔ `treatment_history_db._migrate_to_encrypted_if_needed` (139) → **%73 aynı, 98 satır birebir**. Fark tamamen mekanik: modül-fonksiyonu ↔ metot (`self.logger`/`self.db_path`) |
| **Neden arıza** | 2026-09-13: ilk iki yol düzeltildi, **ürün hâlâ kaybediyordu** — üçüncü yol (şablon kopyalayıcı) önce davranıyordu. Dağınıklık teorik değil, **gerçekleşmiş** bir veri kaybı sebebi |
| **Bugünkü durum** | Arıza kapatıldı (10 mutasyon-kanıtlı test, CI'da). Ama 98 satırlık kopya duruyor → bir tarafta düzeltilen sonraki hata diğerinde kalır |
| ⚠️ **TUZAK — düz delegasyon REGRESYON olur** | Normalize edilmiş karşılaştırma (%82 aynı) mekanik olmayan **tek bir fark** gösterdi: `treatment_history_db` fazladan bir **emanet (escrow) politikası** taşıyor — `PEMF_KEEP_PLAIN_BAK` bayrağı · `.plain.bak`'ı ACL ile kilitleyip saklama · kilit tutmazsa emanetten vazgeçip **güvenli silme** · silme de düşerse `KRİTİK: ELLE SİLİN` log'u. `sqlcipher_util`de bunların **hiçbiri yok**.<br>Yani "metodu util'e delege et" demek, **hasta DB'sinin at-rest PII politikasını sessizce düşürmek** demek — ya korumasız düz-metin yedek kalır ya da emanet kopya kaybolur. İkisi de zaten bir kez veri kaybettiren alanda yeni bir arıza olurdu. |
| **İş** | **(a)** Ortak 98 satırı tek fonksiyona al, **göç-sonrası yedek politikasını parametre/geri-çağrı yap** — iki çağıran da kendi politikasını AÇIKÇA belirtsin (`sqlcipher_util` = kenara al, `treatment_history_db` = emanet/güvenli-sil). **(b)** Kalan dört göçü tek giriş noktasından sıraya sok, "hangisi önce koşuyor" bir daha kaza olmasın.<br>✅ Escrow dalının kapısı **zaten var** (ölçüldü): `test_at_rest_encryption_rollout.py:188` davranışsal (`PEMF_KEEP_PLAIN_BAK=1` ile escrow geri gelir), `test_kalan_davranissal.py:250` bayrağın gerçekten okunduğunu regex'le çıpalıyor. Yani birleştirme bu kapıları **kırmadan** yapılmalı — kırılırlarsa politika düşmüş demektir. Mevcut 10 yarım-göç kapısı da yeşil kalmalı |
| **Kim** | Ben |

### ✅ A1b · Aynı politika, **iki farklı bayrak adı** — kopyalamanın canlı sonucu (KAPANDI)

Bu, A1'i araştırırken bulundu ve denetimin "kopya kod arıza doğurur" iddiasının **kanıtı**.
Düz-metin yedeğin emanete alınıp alınmayacağını belirleyen bayrak iki kopyada **farklı adla**
okunuyor:

| Dosya | Okuduğu bayrak | Kapsadığı veri |
|---|---|---|
| `apps/backend/database/sqlcipher_util.py:129` | **`PEMF_KEEP_PLAIN_BACKUP`** | hasta DB'si |
| `apps/backend/database/treatment_history_db.py:420` | **`PEMF_KEEP_PLAIN_BAK`** | tedavi + AI geçmişi DB'si |

**Sonuç:** emanet isteyen bir operatör bayrağı set eder, **iki veritabanından yalnız birinde**
işe yarar. Diğeri sessizce düz-metin yedeği güvenli-siler. Hangisi olduğunu hiçbir yerde
yazmıyor; ekranda ya da log'da da ayrım yok.

**Ölçüldü:**
- Testler **yalnız `PEMF_KEEP_PLAIN_BAK`'ı** tanıyor — `PEMF_KEEP_PLAIN_BACKUP` için **sıfır**
  test. Yani iki isimden biri tamamen kapısız.
- İkisi de `infra/deploy/device.env`'de **yok** → **servis (NSSM) kurulumunda ulaşılamaz**, çünkü
  servis ortamı o dosyadan yazılır ve etkileşimli kullanıcının ortamını miras almaz.
  ⚠️ **Düzeltme:** ilk okumamda bunu "jeton bayrağıyla aynı sınıf (launcher geçirmiyor)" diye
  yazmıştım — **yanlış**. Ölçtüm: `launcher/core/src/backend.rs:484` haritayı `cmd.env(k, v)` ile
  uyguluyor ve **`env_clear()` yok**, yani launcher'ın doğurduğu backend ortamı **miras alıyor**.
  Eksik olan yalnız servis yolu; `install.rs`'e satır eklemek gerekmiyor.

**İş:** tek ada indir (eskisi geriye-uyum için okunmaya devam etsin, uyarı loglasın) ·
`device.env`'e kapı kaydı olarak yaz · her iki yolu da ölçen tek kapı. A1 ile **aynı turda**
yapılmalı — birleştirme zaten bu kod yolunu elden geçiriyor.

**Kim:** Ben

### ✅ A2 · MD5 birebir kopya CV kodu — **BİRLEŞTİRİLDİ (2026-09-19)**
| | |
|---|---|
| **Kanıt (ölçüldü)** | `51263a20…` → `ai_hub/inference_em_fantom/phantom_cv/coord_transform.py` **=** `ai_hub/inference_petri_dish/petri_cv/coord_transform.py` (326 satır)<br>`e3e8fb06…` → aynı ikilinin `mqtt_publish.py`'leri (144 satır)<br>`cabin_config.py`: 367 satırın **366'sı aynı**, tek fark `mqtt_client_id` varsayılanı |
| **Neden arıza** | `coord_transform` = bobin/hedef geometrisi. Bir taraftaki düzeltme diğerinde kalmaz. Depo bunu **biliyor** ve kaldırmak yerine teste bağlamış — kapı yalnız *unutulunca* kırılıyor, yani arızayı önlemiyor, haber veriyor |
| ⛔ **ÖLÇÜLDÜ — "güvenlik-ilgili" İDDİASI YANLIŞ** | `phantom_cv`/`petri_cv` **araştırma sağlayıcıları**, `PEMF_ARASTIRMA_AIPRO=0` ile kapalı; `_arastirma_aipro_kapisi` **409** döndürüyor: *"bobin sürülmez"*. Üstelik **bayrağın sebebi tam da bu dosya** — `ai_pro_hedef.py:202`: `coord_transform` marker→kabin rotasyonunu uygulamıyor, kedi hattıyla aynı çerçeveyi ürettiği **kanıtlanmadı**. Yani kopya kod **hiç bobin sürmüyor** |
| **Eski karar (2026-09-17)** | **ERTELENDİ.** Şimdi birleştirmek, yeniden yazılacak geometriyi birleştirmek olur. Doğru an: rotasyon düzeltmesi. ⚠️ Doğrulaması `ai_hub` PYZ dışında sevk edildiği için **backend build** ister |
| **YAPILDI (2026-09-19, sahip isteği)** | Ortak gövde **`ai_hub/cv_ortak/`**a alındı (`git mv` ile, geçmiş korunarak); profil paketlerinde **ince kabuk** kaldı — kabuklar gövdenin %15-36'sı. `CabinConfig` artık iki profilde **aynı sınıf nesnesi**, yani ayrışması fiziksel olarak mümkün değil.<br>⚠️ **KAPSAM ÖLÇÜLEREK DAR TUTULDU:** iki pakette `pipeline.py` (498 satır fark), `color_segment.py` (590), `render.py` (357), `cli.py` (198), `api.py` (8) de var ama bunlar **gerçek profil-başına uygulamalar**, kopya değil. `inference_cat_organ/lib/cabin_config.py` de (185 satır) ayrı bir modül — adı benzer, içeriği değil. Birleştirilen tam 3 dosya.<br>⚠️ **İKİ GERÇEK BULGU — ikisi de birleştirme sırasında ölçüldü:**<br>**(1) Yakın kaza.** `cabin_config.py` içinde `DEFAULT_CONFIG_YAML = Path(__file__).parent / "cabin_config_example.yaml"` vardı. Modül taşınınca bu yol `cv_ortak/`a kayar ve orada örnek YAML **yoktur**; üstelik iki profilin örneği FARKLIDIR (192 vs 206 satır). `load_cabin_config(None)` ÜRETİMDE **dört yerden** çağrılıyor (`ai_router.py:985,1009` · `predictors.py:104,115`) → naif taşıma dördünü de `FileNotFoundError` ile kırardı. Varsayılan artık **çağırandan** gelir; kabuk kendi `_DIR`ini geçirir. *(Aynı sınıfı bu depo aynı gün `bootstrap.ps1` taşımasında da yaşadı — taşınan şeyin KENDİ konum mantığı.)*<br>**(2) Sabit MQTT `client_id`.** Ortak yayıncı yapılandırmadan gelen kimliği doğrudan `mqtt.Client(client_id=...)`a veriyordu. Kayıtlı karar: *client_id SABİT OLAMAZ* — aynı kimlikle ikinci bağlantı brokerda birincisini düşürür. Backend bunu **iki denetim turunda** `_mqtt_client_id(role)` ile çözmüştü; CV yayıncısı o dersten **muaf kalmıştı** (hem kod varsayılanı hem örnek YAML sabit dize veriyordu). Artık `benzersiz_client_id()` süreç eki koyuyor, **23 karakter** sınırı korunarak (`estop-cloud` rolünde tam bu sınır aşılmıştı).<br>**Kapı:** `backend/ai/tests/test_cv_ortak_tek_uygulama.py` (20 test) · **7 mutasyon**, her biri farklı testi vurdu.<br>⚠️ **MUTASYON KAPININ İKİ KUSURUNU BULDU.** (a) `test_..._client_id_KIMLIGI_korundu` **vakumdu**: örnek YAML `client_id`i açıkça yazdığı için varsayılan dalına HİÇ düşülmüyordu; profil sabitini değiştiren mutasyon yeşil geçti. Artık YAML'dan alan silinip varsayılan dalı **gerçekten koşturuluyor**. (b) Kopya taraması `git ls-files` kullanıyordu — git yalnız **izlenen** dosyaları listeler, yeni kabuklar takipsizdi ve taramaya HİÇ girmiyorlardı; "kopyayı geri koy" mutasyonu bu yüzden görülmedi. Tarama **dosya sistemine** çevrildi.<br>**Devralınan iki test güncellendi (niyet korunarak):** `test_KRITIK_iki_kopya_BIREBIR_ayni` → `test_KRITIK_iki_profil_AYNI_uygulamayi_kullanir` — kendi docstring'i *"tek kaynak yapılana kadar"* diyordu; ölçüt artık **fonksiyon nesnesi kimliği** (dosya karşılaştırması iki kabukta yanıltıcı olurdu). Ayrıştırıcı çıpası tek kaynağa taşındı; YAML'lar profil-başına ayrı ölçülmeye devam ediyor.<br>**ÜRÜN DOĞRULAMASI:** tam süit **3176 geçti / 0 düşen** · ruff `--no-cache` temiz · backend EXE **yeniden derlendi**: kod koruması **67 → 70** modül (0 başarısız), PYZ koruma kapısı ✓, sevk ağacı **70/70** ✓, AI hazırlık **16/16** ✓, çalışma-anı koruma 16/16 ✓ · sevk ağacında gövdeler `cv_ortak`ta (130/98/120 KB), profil kabukları **18,9/18,9/43 KB** = gövdenin %15-36'sı → kopya değil · **48/48 ürün senaryosu** yeni artefaktta geçti.<br>⚠️ **EXE sha'sı DEĞİŞMEDİ ve bu DOĞRU:** `ai_hub` PYZ'ye girmiyor (koruma kapısı öyle diyor), `_internal/` altında ayrı sevk ediliyor. İlk bakışta "bayat ikili" sanıldı; ölçüm yanlış artefakta bakıyordu. Değişen `_internal/ai_hub/` ağacı (21:12'de yeniden üretildi, `cv_ortak/` daha önce hiç yoktu). |
| **Kim** | Ben |

### ✅ A3 · Bu oturumun 14 yeni testi CI'ı hiç görmedi (KAPANDI)
| | |
|---|---|
| **Kanıt (ölçüldü)** | `origin/production-hardening`'in **18 commit** önünde · **71 değiştirilmiş + 48 takipsiz** dosya · takipsizlerin **14'ü `tests/` altında** |
| **Neden arıza** | Bu testlerin içinde yarım-göç veri kaybı kapısı var — yani A1'i kapatan kapı. CI'da koşmuyorsa, biri regresyon yaptığında **kimse görmez**. Kapı var ama devrede değil |
| **İş** | Seçerek commit + push → ubuntu/windows matrisi + kapsam ratchet + gitleaks tam geçmiş taraması |
| **Dikkat** | `pre-commit` kurulu (`.git/hooks/pre-commit` var), önbellek dolu → indirme gerekmez. `skip-worktree`'li 4 sır dosyası commit'e **girmemeli** |
| **Kim** | Ben |

### ⛔ A4 · ~~`base-linux.zip` yok~~ — **BU MADDE YANLIŞTI** (2026-09-17)

`base-linux.zip`in yokluğu **arıza değil, KARARDIR.**

`launcher/core/src/manifest.rs` kayıtlı bir **sahip kararı** taşıyor (2026-08-09, Tier 1)
ve yokluğu **kapıyla kilitliyor**:

```rust
assert!(!m.runtimes.contains_key(platform::LINUX_X64),
    "linux-x64 manifest'e geri girdi — o platformda rollout freni ve self-update YOK");
```

Gerekçe (kararın kendi metninden): o platformlarda `layers` yoktu → rollout freni
çalışmıyordu, self-update Windows'a özeldi → kurulan cihaz eski sürümde **kalıcı
kilitleniyordu**. Client artık *"bu platform için paket yok"* deyip **durur**.

**Ölçüldü:** manifest `runtimes: []`, `layers` yalnız `win-x64`; `pemf-update` deposunun
altı release'inin hiçbirinde Linux varlığı yok (0/6).

⚠️ **Önerdiğim çözüm de yanlıştı.** "Workflow'u bir kez koştur" işe yaramaz:
`linux-backend.yml` `permissions: contents: read` + yalnız `upload-artifact` — **release'e
yazamaz**. Linux geri açılacaksa o adım ayrıca eklenmeli (ve bu bir **yayın**tır).

**Bulgu neden yanlış çıktı:** `LAUNCHER_SPEC.md`teki *"Linux client sessizce Windows
base.zip indirir"* uyarısını güncel sandım. O satır **v1 formatının** tarihsel tuzağı;
hemen altındaki **v2 hedefi** (sessiz fallback yok, sert hata) 08-09'da zaten uygulanmış.

Kapı: `launcher/tests/test_linux_runtime_YOKLUGU_karardir.py` · **Kim:** — (iş yok)

### ✅ A5 · Sır koruması taze klonda kurulmuyor (2026-09-16 KAPANDI)
| | |
|---|---|
| **⚠️ DENETİM DÜZELTMESİ** | Denetim §1.3 *"Bayrağı kuran bir script/hook depoda yok"* diyordu — **yanlış**. `build_tools/secrets_backup.py:96-152` restore sonrası `skip-worktree`'yi **kendisi uyguluyor**, üstelik `git exit 128` (dubious ownership) deliği de kapatılmış |
| **Kalan gerçek delik** | Restore **koşmadan** `Secrets.h` elle doldurulursa bayrak yok. O senaryoda tek güvence gitleaks (pre-commit + CI) — çalışıyor ama tek kemer |
| **İş** | `bootstrap.ps1`'e skip-worktree adımı; restore'a bağlı olmasın |
| **Kim** | Ben · **küçük iş** |

### A6 · BLE eşleşme/şifreleme hâlâ yok
| | |
|---|---|
| **Bugünkü durum** | Uzaktan tetiklenen otomatik açılma **kaldırıldı** · yalan `PIN` log'u **kaldırıldı** · `PEMF_BLE_PROVISIONING_ENABLED` kill-switch **eklendi**. Yüzey daraldı |
| **Kalan** | Eşleşme/şifreleme yok, `DEFAULT_BLE_CMD_HMAC_KEY` hiçbir yerde tüketilmiyor (komut imzalama **hiç yazılmamış**) |
| **Neden bugün P0 değil** | ESP bobin sürmüyor (`ESP_COIL_IDS = {8}`, rezerve) |
| **Şartı** | ESP geri bobin sürmeye başlamadan **önce** açılmalı |
| **Kim** | Sahip (kart elimde yok, test edilmemiş kripto yakılmamalı) |

### ✅ A9 · AI modülleri ARALIKLI 500 veriyordu — açılışta `torch` import yarışı (2026-09-20 KAPANDI)
| | |
|---|---|
| **Nasıl bulundu** | E2E'ye AI uçları ilk kez gerçek girdiyle bağlandı (masaüstü `PEMF_AI_Test_Girdileri`). **Aynı kod, aynı girdi, iki koşum:** 1. koşumda 8 uç 200 döndü, 2. koşumda **hepsi 500**. Hiçbir ürün senaryosu bunu göremezdi — onlar AI *hazırlığını* ölçüyor, ardışık *çıkarımı* değil |
| ⚠️ **İLK TEŞHİS YANLIŞTI** | İlk kayıt "iki istek `asyncio.to_thread` içinde birbiriyle yarışıyor" diyordu. **Yanlıştı.** Temiz yorumlayıcıda 3 thread'le eşzamanlı `import torch` **hiç tekrarlamadı** (0 hata). Düzeltmenin ilk hâli `lifespan`e kondu, E2E yeşil verdi — **ve yine şanstı**: bağımsız bir prob aynı arızayı yeniden üretti. "E2E yeşil" tek başına kanıt değildi |
| **GERÇEK kök neden (`sys.meta_path` izcisiyle ölçüldü)** | `1.500 sn  ai-warmup   ai_hub.inference_cat_sound`<br>`1.547 sn  MainThread  torch`<br>`backend_service.main()` → `_start_ai_warmup_safe()` **uvicorn'dan ÖNCE** `ai-warmup` daemon'ını başlatıyor; ses modülü de `import torch` yapıyor. İki taraf aynı anda kurarken biri yarım modülü `sys.modules`'tan siliyor → `_bootstrap.py:699 sys.modules.pop(spec.name)` → **`KeyError: 'sympy.assumptions.cnf'`**. ⚠️ Modül adı **koşumdan koşuma değişiyor** (`sympy.external.ntheory` de görüldü) — yarış imzası. torch yarım kalınca süreç boyunca HER `import torch` `NameError: name '_C' is not defined` verir: **tek zehirli import tüm AI'yı öldürüyor** (tek koşumda 38 kez) |
| **Neden teşhis bu kadar zordu** | Isıtmanın kendi `except` dalı hatayı `logger.info("AI ısıtma atlandı: %s", e)` ile yutuyordu → logda *"AI'sız kurulum olabilir"* görünüyordu. `exc_info` olmadan kök neden **görünmüyordu**; ilk zincir ancak yutma açıldıktan sonra çıktı |
| **Etkilenen** | `kidney_ct` · `landmark` · `segmentation` · `reticulocytes` · `cat_organ` · `em_petri` · `scratch` — **klinik modüller dahil** |
| **Saha etkisi** | Analiz *"... model hatası"* ile düşer, operatör sebebi göremez. Tekrar denemek çoğu zaman çalışır → "bazen oluyor" diye geçiştirilmeye açık. ⚠️ Bobin sürmez, hasta güvenliği riski YOK; kayıp **tanı erişilebilirliği** |
| **Sahip kararı** | Seçenek **C: ısıtma + kilit** (2026-09-20). Isıtmayı *kaldırmak* değil **serileştirmek** — `ai-warmup` 2026-08-27 saha bildirimiyle eklenmişti (ilk analiz 32,8 sn), silinmesi o arızayı geri getirirdi **24-12 (SHP-15 / INC-D-21):** yara modelinin açılış ısıtması kalktı — modül açılınca ısınır (`scratch/isit`), 15 dk kullanılmayınca bırakılır; `ai-warmup` ve kilit aynen. |
| **Düzeltme** | `apps/backend/utils/agir_import.py` (yeni): süreç-geneli tek `_KILIT` (**RLock** — ağır modüller birbirini import eder, düz Lock kendini kilitlerdi) + `torch_isit()`. Bağlananlar: `backend_service.main()` **`_start_ai_warmup_safe()`ten ÖNCE** (asıl düzeltme) · `ai-warmup` thread'inin kendi import'u · `lifespan` (idempotent, geç yolları korur) · `_get_or_load_model` artık **aynı** kilidi kullanıyor (ayrı `threading.Lock()` kaldırıldı) · `_modul_hazir_mi` derin probu · `ai_hub` tarafında `_cell_import`. ⚠️ Kilit **zaman aşımlı**: alınamazsa import KİLİTSİZ yapılır + UYARI — klinik cihazda donmak 500'den kötüdür. ⚠️ `ai_hub` bağımsız kalır (GPU mikroservisi): kilit `try/except` ile **varsa** kullanılır |
| **Kapı** | `backend/server/tests/test_agir_import_YARIS_YOK.py` (13 test). ⚠️ Asıl iddia **SIRA**, varlık değil: çağrının var olması hiçbir şey kanıtlamaz, `_start_ai_warmup_safe`in altına kayarsa arıza aynen döner — sıra AST'den okunur. Davranış testleri çıpayı gerçek kilide pinler (serileşme · reentrans · zaman aşımında DONMAMA · idempotenslik). **12 mutasyon, 12'si de kırmızı** |
| ⚠️ **ÖLÇÜM ARACIMIN KUSURU — aynı turda 2. sahte yeşil** | E2E'nin AI etiket iddiası `json.dumps(b).lower()` içinde alt-dize arıyordu. `kidney_ct` yanıtı **her zaman** `class_counts: {"Kidney Stone": 0, "Kidney": 2, "Kidney Cyst": 0}` taşıyor → anahtarlar sabit. Sonuç: 07a/07b'nin "geçti"leri **herhangi bir görselle** geçerdi (SAHTE YEŞİL), 07c'nin "kaldı"sı **herhangi bir görselle** kalırdı (SAHTE KIRMIZI). Ölçüt **sayıya** bağlandı (`_sinif_sayaclari` + `_etiket_var`), uzun base64 blob'ları elenir. Kanıt: eski yöntem üç görselin üçüne de `stone=True` diyordu; yenisi `False/True/False` |
| **Ürünün gerçek davranışı (ölçüldü)** | Böbrek CT modeli üç README beklentisini de **doğru** veriyor: taş → `stone:1`, kist → `cyst:1`, normal → `stone:0 cyst:0` + 2 böbrek. Normal taramada bulgu **halüsine etmiyor** |
| **ÜRÜN DOĞRULAMASI — DONMUŞ EXE (2026-09-20 18:40)** | Backend EXE yeniden derlendi (8 dk 1 sn; PYZ koruma ✓ · sevk 70/70 ✓ · AI hazırlık 16/16 ✓ · çalışma-anı koruma 16/16 ✓) ve kurulu sürümün yerine kondu.<br>⚠️ **Metin araması YAPILMADI** (PYZ sıkışık → sahte "YOK"); `CArchiveReader` + `marshal` ile kod nesnesi çözüldü. ⚠️ **Araç önce kanıtlandı** ve **karşıt-kanıt ölçüldü**: aynı araç ESKİ kurulu EXE'de de koşturuldu → **YENİ 9/9 iddia tuttu, ESKİ 0/9**. PYZ TOC `11046 → 11047` (tam +1 = `utils.agir_import`). `backend_service` → `torch_isit` · `api_server` → `_torch_isit` · `ai_router` → `_agir_import` donmuş bytecode'da **var**.<br>**Bayat ikili kapısı:** exit 0'a güvenilmedi — mtime `13:13:37 → 18:29:40`, sha256 `CDBD6979… → B9528EE7…`, boyut `56761005 → 56764025`.<br>**ÇALIŞMA-ANI:** donmuş EXE başlatıldı → log'da `torch ısıtıldı (A9…)`, **`NameError: _C` 0 kez** → üç böbrek CT görüntüsü **3/3 HTTP 200**, sayaçlar doğru (taş `stone:1` · kist `cyst:1` · normal `0/0`), ilk çağrı 0,8 sn (ısıtma tuttu). |
| **Doğrulama** | Bağımsız prob (kaynak kod, izleyici takılı): düzeltme öncesi 3/3 uç **500**, sonrası 3/3 **200** · `e2e_full` **197/197** · birim süiti **3211 geçti / 6 atlandı** · `ruff --no-cache` temiz |
| **SINIF SÜPÜRÜLDÜ (2026-09-21)** | A9'u gizleyen *"loglayan ama kör"* sınıfı tüm backend'de tarandı: `try` ALT SİSTEM açıyor (import/connect/Thread/load) + handler **düşük seviyede** logluyor + `exc_info` YOK + yeniden fırlatmıyor. Bulunan **5**, düzeltilen **4** (`_ai_warmup` · `_scratch_isit_baslat` · `sync_worker._ensure_client` — bulut senkronu sessizce kapanıyordu · `zeroconf_singleton` — `InterfaceChoice.All` geri-düşüşü çok-homed mDNS arızasının bilinen sebebi). 5.'si (`treatment_history_db` aday-anahtar döngüsü) **haklı çıktı**: tek tek denemeler beklenen başarısızlık, toplu sonuç zaten bildiriliyor → gerekçeli muafiyet + muafiyetin hâlâ gerekli olduğunu ölçen test. Mesajlar artık **kaybedilen yeteneği** söylüyor. Kapı: `backend/server/tests/test_loglayan_ama_KOR_handler_YOK.py` (13 test, 6 mutasyon 6'sı kırmızı). ⚠️ Mutasyon **K6** kapının kendi sınırını gösterdi: seviye `warning` kalıp yalnız zincir düşerse yapısal testler göremez — bunu **yalnız çalışma-anı davranış testi** yakalar. |
| **Kim** | Ben |

### A7 · Bulut MQTT kimlik bilgileri — **bilinçli atlandı**
Sahip 2026-09-15'te "boşver" dedi. Adres PUBLIC geçmişte duruyor. Karar kayıtlı, iş kapalı.

### ✅ A8 · Daemon döngüsü KENDİ hata bildirimiyle ölebiliyordu (2026-09-19 KAPANDI)
| | |
|---|---|
| **Kanıt (AST ile ölçüldü)** | Backend'in sonsuz döngülerinin **altısı da** şu şekildeydi:<br>`while True:` → `try: …` → `except Exception:` → `logging.exception("…")` → `time.sleep(N)`<br>Bildirim fırlatırsa `while`dan **çıkılır** ve thread ölür. Yerler: `api_server.py` 875 (`esp-telemetry-watchdog`) · **3684 (`session-watchdog`)** · 3758 (`hardware-sim`) · 3941 (`sensor-persist`) · 4040 (`daily-maintenance`) · `efield_live.py` 198 |
| **Neden arıza** | ~~`logging` fırlatabilir ve bu varsayımsal değil: Windows'ta dönen log dosyası kilitliyse `PermissionError`, disk doluysa `OSError`, handler kapanmışsa `ValueError: I/O operation on closed file`.~~ ⚠️ **ÖLÇÜLEN MODEL (D1.17 · B-1.36 — `apps/backend/utils/dongu_guvenligi.py` docstring'i):** ürünün `RotatingFileHandler` yapılandırmasında kilitli dosyada devir hatası, dolu disk, kapalı handler ve `sys.stderr = None` FIRLATMAZ — `Handler.emit` hatayı `handleError`'a verir, o da yutar. Ölçülen TEK fırlatma: `sys.stderr` KAPALI bir akış nesnesiyken `handleError`'ın kendi yazımı (`ValueError`). Tetik nadirdir ama sonucu yine sessiz thread ölümüdür — koruma bu yüzden KALIR. **Windows dosya-kilidi sınıfı bu depoda aynı oturumda bir kez zaten yaşandı** (karantina taşıma arızası, A-önceki). Ölüm iki hata ister (gövde + bildirim) ama hiçbir yere yazılmaz — yazmaya çalışan şey zaten patlamıştır |
| **En ağır sonucu** | `session-watchdog` seans süresi dolunca **donanım düzeyinde STOP** üretir; kendi belgesi *"firmware keep-alive süreyi her sn tazelediğinden tek başına auto-stop OLMAZ"* diyor. Thread ölürse seans planlanan süreyi **aşar**, hasta o sırada PEMF maruziyetinde kalır ve **hiçbir uyarı çıkmaz** |
| **Nasıl bulundu — ve iddianın SINIRI** | Conftest daemon sızıntısını ölçerken tam süit koşumlarından **birinde** `esp-telemetry-watchdog` süit sonunda yoktu; ikinci koşumda vardı, izole ölçümde 72 sn canlı kaldı. **Tekrar üretilemedi** — yani "bu oldu" denmiyor. AST taraması yolun kodda **altı yerde** var olduğunu gösterdi; kapatılan şey yoldur, gözlem değil |
| **Düzeltme** | `apps/backend/utils/dongu_guvenligi.py` → `dongu_hatasini_bildir()`: önce `logger`, o düşerse ham `sys.__stderr__` (yorumlayıcının orijinal akışı — capture katmanları onu değiştirmez), ikisi de düşerse sessiz. Hangi kanalın çalıştığını **döndürür** (`"logger"`/`"stderr"`/`"sessiz"`) → dallar test edilebilir. `sys.exc_info()` **en başta** kopyalanır, yoksa son çare dalında logging'in hatası orijinalin yerine geçer. 6 nokta bağlandı |
| **Kapı** | `backend/server/tests/test_dongu_hata_bildirimi_OLDURMEZ.py` (bugün 19 test; ilk yazımda 11) — davranış: ~~üç gerçek `logging` hatası~~ üç ENJEKTE `logging` hatası (Windows kilidi / kapalı handler / disk dolu — parametre adları eski modelden kalmadır; gerçek yapılandırmada bunlar fırlatmaz, kapı savunma kolunu ZORLA koşturur — D1.17) + stderr de düşerse + `sys.__stderr__` **None** (donmuş EXE / pythonw). Yapı: AST ile `apps/backend` taranır, çıplak logging **yasak** + **vakum kapısı** (≥5 döngü bulunmalı). ⚠️ Her iki düşme dalı da KOŞTURULUR — bu depoda "except dalına hiç uğranmıyor, süit yine yeşil" arızası yaşandı. **6 mutasyon**, her biri farklı testi vurdu |
| **Kapsam dışı** | `tools/stm32_simulator.py` ×2 aynı şekilde — geliştirme simülatörü, sevk edilmiyor; orada bir döngü ölürse geliştirici anında görür |
| **ÜRÜN DOĞRULAMASI (2026-09-19 15:58)** | Backend EXE **yeniden derlendi** ve düzeltme **sevk edilen artefaktta** ölçüldü.<br>⚠️ **Metin araması YAPILMADI** — PYZ sıkışık olduğu için ham EXE'de metin aramak sahte "YOK" verir (1.9.50 kaydı). `CArchiveReader` + `marshal` ile **kod nesnesi** çözüldü.<br>⚠️ **Araç önce kanıtlandı:** (a) bilinen üç modülü (`servers.live_state` · `utils.path_utils` · `database.db_hatalari`) çözebildiği gösterildi; (b) **aynı araç ESKİ EXE'de koşuldu ve tam bu üç maddeye KIRMIZI dedi** → negatif kontrol, yani yeşil "görünüş" değil fark ölçümü.<br>**Sonuçlar:** `utils.dongu_guvenligi` PYZ TOC'unda **VAR** (TOC 11045 → **11046**, tam +1) · `servers.api_server` donmuş bytecode'u `_dongu_hatasini_bildir`e **atıf yapıyor** · `servers.efield_live` aynı şekilde · beş döngü mesajı da sevk edilen bytecode'da duruyor.<br>**Bayat ikili kapısı:** exit 0'a GÜVENİLMEDİ (bu depoda başarısızken de exit 0 görüldü) — mtime `13:45:32 → 15:58:42`, sha256 `664c2579… → c9b183ac…`, boyut `56756441 → 56758655`.<br>**Build kapıları:** headless guard ✓ · kod koruması 67/67 ✓ · PYZ koruma kapısı ✓ · sevk ağacı 67/67 ✓ · AI hazırlık **16/16** ✓ · çalışma-anı koruma 16/16 ✓.<br>**ÇALIŞMA-ANI:** donmuş EXE başlatıldı → `/api/health` **200** (`status:online`, `core_initialized:true`, `dbReady:true`) → `/api/dashboard-snapshot` 6 sn arayla iki kez örneklendi, **8/8 bobin değişti** → yeniden bağlanan altı döngüden biri (`hardware-sim`) donmuş süreçte **gerçekten dönüyor**. Koşum log'unda traceback YOK. Süreç temiz kapatıldı (aktif seans yoktu). |
| **Kim** | Ben |

---

## B — Ticari olgunluk

| # | İş | Kanıt | Kim |
|---|---|---|---|
| ✅ **B1** | `pyproject.toml`'a `[project]` + `[build-system]`; `apps/backend/controllers/` `scripts/` `build_tools/`'a `__init__.py` | 97 satır, **sıfır** `[project]`/`[build-system]`. Somut maliyeti: `headless_core.py`+`event_bus.py` spec'e **elle** sabitlenmiş (`PEMF_Backend_onedir.spec:401`). IEC 62304 "yazılım öğesi" tanımı için de gerekli | Ben |
| ✅ **B2** | `THIRD_PARTY_LICENSES.md` yenile — **YAPILDI** (26 → 113 bileşen) | 2026-08-10'da donmuş; sonrasında `shap` `grad-cam` `timm` `captum` `celldetection` eklendi. **AGPL'li `ultralytics`** taşıyan üründe eksik envanter = ticari satışta doğrudan risk | Ben |
| ✅ **B3** | `README.md:188` sürüm tablosu — **YAPILDI** (türetmek yerine KALDIRILDI + kapı) | Yazan: `1.9.5 / 1.9.9 / 2.3.3` — gerçek: **1.9.50 / 1.9.51 / 2.3.34**. Aynı README'nin 49. satırı "tablo donmuştu, kaldırıldı" diyor → **aynı tuzak üçüncü kez**. Elle yazıldığı sürece dördüncü kez bayatlar | Ben |
| ✅ **B4** | **KAPANDI (2026-09-18)** — `TreatmentHistoryDB` **93 → 17 metot**, dosya **3530 → 710 satır** (2026-09-18 kaydı; `wc -l` 2026-10-28: 849 — sonraki işlerle büyüdü), 8 karışım modülü | Ölçüt satır değil, tek nesnedeki **yedi sorumluluktu**. `apps/backend/database/thdb_{outbox,denetim,ai_gecmisi,telemetri,pii,sema,seans,bakim}.py` — kümeler metot **adından değil dokundukları tablodan** çıkarıldı. **Karışım (mixin)** seçildi, işbirlikçi nesne değil: `get_treatment_db(...)` her yerden alınıp metotları doğrudan çağrılıyor, işbirlikçiye çevirmek tüm çağrı yerlerini değiştirirdi. Gövdelere dokunulmadı (AST ile bayt bayt). **Yan çıktı:** taşıma, `_DB_ERROR` demetlerinin iki DB modülünde **zaten ayrışmış** olduğunu ortaya çıkardı → `apps/backend/database/db_hatalari.py` tek kaynak. Kapı: `backend/server/tests/test_tedavi_db_bolunmus_KALIR.py` (tavan 22, 4 mutasyon). Doğrulama: süit 3109 · EXE 6/6 iç kapı · **48/48 ürün senaryosu** | Ben |

---

## C — Hijyen (ucuz, toplu yapılır)

| # | İş | Kanıt |
|---|---|---|
| ✅ **C1** | `firmware_cikti/` → `.gitignore` — **YAPILDI** | `.gitignore`'da **yok**, `git status`'ta `?? firmware_cikti/` |
| ✅ **C2** | **KARAR VERİLDİ 2026-09-19 — OLDUĞU GİBİ KALIYOR (sahip).** Ölçüm: `.git` 356 MB, `training_archive/` blob'ları **296 MB (%83)** — dört büyük eğitim CSV'si (70+45+40+32 MB) + `dr_calisma/` (334 dosya). ⚠️ `bin/` KARAR GEREKTİRMİYOR: izlenen kısmı yalnız **8,6 MB** (offline mosquitto + nssm, installer'ın ihtiyacı); diskteki 52 MB'lık `cloudflared` zaten gitignore'lu. ⛔ **Geçmiş yeniden yazma REDDEDİLDİ**: depoyu ~60 MB'a düşürürdü ama tüm commit SHA'ları değişir → force-push → **10 etiket** (`client-app-v1.8.0` "DOKUNULAMAZ" kaydı dahil) ve onlara bağlı Release varlıkları kırılır. Sahada TEK makine kurulu; klon maliyetini fiilen kimse ödemiyor. ⚠️ "Ayrı depoya taşı" da ÇÖZÜM DEĞİL: blob'lar geçmişte kalır, `.git` KÜÇÜLMEZ |
| ✅ **C3** | **KAPANDI 2026-09-19 — SİLİNECEK DİZİN YOK.** Üçüncü ölçüm, üçüncü kez liste yanlış çıktı. 2026-09-17'de altı adayın beşi CANLI ölçülmüştü (`frontend/`→`app.mount("/")` ürünün ana arayüzü · `dema-terapi-simülatörü/`→`/simulator` + spec datas · `web_static/`→spec datas · `lattekurulum/`→`build_installer.ps1` VC++ redist · `website/`→kendi README'si "silme, bırak" kararını taşıyor) ve `tools/ci/tests/test_silinecek_sanilan_dizinler_CANLI.py` yazılmıştı. **2026-09-19'da yedinci aday `ai/` ölçüldü ve bu satırın kendi iddiası ÜÇ yerden yanlış çıktı:** (1) `ai/config.py` 349 değil **376** satır — iddia yazıldığında bile bayattı; (2) `ai/hybrid_recommender.py` ÜRETİMDEN çağrılıyor → `apps/backend/servers/api_server.py` içinde fonksiyon içi `from ai.hybrid_recommender import get_literature_recommendation` (satır numarası kayar — sembolle arayın; 2026-09-19'da :2451); (3) `config.py` "sıfır import" değil, `ai/__init__.py:23` → `from . import config` ile **yükleniyor** — doğru ifade "sembolleri üretimde KULLANILMIYOR". ⚠️ Neden kaçmış: üretimdeki import **fonksiyon içinde** (8 boşluk girintili), modül-başı tarayan bir ölü-kod aracı GÖRMEZ. Koruma bugüne kadar TESADÜFİdi (bir test paketi modül düzeyinde import ediyordu); kapıya 3 test + tanı testi eklendi · **4 mutasyon** |
| ✅ **C4** | Bayat belgeler — **YAPILDI** (bayat olan belgeler değil, ETİKETLERİ) | `PEMF_SISTEM_RAPORU.md` (2026-03) · `RUNBOOK.md` (08-15, ESP sökülmesi sonrası güncellenmemiş) · `frontend_version.json` (2026-06-27) · `LAUNCHER_SPEC.md` (07-29, launcher o gün 1.9.9'du) |
| ⛔ **C5** | **YAPILAMAZ** + **DİSK KARARI 2026-09-19: OLDUĞU GİBİ KALIYOR (sahip).** Ölçüm: `release_assets` 7,6 GB · `launcher/target` 6,9 GB · `PEMF_BUILD` 5,4 GB ≈ **20 GB** — ama **hepsi gitignore'lu**, yani klonu ve CI'yı HİÇ etkilemiyor, yalnız bu makinenin diskinde. `launcher/target` taşımak donmuş `launcher.yml`i kırar (yalnız `launcher-v*` etiketiyle koşar → doğrulanamaz). ⚠️ `release_assets` zaten SİLİNEMEZ: AI model ağırlıklarının TEK kaynağı |

---

## Sıra — ve neden bu sıra

| # | Adım | Neden burada |
|---|---|---|
| **1** | **A3** commit + push, CI yeşil | Bundan sonraki her düzeltme bu kapılardan geçecek. Kapı devrede değilken yapılan düzeltme **doğrulanmamış** düzeltmedir |
| **2** | **A1** göç birleştirme | En yüksek gerçek risk; bir kez zaten zarar verdi |
| **3** | **A2** CV kopyaları | Aynı sınıf, geometri hesabı |
| **4** | **A5** + **C1** | İkisi de küçük; aynı commit'te gider |
| **5** | **B1** paket sınırları | Klasör taşımanın **ön şartı** |
| **6** | **B2** + **B3** | Ticari risk; ucuz |
| **7** | **A4** base-linux | Workflow koşturma gerektiriyor |
| **8** | **C2–C5** hijyen | Toplu |
| **9** | **Klasör düzeni** F1→F6 | 🟡 **F1a+F1b BİTTİ 2026-09-18**; kalan 5 alt faz bloke — aşağı bak |
| **10** | ~~**B4** dev dosya bölme~~ | ✅ **KAPANDI 2026-09-18** (sıradan önce yapıldı; ön şartı B1'di, o da bitmişti) |

> ### ✅ Klasör düzeni — KAPANDI 2026-12-27 (C planı; güncel düzen [`KLASOR-YAPISI-PLANI.md`](KLASOR-YAPISI-PLANI.md))
>
> Aşağıdaki tablo ilk planın fazlarıdır; satırlardaki `apps/…`, `ai_hub/`, `tests/` adları o günkü adlardır.
>
> | Faz | Engel |
> |---|---|
> | ~~F1a `pemf-vet-web/`→`apps/web`~~ | ✅ **BİTTİ 2026-09-18** — sahip Vercel panosundaki `rootDirectory`yi güncelledi, taşıma yapıldı, `site-ci` + deploy yeşil |
> | ~~F1b `pf/`→`apps/ui`~~ | ✅ **BİTTİ 2026-09-18** — engel VS Code değil **Java** idi: `redhat.java` dil sunucusu + Gradle daemon'ları öldürülünce `git mv` geçti (editör kapatılmadı). ⚠️ Dizin adı **beş** ayrı biçimde geçiyordu; beşincisini (`build_mac.sh`teki yalın `cd pf`) hiçbir kapı görmedi → `tools/ci/tests/test_tasinmis_dizin_calisan_kodda_YOK.py` yazıldı |
> | F2 `launcher/` · F6 çıktılar | ⛔ **YAPILMADI**: C planı `launcher/` klasörünü kökte bırakır; `PEMF_BUILD/` depo klasöründe durur, git'te izlenmez. ~~`launcher.yml` yolları sabit + yalnız `launcher-v*` etiketiyle koşar → doğrulanamaz~~ |
> | ~~F3 `ai/hub`~~ | ✅ **BİTTİ 2026-12-27** (C9): `backend/ai/src/pemf_ai` — import adı da `pemf_ai`; model verisinin `ai_hub/…` adları DEĞİŞMEDİ |
> | ~~F3 `ai/service`~~ | ✅ **BİTTİ 2026-12-27** (C9): `backend/ai/src/pemf_ai_service` (Docker dağıtımı Y344 ile emekli) |
> | ~~F4 `apps/backend`~~ | ✅ **BİTTİ 2026-09-18.** Sahip kararı: **klasör taşındı, import kökü DEĞİŞMEDİ** (`from utils.x import y` aynen duruyor). Ölçülen gerekçe: tam paketleme (`pemf_backend.*`) 271 dosyada 1140 import ifadesi yeniden yazmayı ve PYZ/`hiddenimports`/kod-koruma zincirini yeniden ölçmeyi gerektirirdi; kazancı (üst-düzey `utils` adının global olmaması) ise **638 site-package arasında bugün HİÇBİR çarpışma olmadığı ölçüldüğü için** teorikti. Tesisat 4 yerde: `apps/backend/backend_service.py`, `tests/conftest.py`, iki spec `pathex`, + `pyproject` `package-dir`. ÖN ŞART (kök çıpası) da bitti 2026-09-18: 13 yerde depo kökü SABİT DERİNLİKLE (`parents[1]`) bulunuyordu; taşımada iki seviye kayar ve hepsi aday listesi olduğu için **sessizce** yanlış yola düşerdi (`bin/cloudflared`, 640 MB model, bulut sırrı, `VERSION`). Tek kaynak `kaynak_kokunu_bul(__file__)`; kapı `backend/server/tests/test_kok_capasi_derinlikten_bagimsiz.py` (7 mutasyon) |
> | ~~F5 `tools/`~~ | ⛔ **İPTAL — sahip kararı Y27** (klasör taşıma riski): `tools/` üçe BÖLÜNMEDİ ve bölünmeyecek — `tools/build` · `tools/gates` · `tools/ops` YOK (ölçüldü, D6.41; 2026-12-26'da C planının C5 aşaması `scripts/` + `build_tools/` + kök `i18n/`'i başka bir düzenle `tools/{build,ci,dev,i18n,release}` altında topladı — F5'in üçlü bölünmesi değil). ~~✅ **KAPANDI 2026-09-21.**~~ O gün kapatılan iş F5 değil, aynı turdaki **belge bağlantı onarımıydı**: ⚠️ "77 betik" iddiası BAYATMIŞ: sınıflandırma önceki turlarda zaten yapılmış (`scripts/` 43 · `build_tools/` 21 · `tools/` 10 = 74). Ölçülen GERÇEK kalıntı **belge çürümesiydi**: depodaki **244 yerel bağlantının 54'ü KIRIKTI** (%22) ve örüntü tekti — `../utils/README.md`, `../servers/README.md`, `../docs/ARCHITECTURE.md`, hepsi **F1–F4 taşımalarının artığı**. Kod tarafında aynı sınıf üç kez ısırmıştı (beş-biçimli dizin adı · betiğin kendi konumunu kırması · F4'ün `tools/e2e_*.py`yi iki gün ölü bırakması), belge tarafı **hiç ölçülmemişti**. 54→**0** (⚠️ 2026-10-10 D4.01: bu "0" geliştirme makinesinin ÇALIŞMA AĞACINDA ölçülmüştü — temiz klonda 10 bağlantı + 3 dizin haritası girdisi izlenmeyen yerel dizinlere gidiyordu; kapı artık hedefi `git ls-files` kümesinde çözer, bağlantılar onarıldı). Ayrıca `tools/README.md` STM paketini "88 bayt" diyordu (kaynak: `assert PKT_SIZE == 121`, 2026-09-10 5→7 bobin) ve kök README'nin dizin haritasında `icon_master/` hayalet satırı duruyordu (`862219f`'te silinmişti). Kapı: `tools/ci/tests/test_readme_baglanti_ve_sayi_BAYATLAMAZ.py` (9 test, 4 mutasyon 4'ü kırmızı; M4 ters yönü de kapatıyor: kaynak değişip belge kalırsa da kırmızı). |

> ### 🟡 BÜYÜK ÖLÇÜDE KAPANDI — ARALIKLI KIRMIZI: `test_anahtar_uyusmazligi_karantina`
>
> `test_KRITIK_TEDAVI_GECMISI_eski_anahtarda_backendi_OLDURMEZ` **tam süitte iki kez düştü**,
> ama tekrarlanmıyor. Ölçülenler:
>
> | Koşum | Sonuç |
> |---|---|
> | Tek başına (dosya) | ✅ 16/16 |
> | Alfabetik komşuluk (`test_ac*` + `test_ai_*` + `test_al*` + kendisi) | ✅ 386 passed |
> | Tam süit — 1. kez (F4 ÖNCESİ) | ❌ düştü |
> | Tam süit — 2. kez (F4 sonrası, ruff düzeltmesiyle) | ❌ düştü |
> | Tam süit — 3. kez (aynı ağaç, hemen ardından) | ✅ 3129 passed |
>
> ⚠️ **F4 taşımasının getirdiği bir şey DEĞİL** — ilk düşüş taşımadan önceydi ve bu turda
> dosyaya hiç dokunulmadı. `pytest-randomly` KURULU DEĞİL, yani sıra belirlenimci; dolayısıyla
> aralıklılık **sıradan değil, zamanlama/kaynak** kaynaklı (bu deponun bilinen daemon-bekçi
> sızıntısı sınıfı: `test_estop_bekci`, `test_ack_bekcisi` kayıtlarına bakın).
>
> ### 🔬 2026-09-19 AVI — ELENENLER (yarına devir; baştan kovalamayın)
>
> | Deney | Sonuç | Ne eledi |
> |---|---|---|
> | Tek başına | 16/16 ✅ | Testin kendisi bozuk değil |
> | 44 dosyalık **tam önek** (koşma sırası) | 395 ✅ | Önceki testlerin koşması TEK BAŞINA sebep değil |
> | **Tam toplama** + yalnız bu test (`-k`) | ✅ | Modül import yan etkileri TEK BAŞINA sebep değil |
> | `gc.collect` devre dışı + karantina | ✅ | ⚠️ "Tutamaç GC'ye kadar tutuluyor" hipotezi **YANLIŞ** |
>
> ⚠️ Kırılma için **hem tüm modüllerin import edilmesi hem önceki testlerin koşması** gerekiyor;
> `pytest-randomly` KURULU DEĞİL (sıra belirlenimci) → aralıklılık **zamanlama/kaynak** kaynaklı.
>
> ✅ **AV SIRASINDA BULUNAN GERÇEK ÜRÜN ARIZASI (kapandı, `d732b0f`)**: açık bir OKUYUCU
> karantinayı düşürüp cihazı tuğlalaştırıyordu (Windows). Bütçe 0,75 sn → 6 sn.
> Bu, aralıklı testi de sağlamlaştırmış **olabilir** ama KANITLANMADI — düzeltmeden sonra
> yalnız 2 yeşil tam koşum var, tarihsel oran 2/5 idi. **"Çözüldü" demek için kırmızının
> yeniden üretilip düzeldiğinin GÖRÜLMESİ gerekir.**
>
> ### 📊 2026-09-19 SONUÇ — 8 ARDIŞIK YEŞİL (kapatılmadı, ORAN daraltıldı)
>
> Düzeltmeden (`d732b0f`) sonra temiz ağaçla **6 tur** tam süit koşuldu; hepsi
> **3133 passed / 0 kırmızı** (12:06→12:44). Önceki 2 yeşille birlikte **8 ardışık**.
>
> | Dönem | Koşum | Kırmızı | Oran |
> |---|---|---|---|
> | Düzeltme ÖNCESİ | 5 | 2 | %40 |
> | Düzeltme SONRASI | 8 | 0 | 0 |
>
> ⚠️ **İSTATİSTİK DÜRÜST OKUNMALI.** Oran hâlâ %40 olsaydı 8 ardışık yeşilin olasılığı
> `0,6⁸ ≈ %1,7` — yani eski oran pratikte DIŞLANDI. Ama bu SIFIR demek DEĞİL: oran %10
> olsaydı 8 yeşil görme olasılığı %43'tür, veri bununla da tamamen uyumludur.
>
> ✅ **NEDENSEL ZİNCİR (yalnız korelasyon değil):** test tam da karantinanın OLUP
> OLMADIĞINA bakıyor → açık bir OKUYUCU'nun karantinayı düşürdüğü deterministik
> kanıtlandı → o dosyaya dokunan sızmış daemon'lar (`daily-maintenance` `shutil.copy2`,
> `sensor-persist`) conftest tarafından TEMİZLENMİYOR (yalnız `start-ack-*`/`estop-ack-*`
> temizleniyor) → bütçe genişletilince 8/8 yeşil.
>
> ### 🔴 2026-09-20 — **14. KOŞUMDA KIRMIZI GELDİ ve YIĞIN İZİ ALINDI**
>
> 13 ardışık tam süit yeşilden sonra 14.'de kırmızı — ama **başka bir testte**:
> `test_at_rest_encryption_rollout.py::test_KRITIK_mevcut_duz_metin_klinik_GOCER_ve_veri_KORUNUR`
> → `AssertionError: goc sirasinda SEANS kayboldu` (`assert [] == ['GocenHasta']`).
> Kaydın istediği **tam `--tb=long` çıktısı ilk kez saklandı** (önceki iki düşüşte `tail` ile
> kesilmişti). Zincir artık görünür:
>
> | # | Yer | Olay |
> |---|---|---|
> | 1 | `sqlcipher_util.py:618` | `os.remove(enc_tmp)` → **PermissionError [WinError 32]** ← **BAŞLATICI**, hiç tekrar yok |
> | 2 | `sqlcipher_util.py:668` | `_tasi_yeniden_dene` → *"5 denemede basarisiz"* |
> | 3 | göç | **İPTAL** — düz metin korundu (**doğru davranış**) |
> | 4 | çağıran | Düz-metin DB'yi *"yanlış anahtar"* sayıp **KARANTİNAYA** aldı → geçmiş BOŞ göründü |
>
> **KÖK: aynı kural İKİ yerde, ayrı bütçelerle** — bu deponun tekrar eden sınıfı.
> `_kilit_direncli_tasi` 24 × 0,25 = **6,0 sn** (2026-09-19'da genişletildi) · `_tasi_yeniden_dene`
> 5 × artan = **2,0 sn** (dokunulmamıştı) · `os.remove(enc_tmp)` **korumasız**. Dün biri
> genişletildi, diğeri unutuldu; 13 yeşil o yüzden yanıltıcıydı.
>
> ✅ **YAPILDI:** bütçe `_KILIT_BUTCESI_SN` ile **tek kaynağa** bağlandı (ikisi de 6,0 sn) ·
> yeni `_kilit_direncli_sil()` ölçülen başlatıcıyı kapatıyor · `_tasi_yeniden_dene`'nin artan
> beklemesi **sabite** çevrildi (24 × artan olsaydı ~75 sn sürüp açılışı kilitlerdi).
> Kapı: `backend/server/tests/test_karantina_okuyucu_tuglalastirmaz.py` · **5 mutasyon**.
> ⚠️ Mutasyon kapının bir kusurunu buldu: `deneme=8, bekleme_s=0,75` de tam 6,0 eder ve
> değer-eşitliği iddiaları geçer — ama değer artık sabitten gelmez. Varsayılanların
> **sabitin adı** olduğu ayrıca **yapısal** olarak pinlendi.
>
> **DÜZELTME SONRASI ÖLÇÜM (2026-09-20):** 5 ardışık tam süit, **5/5 yeşil** (her koşumda
> 3180 geçti, 0 düşen; her koşumun TAM `--tb=long` çıktısı saklandı).
> ⚠️ **Bu sayıyı öncekilerle TOPLAMA** — kod değişti, sayaç sıfırlandı. 5 yeşil tek başına
> yalnızca %40'lık bir oranı ~%92 güvenle dışlar, zayıftır. **Asıl kanıt sayı değil,
> MEKANİZMA:** düşüşün kök nedeni yığın iziyle görüldü, kapatıldı ve 5 mutasyonla kilitlendi.
> Önceki 13 yeşil tam da bu yüzden yanıltıcıydı — mekanizma bilinmeden sayılmıştı.
>
> ✅ **SAHİP KARARI VERİLDİ 2026-09-20 — "karantinaya ALMA, açma da" (adım 4 YAPILDI):** göç iptal olunca çağıran, **düz-metin** DB'yi
> karantinaya alıyordu: dosya `.acilamadi-TARIH` olarak yeniden adlandırılıp **yerine boş şema**
> kuruluyordu (`_semayi_kur`). Yani klinik geçmişi boş görür **ve yeni seanslar boş DB'ye
> yazılmaya başlar** — kurtarma artık "geri adlandır" değil **BİRLEŞTİRME** işidir. Oysa bu bir
> anahtar uyuşmazlığı **değil**, *"göç henüz olmadı"* durumudur; göçün kendi mesajı da
> *"sonraki açılışta yeniden denenecek"* diyor.
>
> **YENİ DAVRANIŞ:** dosyaya **dokunulmaz**, açılmaz, çağırana `GocBekliyorHatasi` verilir.
> Sonraki açılış göçü yeniden dener; başarılı olunca **tüm geçmiş kendiliğinden** geri gelir.
> ⚠️ **Cihaz açılmaya devam eder** — istisna `RuntimeError` türevi ve üstteki sarmallar
> (`api_server._get_treatment_db`: *"DB hatasi seansi/donanimi DURDURMAZ"* ·
> `backend_service._initialize_database_safe`) onu zaten yakalıyor.
>
> ⚠️ **KORUMA `karantinaya_al`IN İÇİNE KONDU** — çağıran başına değil. İki çağıran var
> (`patient_database.py:239` · `treatment_history_db.py:537`) ve bu depo "aynı kural iki yerde →
> sessizce ayrıştı" arızasını **dört kez** yaşadı; üçüncü kopya açılmasın diye karar tek yerde.
>
> **Prob İKİ koşul arar:** SQLite başlığı (`SQLite format 3\0` — şifreli dosyada YOK) **ve**
> `sqlite3` ile `sqlite_master` okunabilmesi. ⚠️ Başlık şart: **0 baytlık** dosyayı
> `sqlite3.connect` sorunsuz açar ve istisna atmaz; yalnız prob kullanılsaydı boş dosya
> "düz-metin" sayılır, karantina hiç çalışmaz ve cihaz toparlanamazdı.
>
> Kapı: `backend/server/tests/test_duz_metin_db_KARANTINAYA_ALINMAZ.py` (10 test) · **6 mutasyon**.
> ⚠️ Mutasyon (G4) bir testin **vakum** olduğunu gösterdi: prob'un bağlantıyı kapattığını
> ölçtüğünü sanıyordum, ama **CPython refcount'u** fonksiyon çıkışında zaten kapatıyor —
> `close()`'u silen mutasyon yeşil geçti. Test, bağlantıya **dışarıdan referans tutacak**
> şekilde yeniden yazıldı; artık gerçekten gözlemliyor.
> Karşıt-kanıtlar: şifreli/bozuk dosya **hâlâ** karantinaya alınır · boş dosya alınır ·
> olmayan dosya `None` döner (davranış değişmedi).
>
> 📌 ~~KALAN İŞ: conftest teardown'ı `_start_background_threads` daemon'larını durdursun~~
> → **ÖLÇÜLDÜ 2026-09-19, YAPILMAYACAK.** Tam süit, daemon thread'lerinden yapılan HER
> yan-etkili çağrıyı (`_stop_session_coils` · `_push_notification` · `_bildir_teyitsiz_stop`
> · `_mqtt_publish`) o an koşan teste atfeden bir pytest eklentisiyle iki kez koşuldu:
> **7 çağrının 7'si de `session-watchdog`tan ve 7'si de o bekçiyi BİLEREK sınayan üç teste**
> düştü (`test_session_watchdog` + `test_session_stop_dogrulama` ×2). `sensor-persist`,
> `daily-maintenance`, `esp-telemetry-watchdog`: **sıfır** çağrı. Yani daemon'lar süit sonuna
> kadar CANLI kalıyor (sızıntı gerçek) ama **yabancı hiçbir testi kirletmiyor** — maddenin
> dayandığı zarar GÖSTERİLEMEDİ. ⚠️ Buna karşılık `_session_duration_watchdog` bir **hasta
> güvenliği** döngüsüdür; ona "dur" bayrağı eklemek, yanlış kurulursa seansın süresini
> aşmasına yol açar. Kanıtsız bir iyileştirme için o riske girilmedi. Kırmızı bir daha
> görülürse `--tb=long -rf` çıktısının TAMAMI saklanmalı (koşum sırasında depoya DOKUNMA —
> `inspect.getsource` satır kayması).
>
> ⚠️ **ÖLÇÜM ARACININ KENDİSİ BİR KAPIYI KIRDI** — ve sınıfı tanıdık. Eklentinin ilk hâli
> `_mqtt_publish`'i çıplak sarmalıyordu; `firmware/tests/test_plan_a_deadman.py:345` o fonksiyona
> `inspect.getsource` uyguluyor ve SARMALIN kaynağını okuyup kırmızı döndü. Test tek başına
> yeşildi → kırmızı üründe değil, ölçüm aracındaydı. `functools.wraps` (`getsource` →
> `unwrap` zincirini takip eder) ile düzeltildi ve düzeltme o test tekrar koşturularak
> kanıtlandı. **Bu ölçüm turu, aşağıdaki A8'i ortaya çıkardı.**

> ⚠️ **TEŞHİS EKSİK: yığın izi YOK.** İki düşüşte de çıktı `tail` ile kesilmişti. Bir sonraki
> tam süitte bu test düşerse **çıktının tamamı saklanmalı** (`--tb=long -rf > dosya`), yoksa
> aynı boşluğa yine düşülür. "Kararsız test" deyip geçmek bu depoda bir kez gerçek veri
> kaybına yol açtı (bkz. yarım göç kaydı).

> ### ✅ SINIF TARAMASI — "kurtarma yolunun KENDİSİ tuğlalaştırıyor" (2026-09-19, BİTTİ)
>
> Dünkü bulgu tek bir hata değil, bir SINIF işaret ediyordu. `apps/backend` altındaki
> kurtarma/yedek/göç adlı fonksiyonlarda **17 `raise` noktası** AST ile tarandı ve her biri
> çağrı yerinden ölçülerek sınıflandırıldı:
>
> | Desen | Yer | Karar |
> |---|---|---|
> | `karantinaya_al(...) is None` → `RuntimeError` | `treatment_history_db:538` · `patient_database:240` | 🔴 **TUĞLALAŞMA** — tek gerçek örnek, `d732b0f` ile kapandı (bütçe 0,75→6 sn) |
> | `_tasi_yeniden_dene` → `raise` | `sqlcipher_util:339` | ✅ **BİLEREK**: çağıran GERİ ALMA yapıyor (`:668-680` ölçüldü); düşerse orijinal yerine konur, o da düşerse operatöre "elle geri koyun" denir |
> | `get_sqlcipher_key` / `secrets_manager` fail-closed | 5 yer | ✅ **SAHİP KARARI** — sır çözülemeyince AÇILMAMAK kasıtlı (veri sağlam kalsın). DOKUNMA |
> | `ai_router._decode_image` vb. | 3 yer | ✅ İstek düzeyi hata, cihaz düzeyi değil |
>
> ⚠️ Bu sınıf depoda ÖNCE de görülmüş: `_tasi_yeniden_dene` docstring'i 2026-09-13'te
> `test_ikinci_acilis_yeniden_GOCMEZ`in aynı kilit/GC zamanlaması yüzünden aralıklarla
> düştüğünü kaydediyor. Yani "aralıklı test ← dosya kilidi" bu depoda tekrar eden bir desen.
>
> 📌 SONUÇ: başka tuğlalaşan kurtarma yolu YOK. Tarama tekrar edilmesin.

> ### 📌 LattePanda (saha makinesi) — UZAKTAN yapılabilir ölçümler · SONRAYA
>
> **Durum (sahip, 2026-09-18):** *"yayın öncesi firmware + main.c kodu var o cihazda,
> çalışır durumda"* → acil değil, sıraya alındı.
>
> ⚠️ **Ölçüldü (LattePanda'da koşturuldu):** CubeIDE 1.17.0 ile gelen **iki araç da yerinde** —
> `arm-none-eabi-gcc.exe` (gnu-tools-for-stm32 **12.3.rel1**) ve `STM32_Programmer_CLI.exe`
> (cubeprogrammer **win32_2.2.0**). Planın §2.1'i sahada doğrulandı.
> Klasör adları sürüm eki taşıyor → yol **sabit yazılamaz, glob ile aranır** (plan bunu söylüyordu).
>
> Sıra geldiğinde koşturulacaklar (hepsi tek komut, uzaktan analiz edilebilir):
>
> | # | Ne ölçer | Komut |
> |---|---|---|
> | 1 | **Sahadaki STM hangi firmware'i koşuyor** (kaç kanal) | `python scripts/stm_firmware_kimligi.py` |
> | 2 | Saha cihazının sağlık tablosu — sürüm · `stmUyumlu` · `atRestEncrypted` · `dbReady` · `tunnelUrl` | `curl http://127.0.0.1:8000/api/health` |
> | 3 | §4 Cloudflare NAMED tünel (hâlâ ⏳) | yukarıdaki `tunnelUrl` — ⚠️ backend **launcher'dan** açılmış olmalı, aksi hâlde ölçüm yanıltır |
> | 4 | ST-Link gerçekten görünüyor mu (yakma ön şartı) | `& $prog -l` (`$prog` = glob ile bulunan `STM32_Programmer_CLI.exe`) |
>
> ⚠️ **Uzaktan YAPILAMAZ:** §9 firmware `[FIX-1c]` duty geçişi tezgâh doğrulaması (osiloskop +
> akım probu). Bu fizikseldir. (Doz kalibrasyonu 2026-09-21'de sahip kararıyla KALDIRILDI.)

**Sahip tarafı (bende yapılamaz):** A6 BLE eşleşme · S3 reflash. ⚠️ STM reflash artık OTOMATİK (firmware güncellemesi); doz kalibrasyonu KALDIRILDI (sahip kararı 2026-09-21)
(⚠️ tepe-tepe `pp_x = XP−XN`) · 164 senaryoluk saha listesi · Vault kurtarma setini makine dışına
alma · Cloudflare NAMED tünel · firmware satürasyon tezgâhı · 72 saatlik soak · iOS/EAS →
[`SAHA-ISLERI-REHBERI.md`](SAHA-ISLERI-REHBERI.md)

**Yayın:** ⛔ DONDURULDU — sahip "yayınla" demeden manifest/release koşturulmaz.

---

## ✅ Kapananlar — 2026-09-15 oturumu

| # | İş | Nasıl doğrulandı |
|---|---|---|
| **A3** | 12 commit push edildi, CI yeşil | `lint` · `security-audit` · `frontend-ci` · `critical-path-tests` dördü de yeşil. Yayın **yok** — release üreten üç workflow yalnız etiketle çalışıyor, ölçüldü |
| **A1b** | Bayrak adı ayrışması | Ortak `duz_metin_yedegi_emanete_al_mi()`; kanonik `PEMF_KEEP_PLAIN_BACKUP`, eski ad uyarıyla okunmaya devam. `device.env` + launcher `install.rs`. 6 mutasyon |
| **A1b-2** | ⛔ Hasta DB emanet yolu **fail-open**'dı + log yalan söylüyordu | `lock_down_file` dönüşü atılıyordu; ACL tutmasa bile korumasız `.plain.bak` diskte kalıyor, log "ACL-kilitli" diyordu. Davranışsal kapı + 4 mutasyon |
| **A1b-3** | Log seviyesi asimetrisi | Silme düşerse hasta DB `warning`+"önerilir" → `error`+"ELLE SİLİN" (tedavi DB ile eşitlendi) |
| **A1 (1/2)** | Yedek politikası kuyruğu tek fonksiyona | `goc_sonrasi_yedek_politikasi()`. 5 mutasyon |
| **A1 (2/2)** | Göç **gövdesi** tek uygulamaya | `treatment_history_db` artık delege ediyor. İki fonksiyon **357 → 161 satır**. 7 mutasyon |
| **C1** | `firmware_cikti/` yoksayıldı | `git check-ignore` + dosya-düzeyi istisnaların hâlâ sonda olduğu doğrulandı |
| **(yan)** | gitleaks Türkçe "API" yanlış alarmı | K-**API**-LANIYOR; muafiyet değer biçimine, 3 mutasyon |
| **(yan)** | jest 5 sn zaman aşımı soğuk CI'da yetmiyordu | `testTimeout: 20000` + üst sınır kapısı, 5 mutasyon |

**Ders:** denetim "göç kodu beş yerde" diyordu; ölçünce **tek gerçek kopya** çıktı ama o kopya
**üç ayrı yerden ayrışmıştı** ve üçü de denetimde görünmüyordu. Kopyalamanın maliyeti
"okuması zor" değil — **sessizce ayrışan davranış**.

**Bu oturumda kırılan 10 kapının hiçbiri silinmedi:** hepsinin niyeti korunup çıpası taşındı ve
taşınan çıpaların körleşmediği mutasyonla kanıtlandı.

### 2026-09-16 turu — A5 · B3 · B2

| # | İş | Ölçüm | Kapı |
|---|---|---|---|
| **A5** | `skip-worktree` koruması yalnız *restore* akışında uygulanıyordu; taze klon korumasızdı | Denetim §1.3'ün *"bayrağı kuran script yok"* iddiası **yanlıştı** — vardı, ama yalnız restore'da | `secrets_backup.py sir-korumasi` alt komutu + `bootstrap.ps1` 5c adımı · **6 mutasyon** |
| **B3** | README sürüm tablosu **üçüncü kez** bayatlamıştı (`1.9.5/1.9.9/2.3.3` ↔ gerçek `1.9.50/1.9.51/2.3.34`) | Aynı belgenin 47. satırı zaten *"bu belgeye sürüm yazılmaz"* diyordu. **Kural vardı, kapı yoktu** | `test_readme_surum_bayatlamaz.py` · **4 mutasyon** |
| **B2** | Atıf envanteri 50 sevk edilen bağımlılığın **36'sını** listelemiyordu (yalnız 26 satır) | Bayat değil **yapısal olarak eksik**: liste yalnız pakete bakıyordu, PyInstaller metadata'ları ayıklıyor | `scripts/lisans_envanteri_uret.py` üreteci + `test_notice_envanteri.py` · **4 mutasyon** |

**Yan bulgu (B2):** kopyleft kapısının ayrıştırıcısı `License-Expression`ı (PEP 639) okumuyordu —
sevk edilen pakette **100 paketin 30'unun** lisansı boş görünüyordu. ⚠️ Ölçüldü: bugün **hiçbir
kopyleft paketi gizlemiyor** (iki okuyucu da yalnız `ultralytics` buluyor), yani yaşanmış bir
ihlal değil, gelecek için açık bir delikti. Ayrıştırıcı tek yere alındı; kapı onu **import ediyor**.

**Yan bulgu (B2):** lisans kapılarının **tamamı** `base-deps.zip` yokken atlanıyor
(`pytestmark = skipif`) — yani temiz checkout'ta ve **CI'da hiç koşmuyorlar**. Yeni envanter
kapısı bilerek ayrı dosyada ve paketten bağımsız; kaynağı `requirements.txt`.

**Kapı yazarken kendi hatalarım (hepsi mutasyonla yakalandı):** A5'te çıpa iki kez metne
takıldı — `sir-korumasi` ve `--skip-worktree` sözcükleri *yardım metinlerinde* de geçtiği için
gerçek çağrı silinse bile kapı yeşil kalıyordu; ikisi de AST'ye/dize-soyulmuş koda pinlendi.
B3'te regex `127.0.0.1` IP'sini sürüm sandı ve sarılmış prozun ikinci satırı bağlamdan koptu.
B2'de yeni kapıyı yanlışlıkla `skipif`li dosyaya koymuştum — tam da CI'da atlanacaktı.

### 2026-09-17 turu — B1 · C4 · veri atfı · **üç denetim düzeltmesi**

Bu turun en önemli çıktısı yeni iş değil, **kendi denetimimdeki hataları ölçerek bulmak** oldu.

| # | İş | Sonuç |
|---|---|---|
| **B1** | Paket sınırları | `[project]` + `[build-system]` + 3 `__init__.py`. ⚠️ Sürüm **yazılmadı**, `VERSION`'dan türetildi (dördüncü kopya olurdu). `ai_hub` listeye **alınmadı** (84 MB + kod koruması kararı). Ürün doğrulaması: gerçek wheel üretildi — `pemf_backend-1.9.50-py3-none-any.whl`, 675 KB. **8 mutasyon** |
| **C4** | Bayat belgeler | Dört belgenin **üçünde iddia yanlıştı**: belgeler güncel, **etiketleri** bayattı. `frontend_version.json`'daki `date` alanı kaldırıldı — `sync_versions.ps1` onu hiç yazmıyordu, kalıcı yalandı. **5 mutasyon** |
| **veri atfı** | PhysioNet veri kümeleri | Dizin README'si + NOTICE'ta veri bölümü. Bölüm **üretecin önüne** konuldu; altına konsaydı bir sonraki koşuda sessizce silinirdi (üreteç gerçekten koşturulup doğrulandı). **4 mutasyon** |

**Düzeltilen üç denetim hatası (hepsi benim):**

1. **`ecg_signals.npy` KVKK riski** → **yanlış**. MIT-BIH (PhysioNet), PII yok. Gerçek açık **atıftı**: veriler kaynaksız yeniden dağıtılıyordu.
2. **"Silinecekler" listesi** → **altı dizinin beşi CANLI**. `frontend/` ürünün ana React arayüzü (`app.mount("/")`), `dema-terapi-simülatörü/` EXE'nin içinde. Tavsiyeye uyulsaydı ürün boş sayfa sunardı. **Silme yapılmadı**, kapı yazıldı, iki belge düzeltildi.
3. **"Bayat belgeler"** → üçünde iddia yanlış (yukarıda).

**Kök hata:** denetimde *"0 takipli dosya"* ve *"son commit eski"* ölçütlerini **ölü** ile eşitlemiştim. Üretilen çıktı dizinleri git'te görünmez ama ürün onları sunar; elle yazılan etiketler bayatlar ama belgenin kendisi güncel olabilir.

**Kapı yazarken kendi hatalarım (hepsi mutasyonla/CI ile yakalandı):** çıpa iki kez *yardım metnine* takıldı (A5) · regex `127.0.0.1`'i sürüm sandı, sarılmış proz bağlamdan koptu, "kapı hep boş dönsün" mutasyonu kaçtı (B3) · yeni kapıyı `skipif`li dosyaya koydum (B2) · `build-backend` silinmesi görünmedi (B1) · belge düzeltmesini "canlı" kelimesiyle aradım, bedavaya geçti (C3) · **üretilen çıktının varlığını şart koşup CI'ı kırdım** — öğrendiğim dersin tersi.

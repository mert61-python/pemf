# backend/server/ — PEMF Vet sunucusu

Kod `src/pemf_backend/` altında, işe göre klasörlere ayrılır. Yanında: `config/` (paketteki ayarlar), `bin/` (gömülü araçlar), `modules/` (geliştirici modülleri), `scripts/` (servis kurulumu).

| Klasör | Ne var |
|---|---|
| `src/pemf_backend/api/` | Uygulama ekranlarının ve telefonun bağlandığı adresler |
| `src/pemf_backend/ai/` | Yapay zekâ analizi ve AI Pro seansının iş mantığı |
| `src/pemf_backend/cabin/` | Kabin kamerası, kalibrasyon ve sensör konumu |
| `src/pemf_backend/field/` | Canlı alan haritası ve dijital ikiz |
| `src/pemf_backend/simulation/` | Simülasyon sekmesinin hesapları: ölçüsü yazılan kedinin elektrik alanı, kedi kesiti (Elmer) |
| `src/pemf_backend/device/` | Kartla konuşma, bobin sürme, ACİL DURDUR, canlı ölçüm |
| `src/pemf_backend/session/` | Süren seansın durumu ve kaydı |
| `src/pemf_backend/security/` | Giriş, eşleştirme, yetki, jeton / abonelik, şifre ve anahtar |
| `src/pemf_backend/database/` | Hasta ve seans kayıtları (şifreli veritabanı) |
| `src/pemf_backend/maintenance/` | Yedek, kurtarma, dışa aktarma, KVKK, destek paketi |
| `src/pemf_backend/reports/` | PDF raporlar |
| `src/pemf_backend/update/` | Uygulama ve kart yazılımı güncellemesi |
| `src/pemf_backend/network/` | Aynı ağda bulunma, uzaktan erişim, bulut eşitlemesi |
| `src/pemf_backend/modules/` | Geliştirici modülleri |
| `src/pemf_backend/common/` | Her yerin kullandığı ortak parçalar (dosya yolu, çeviri, ayar) |
| `src/pemf_backend/` (kök) | Giriş (`backend_service.py`), çekirdek, olay veri yolu, ayar okuyucu, kurtarma + destek paketi komutları |

## Klasör klasör dosyalar

Kendi README'si olanlar: [`api/`](src/pemf_backend/api/README.md) · [`common/`](src/pemf_backend/common/README.md) · [`network/`](src/pemf_backend/network/README.md) · [`device/`](src/pemf_backend/device/README.md) · [`database/`](src/pemf_backend/database/README.md). Öbürleri burada:

### `ai/` — Yapay zekâ analizi ve AI Pro seansının iş mantığı

| Dosya | Görev |
|---|---|
| `heavy_import.py` | **Ağır (torch tabanlı) import'ları TEK boğumdan geçirir** (A9) — eşzamanlı yarış `torch/__init__.py`'de `NameError: name '_C' is not defined` ile 8 AI ucunu birden 500'e düşürüyordu. ⚠️ İlk teşhis yanlıştı; `sys.meta_path` izcisiyle ölçüldü |
| `ai_approval.py` | **Hekim onay kapısı** — AI Pro'nun önerdiği per-bobin duty/faz/organ hekim onaylamadan UYGULANMAZ; onay tek-kullanımlık (`consume()`), süreli (`TTL_S`), parametre-mühürlü ve YALNIZ bellekte (süreç yeniden başlarsa yeniden onay istenir — bilinçli) |
| `ai_client.py` | Inference'ı harici AI mikroservisine devreden ince istemci ([`pemf_ai_service/`](../../backend/ai/src/pemf_ai_service/README.md)); `ai_service_enabled()` ise |
| `ai_gate_text.py` | Reddedilen analizin iki dilli iletisi |
| `ai_pro_target.py` | **AI Pro hedef sağlayıcıları** — kapalı döngünün model-bağımsız katmanı: `kedi` (veteriner, `cat_organ` konumu), `fantom` (`phantom_cv_v3` tümörü), `petri` (`petri_cv_v2` kuyuları). **Sürüş faz / duty'si YALNIZ ODAK'tan** (`backend/ai/src/pemf_ai/focus/`, mühürdeki ODAK ayarı; yoksa SÜRÜLMEZ) — hocanın `em_kedi` / `PhantomPredictor` / `PetriPredictor` modelleri sürüş kaynağı DEĞİL. Fantom sürüşü doğrulanana dek ODAK katmanında kapalı (fail-closed, TR + EN neden). Her sağlayıcı AYNI 8'li tuple sözleşmesini döndürür (`localized,x,y,z,güven,overlay,özne_var,güven_dökümü`) ve kare üstü hedef adaylarını (`targets`, kare-oranlı `pxn`), kalibrasyon yöntemini ve eğitim-aralığı işaretini üretir. ⚠️ **Kedi kodu TAŞINMADI** (geç bağlı delegasyon) → veteriner davranışı bit-bit aynı. ⚠️ Kalibrasyonsuz yöntemde güven tavanı 0,25 < eşik 0,3 → **işaretsiz hedef YAPISAL olarak reddedilir** (karar #4). ⚠️ **Petri** AI Pro SÜRÜŞÜ üründe AÇIK (Y805); `PEMF_PETRI_AIPRO_SURUS=0` kapatır (**fantom** FK1b · Y422 ile bayraksız açık); ikisinde de kabin kalibrasyonu şart · ⚠️ **Kedi** AI Pro SÜRÜŞÜ üründe AÇIK (Y764); `PEMF_KEDI_AIPRO_SURUS=0` kapatır (analiz / öneri görünür kalır, başlatma / onay / bobin sürüşü 409; 2.4.3 ve öncesi başlatıcı hep `0` gönderir, 2.4.4 başlatıcısı yalnız ortamda tanımlıysa geçirir; kapı `ai_router._kedi_aipro_surus_kapisi` + sürüş anı + `_drive_coils_ai_pro`) · Y143: araştırmada "otomatik" (0) öneri o anki SEÇİLİ hedefin kalıcı kimliğiyle mühürlenir (onay ekranında görülen = sürülen; seçili kimlik yoksa 409) |
| `ai_pro_measurement_time.py` | AI Pro'nun bir konum ölçümü bu bilgisayarda kaç saniye sürüyor: hazırlıkta ölçer, günlüğe yazar; yavaşsa sürüşte **kısa ölçüm** ister (sınır 4,5 sn; hedef kaybolunca durma süresi ≤ 10 sn DEĞİŞMEZ) ve yetişmediğinde duraklatma nedenini "ölçüm yavaş" yapar |
| `ai_pro_drive_accounting.py` | AI Pro seansının süresi: bobinlerin sürdüğü süreyi sayar (duraklarken durur; kalan süre ve Geçmiş buradan) |
| `image_domain.py` | **Görüntü ALAN (modalite) kapısı** — `check()` girdinin modalitesini (grayscale/stained/color) görüntünün fiziğinden ölçer; modülün beklediğiyle KESİN uyuşmazlıkta reddeder (softmax'ın yanlış görüntüye %100 "güven" vermesini önler). Muhafazakâr: kararsızsa GEÇİRİR. Karanlık fotoğraf ayrı nedenle reddedilir («çok karanlık», 422 başlığı `X-PEMF-Neden: goruntu_karanlik`; tür uyuşmazlığı `goruntu_turu`). Yaprak modül (stdlib + numpy) |
| `clinical_min.py` | **Asgari klinik girdi kapıları** (`vital_kapisi` / `ckd_kapisi`) — `ai_router`'daki iki kapının BİT-AYNI taşınması, `:8100` (auth-muaf) transportu da kapılasın diye. Yaprak modül (yalnız stdlib) — eskiden `docker/Dockerfile.ai` imajına tek satırla girerdi (Docker dağıtımı Y344 / 2026-11-27'de EMEKLİ) |
| `idle_models.py` | Büyük modeller (yara, patoloji ve açıklaması, petri, kedi organ) son kullanımdan 15 dk sonra bellekten bırakılır; yeni yüklenecek büyük model boş belleğe sığmıyorsa beklemeden. Bobin sürülürken bırakılmaz (kabin bilgisayarı 8 GB) |
| `model_downloader.py` | AI model ağırlığı **çözümü** — YALNIZ yerel kökleri sırayla arar (ProgramData → AppData cache → `assets/models/ai_models` → EXE bundle). **Hugging Face indirme YOK** — bulunamazsa hata |
| `panel_publish.py` | **Çok-panelli AI yanıtı TEK KAYNAK** — fantom/petri boru hatları 7 panel üretiyor (`render_panels`); 2026-09-12 öncesi yalnız `07_combined` mozaiği yayınlanıyor, diğer **6'sı aynı satırda çöpe atılıyordu**. `panelleri_yayina_hazirla()` panel adı + sıra + kapak/kalite sözleşmesini tek yerde tutar; **dört** çağrı yeri (`src/pemf_backend/api/ai_router.py` fantom/petri + `backend/ai/src/pemf_ai_service/app.py` fantom/petri). ⚠️ Kök `image_base64` KALIR (`paneller` yalnız EK alan) → eski istemci etkilenmez. ⚠️ Petri AYRI ad tablosu kullanır (`02_yolo_dets`/`03_yolo_masks`). ⚠️ `servers/` DEĞİL `utils/`: GPU imajı `servers/`i kopyalamaz — orada kalsaydı panel yayını GPU profilinde sessizce ölürdü. Yaprak modül (yalnız stdlib) — eskiden `docker/Dockerfile.ai` imajına tek satırla girerdi (Docker dağıtımı Y344 / 2026-11-27'de EMEKLİ). Kapı: `test_ai_panel_feed.py` |
| `sound_quality.py` | **Ses kaydı kalite kapısı** — kedi-sesi sınıflandırmasından ÖNCE RMS-dBFS + normalize-entropi ile sessizlik/gürültü reddi. Model "kedi yok" DİYEMEZ (10 sınıf da duygu) → karar model DIŞINDA verilir. Yaprak modül (stdlib) |
| `reply_priority.py` | **CPU-yoğun AI döngüsü sürerken API yanıt önceliği** (R4-B.4 / TE-10, 2.4.2) — Windows'ta GIL'i bekleyen iş parçacığı her devirde zamanlayıcı çözünürlüğü kadar (15,6 ms) bekliyordu → AI Pro önizlemesi / seansı sürerken ACİL DURDUR yanıtı ~8 → ~380 ms. `@api_oncelikli` döngü boyunca `timeBeginPeriod(1)` + GIL devri 1 ms (sayaçlı, çıkışta geri alır; hata döngüyü durdurmaz) |

### `cabin/` — Kabin kamerası, kalibrasyon ve sensör konumu

| Dosya | Görev |
|---|---|
| `cabin_marker_pos.py` | Kabinin sabit işaretlerinden kamera konumu |
| `cabin_calibration_pack.py` | Kalibrasyonu dışa / içe aktarma (adres + işlem aynı dosyada) |
| `cabin_calibration.py` | **Kabin kalibrasyonu uçları** — sabit düzlem kalibrasyon ekranının arka ucu (araştırma profili; masaüstü + telefon + web aynı uçlar): kare al (kuyular otomatik, numaralı köşeler) → hesapla → kaydet (veri köküne + iz) → başka konumda **Doğrula** (≤ 2 cm); kamera kimliği denetimi, kör bölge, numune altlığı |
| `cabin_camera.py` | Kabin kamerası seçimi ve açılışı |
| `cabin_id.py` | Kalibrasyonu ait olduğu kabine bağlar |
| `cabin_sensor.py` | Gezdirilen tek alan sensörünün tanımı |
| `camera_id.py` | **Kabin kamerası kimliği** (ad + VID/PID + aygıt yolu) — MSMF indeks sırası değişebildiği için seçim kimlikle eşlenir; takılı değilse "BAĞLI DEĞİL" |
| `sensor_pos.py` | Kabin içi alan sensörünün konum dilimleri |

### `field/` — Canlı alan haritası ve dijital ikiz

| Dosya | Görev |
|---|---|
| `live_field.py` | Canlı 3B alan haritasının yayını |
| `live_field_calc.py` | Canlı alanı ayrı süreçte hesaplar |
| `efield_live.py` | Canlı E-alanı — **ODAK seansında** CST E dışa aktarımları + ölçülen B kalibrasyonuyla, sürülen duty / işaretle hesaplanır ("Hesaplanan değer — E doğrudan ölçülmedi" etiketiyle; petride kuyu sıvısı içinde). ODAK dışı analiz bağlamında eski em_fantom **vekili** "yaklaşık" etiketiyle kalır. Ayrı düşük-frekanslı döngü, önbellekten okunur (snapshot / WS gecikmesini artırmaz) |
| `twin_camera.py` | Dijital ikizde canlı kabin kamerası |
| `twin_data.py` | Dijital ikize giden verinin biçimi |
| `twin_feed.py` | Dijital ikizin canlı yayını |

### `simulation/` — Simülasyon sekmesinin hesapları

| Dosya | Görev |
|---|---|
| `router.py` | `/api/simulation/…` uçları: Elmer'i indir / vazgeç / kaldır, hesabı başlat / izle / sonucu al. AI Pro çalışırken hesap başlamaz, süren hesap durur; olağan seansta serbesttir (ACİL DURDUR'u ve kart haberleşmesini geciktirmediği ölçüldü) |
| `own_cat.py` | Ölçüsü yazılan kedide yedi bobinin elektrik alanı: paketteki ağ biçimlendirilir, iki yatış yerinin 14 alanı ayrı süreçte çözülür (`--alt-surec kedi-alani`; ~5 sn, en çok ~370 MB; Elmer istemez) |
| `induced_field.py` | Bobinin kapalı biçim alanı ve kedinin içindeki sonlu eleman çözücüsü; standart kedinin alan dosyasını üreten betik de bunu kullanır |
| `field_file.py` | Alan dosyasının (`unit-fields.bin` biçimi) yazan yanı |
| `elmer_package.py` | Elmer paketi ilk kullanımda iner: adres, boyut ve sha256 kodda sabit; kopunca kaldığı yerden sürer, uymayan dosya açılmaz, her hesaptan önce kurulu dosyalar yeniden denetlenir |
| `cat_runs.py` | İki hesabın ortak sırası: aynı anda tek hesap, en çok 5 bekleyen, 120 sn sınırı; çözücü düşük öncelikli, penceresiz ve tek iş parçacıklı koşar, geçici klasörü silinir |
| `cat_field.py` | Hocanın eksenel simetrik bobin hesabı: ağ + Elmer girdisi yazılır, sonuç kedinin yandan ve üstten kesitine örneklenir (yalnız havadaki B) |
| `job_guard.py` | Sunucu çökse de çözücü sürecinin kapanmasını sağlar (Windows iş nesnesi) |

### `session/` — Süren seansın durumu ve kaydı

| Dosya | Görev |
|---|---|
| `coil_settings.py` | Seansın bobin başına ayar kaydı |
| `coil_run_tracker.py` | Her bobinin "coil run" yaşam döngüsü + dakika-ortalaması → run özeti (treatment DB'ye) |
| `coil_record.py` | Seans açmadan sürülen bobinin kaydı (Y844): hasta seçiliyken «Bobini başlat» da Geçmiş'e yazılır; aynı hastanın üst üste binen bobinleri tek kayıttır, son bobin durunca doğru nedenle kapanır. Kayıt kuyruğunda koşar: sürüş ve durdurma beklemez. Satırı açan / kapatan işlevler `api_server`da (`_bobin_kaydi_*`) |
| `history_search.py` | Seans geçmişinde arama: kaydın tamamında, yüklenmiş sayfada değil; "ayse" yazınca "Ayşe" de gelir (harf kuralı arayüzle aynı) |
| `last_seen.py` | Süren seansın son görülme anını yazar; program seans ortasında kapanırsa kayıttaki süre buradan gelir |
| `session_field_log.py` | **Seans boyunca ÖLÇÜLEN manyetik alanı biriktirir** ve masaüstüne seans-özel CSV yazar (sahip kararı 2026-09-11). ⚠️ İki ayrı "yoğunluk" vardır — reçete (`intensity_mt`, cihaza GÖNDERİLMEZ, yalnız kayıt) ile sensörden ölçülen değeri karıştırmayın |
| `session_status.py` | Seans durumu → **Türkçe gösterim etiketleri** TEK KAYNAK (backend dışa aktarımları). Arayüz "Tamamlandı" derken CSV ham `completed` yazıyordu (sahip bildirimi 2026-09-12) |
| `session_manager.py` | **`SessionManager`** — canlı seans kaydedici: seans başlat/bitir, batch parametre + sensör yazımı, notlar, bayatlamış-seansı zorla-bitir |
| `session_state.py` | Aktif-seans anlık görüntüsüne küçük paylaşımlı erişim (`snapshot()`, `is_active()`) |

### `security/` — Giriş, eşleştirme, yetki, jeton / abonelik, şifre ve anahtar

| Dosya | Görev |
|---|---|
| `audit_log.py` | Denetim izi (HTTP) — geri-dönüşsüz işlemleri (toplu silme, dışa/içe aktarma, operatör/PII) IP + kanıtlanmış operatörle şifreli `audit_events`'e bağlar (`treatment_history_db.denetim_yaz`). Yazım tedaviyi ENGELLEMEZ; İÇERİK yazmaz (yalnız kapsam/adet/sonuç) |
| `auth.py` | API-token üret/sakla/doğrula; auth-gerekli/muaf yol mantığı; güvenilir-ağ (LAN) tespiti |
| `auth_db.py` | **`AuthDB`** — yerel kullanıcı kimlik deposu (kayıt/doğrula/sıfırla), tuzlanmış parola hash'i |
| `credential_manager.py` | **`CredentialManager`** — **elle koşulan CLI** (`python -m pemf_backend.security.credential_manager generate / list / export / provision`); çalışan backend onu içe aktarmaz / örneklemez. ESP bobin / köprü / Android için cihaz-başı MQTT kimlik-bilgilerini (`DeviceCredential`) deterministik türetir; Mosquitto parola+ACL / HiveMQ / ESP-secrets dosyalarını dışa yazar. Silinmez (Y7 sınıfı) |
| `encrypted_import.py` | **Şifreli kaynak yükleyici** — `.pyenc` modüllerini BELLEKTE çözen import bulucusu (`sys.meta_path` SONUNA eklenir); diske yazmaz, düz `.py` varsa onu kullanır (geliştirme etkilenmez), parola yoksa sessiz no-op, çözme hatası yutulmaz |
| `access_catalog.py` | Modül, parça ve izin kodlarının sunucudaki tek kaynağı (veri tabanı ve arayüzle eş) |
| `access_store.py` | Kişinin hakkının bu bilgisayardaki mühürlü kopyası (`access/`): kimin, neye hakkı var. İstek yalnız bu kopyayı okur, ağ beklemez; yenileme arka plandadır. Bu bilgisayardan çıkan, şifresi değişen ya da hesabını silen kişinin kopyası silinir (`forget`). İnternetsiz giriş, saat geri alma / ileri atlama, bozuk mühür ve imzalı dosya kuralları burada |
| `entitlement.py` | Abonelik katmanı → AI analiz sırası (`ai_queue_gate`) — **flag-kapılı + FAIL-OPEN** (tedaviyi ASLA bloklamaz; güvenlik-limitlerinden bağımsız). Modül kilidi burada değil |
| `module_gate.py` | Erişim kapısı (2.4.5): izin + modül + parça TEK karar işlevinde (`decide`), uca `Depends(access_required(…))` ile takılır. **Kapalı doğar** (`KIP`): ilk satırda döner, hiçbir şey okumaz. TİCARİ kapı, güvenlik DEĞİL: durdurma (0 Hz dahil), süren seans, sensör, okuma, dışa aktarma ve yedek sorulmaz. Hak bilgisi yoksa yeni işi reddeder (`unknown`); kapının kendisi hata verirse açık bırakır. Hangi uç neyi sorar: `tests/data/module_routes.tsv` |
| `pairing.py` | Eşleştirilmiş cihaz kaydı |
| `file_acl.py` | `lock_down_file()` — bir dosyanın ACL'ini yalnız mevcut kullanıcıya kısıtla (sır dosyalarını sertleştirir) |
| `token.py` | **Jeton (token) tüketim kapısı** — 1 jeton = 1 AI analizi; `jeton_gate` yalnız YENİ AI analizi isteğini kapılar. TİCARİ kapı, güvenlik DEĞİL: süren seansı / acil-durdurmayı / kontrolü ASLA engellemez. `PEMF_JETON_ENFORCED` KAPALIYKEN no-op; çevrimdışı yerel defter + bağlantı gelince uzlaşma (çift-düşme yok) |
| `operator_tokens.py` | Operatör kimlik jetonları — PIN doğrulanınca kısa-ömürlü jeton verilir; yazma yollarında `operator_email` gövdeden DEĞİL JETONDAN türetilir (kayıt doğru hekime atfedilir). YALNIZ bellekte, kayan-TTL, hiçbir seviyede loglanmaz |
| `secrets_manager.py` | Şifreli sır deposu — Windows DPAPI + makine-bağlı Fernet + keyring; token/pairing/admin-code/device-id üreteçleri. **TÜM sırlar tek dosyada** (`pemf_secrets.json`). 2026-08-19: `mqtt_cloud_host/port/user/pass` eklendi (operator bölümü; E-stop **bulut aynası** — tanımsızsa ayna sessiz devre dışı; env fallback `PEMF_MQTT_CLOUD_*`) |
| `delete_auth.py` | Hasta ve seans silme yetkisi |
| `source_crypto.py` | **Kaynak-şifreleme kripto ilkeleri** (`.pyenc` üret/çöz) — çözücü sahada çalıştığı için `utils`'te; `tools/build/source_crypto.py` buradan yeniden dışa aktarır (aynı algoritma). ⚠️ Kopyalamayı zorlaştırır, tersine-mühendisliği ENGELLEMEZ (anahtar üründe) — asıl koruma `.py→.pyd` |

### `maintenance/` — Yedek, kurtarma, dışa aktarma, KVKK, destek paketi

| Dosya | Görev |
|---|---|
| `backup_recovery.py` | **Makineden BAĞIMSIZ felaket-kurtarma zarfı** — SİSTEM üretimi 150-bit kurtarma kodu; SQLCipher anahtarlarını scrypt-türetilmiş anahtarla yedeklerin yanına `kurtarma-zarfi.enc`'e sarar (DPAPI makine-bağı, off-site yedeği anakart/disk arızasında açamıyordu) |
| `data_export.py` | **Klinik veri taşıma** — kullanıcı parolalı, RASTGELE-tuzlu şifreli dışa/içe aktarma (`encrypt_bundle` / `decrypt_bundle`; `PEMFDATA1` imzası + Fernet, açık metin = gzip(JSON)). Cihaz değişiminde geçmişi taşımak için (bulut senkronu yok). ⚠️ `source_crypto`'nun SABİT tuzuyla KARIŞTIRMA (amaç farklı) |
| `headless_db_maintenance.py` | **`HeadlessDBMaintenance`** — periyodik thread: disk-alanı kontrolü, DB bakımı, yedek + yedek rotasyonu, saha-dışı kopya |
| `kvkk_anonymization.py` | Beş yıl etkin olmayan hastayı anonimleştirir |
| `support_bundle.py` | **PII-maskeli tek-dosya teşhis paketi** (`olustur`) — sağlık/sürüm özeti, log kuyrukları, çökme, denetim ÖZETİ toplar; sır / DB / anahtar / kurtarma-zarfı ASLA girmez; o cihazdaki gerçek hasta/operatör adlarını maskeler + ne kadar maskelendiğinin özetini taşır |
| `telemetry.py` | `init_telemetry()` — opsiyonel Sentry (yalnız `PEMF_SENTRY_DSN` varsa); PII-temizleyen `before_send` |

### `reports/` — PDF raporlar

| Dosya | Görev |
|---|---|
| `ai_report_items.py` | **AI analiz kaydı → PDF öğeleri** (2026-09-12) — PDF üretimi yalnız SEANS kayıtları için vardı; ev sahibi profili analizini veterinerine GÖNDEREMİYORDU |
| `ai_record_language.py` | Yapay zekâ kaydının adını ve özetini istek dilinde gösterir (kayıt Türkçe kalır) |
| `recovery_sheet.py` | Kurtarma kodu PDF'i; PDF üreticisini kullanır |
| `pdf_report_generator.py` | **`PDFReportGenerator`** — ReportLab ile seans/hasta tedavi PDF raporu (istatistik+coil-run tabloları, DejaVu font) |

### `update/` — Uygulama ve kart yazılımı güncellemesi

| Dosya | Görev |
|---|---|
| `firmware_manager.py` | **STM32 firmware OTOMATİK güncellemesi** (sahip kararı 2026-09-22) — kural → plan → imaj → yak → doğrula; cihaz firmware'ini KENDİ alır (açılışta ve **her kart bağlantısında**). Uyum kuralı ve önerilen imaj uygulamayla gelir (`_internal/board_firmware`, internetsiz klinik); internet varsa yayındaki kural öne geçer. Ertelenen denetim internet gelince, seans bitince ya da ACİL DURDUR kilidi açılınca kendiliğinden yeniden koşar; "aynı imaj bir kez" kuralı kart başınadır. İş bölümü: KARAR [`src/pemf_backend/update/version_compat.py`](src/pemf_backend/update/version_compat.py), YAKMA [`src/pemf_backend/update/stm_flash.py`](src/pemf_backend/update/stm_flash.py), orkestrasyon burada. ⚠️ Kural yoksa karar `None`, ne ağdaki ne paketteki kural okunabilirse BEKLE; geri alış çift yönlüdür |
| `stm_flash.py` | **STM32 yakma çekirdeği** — ön kontrol → yedek → yak → banner doğrula → gerekirse GERİ DÖN. ⚠️ `utils/` altında olma gerekçesi `stm32_uart.py` ile aynı (paket `tools/dev/*.py` taşımaz); `tools/dev/stm_flash_cli.py` yalnız CLI yüzüdür. Yazdırmaz — `Adim` kayıtları DÖNDÜRÜR |
| `version_compat.py` | **CLIENT ↔ FIRMWARE sürüm uyum kapısı** (sahip kararı 2026-09-22) — hangi ikililer birlikte çalışır, uyumsuzda ne yapılır. ⚠️ Yalnız **KARAR** verir (donanımsız/ağsız sınanabilsin diye); indirme/yakma yan etkileri `src/pemf_backend/update/firmware_manager.py` + `tools/dev/stm_flash_cli.py` tarafında |
| `update_manager.py` | Self-update motoru — GitHub `latest.json`, SHA-256 + **Authenticode** doğrulama, **aktif tedavide bloklar**, uygula/geri-al |

### `modules/` — Geliştirici modülleri

| Dosya | Görev |
|---|---|
| `module_checker.py` | Modül kodunu kurallara göre denetler |
| `module_registry.py` | Modül tanımını okur ve sınırları zorlar |
| `module_driver.py` | Modül sürücüsünün kalıbı |
| `module_manager.py` | Modülü ayrı süreçte çalıştırır |

### kök — Programı başlatan ve bağlayan dosyalar + EXE komutları

| Dosya | Görev |
|---|---|
| `backend_service.py` | Programın giriş noktası |
| `config.py` | Uygulama ayarları |
| `support_cli.py` | EXE'nin destek paketi komutu |
| `event_bus.py` | Bölümler arası olay dağıtıcısı |
| `headless_core.py` | Kart, kayıt ve seansı birbirine bağlayan omurga |
| `recovery.py` | EXE'nin kurtarma komutu |

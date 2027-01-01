# api/ — FastAPI Uygulaması ve Router'lar

Backend'in **HTTP/WebSocket katmanı**. `api_server.app` = ana FastAPI uygulaması; `backend_service.py`
(kök) bunu ayağa kaldırır ve `HeadlessCore` + `HardwareController`'ı içine enjekte eder. Modül-import'u
yan-etkisizdir; arka-plan thread'ler **lifespan startup**'ta başlar.

> Mimarinin tamamı: [`../docs/ARCHITECTURE.md`](../../../../../docs/ARCHITECTURE.md). Giriş noktası: [`.github/README.md`](../../../../../.github/README.md).

## İstek akışı
```
HTTP/WS → api_server route (control_single_coil / start_session / emergency_stop …)
        → state.hardware (HardwareController) → core HW kuyruğu → STM32 seri (7 bobin, 121 baytlık paket)
        → ESP slotu (8) paralelde _mqtt_publish ile Mosquitto'ya
        ⚠️ 2026-09-11: ESP kartları SÖKÜLDÜ. `live_state.esp_etkin()` (PEMF_ESP_ENABLED, varsayılan 0)
          kapalıyken MQTT dinleyicisi HİÇ başlamaz ve `_mqtt_publish` yayın YAPMADAN False döner.
          Kod SİLİNMEDİ — bayrak 1 yapılınca hibrit/ESP-only kuruluma dönülür.
Sensör telemetri: MQTT (_on_mqtt_message_api) → live_state → tampon → treatment DB (batch)
```

## Dosyalar

### Çekirdek uygulama
| Dosya | Görev |
|---|---|
| `api_server.py` | **Ana FastAPI `app`** — WS ucu, bobin-kontrol/seans/acil-durdurma/metrics route'ları, MQTT dinleyici + ESP telemetri watchdog, seans-süre & sensör-kalıcılık arka-plan döngüleri, auth/rate-limit middleware, tüm alt-router'ların `include_router()`'ı **GZIP** (ADIM 5, 2026-09-12): `GZipMiddleware` + `GZIP_ASGARI_BAYT=1024` — çok panelli AI yanıtı base64 JPEG taşır ve base64 ikiliyi %33 şişirir; gzip onu geri alır (**ölçüldü: 5.917,7 KB → 4.472,6 KB, oran 0,756**). ⚠️ Kazanç YALNIZ Tauri/doğrudan :8000 yolunda (eski docker/web nginx dağıtımı Y344 / 2026-11-27'de EMEKLİ). ⚠️ Eşiğin altındaki küçük yanıt sıkıştırılmaz (saf CPU kaybı); WebSocket etkilenmez. Kapı: `backend/server/tests/test_gzip_compress.py` |

### Kimlik & yetki
| Dosya | Görev |
|---|---|
| `auth_router.py` | Cihaz kimlik uçları: `/api/auth/token` (yalnız cihaz ekranı) · eşleştirme kodu takası `/api/auth/exchange` (IP başına throttle, HTTP 429) · eşleşmiş cihazlar / kod yenileme · masaüstü oturumu · operatörler `/api/operators/*` (PIN). Kayıt / giriş / şifre sıfırlama / admin-kod uçları SEC-1 ile KALDIRILDI (çağıran yoktu; R243) |

### REST router'ları
| Dosya | Görev |
|---|---|
| `access_router.py` | Erişim hakkı (`/api/access/…`): `me` (kişinin hakkı ve kilitleri), `refresh` (veri tabanından yeniden oku), `file` (hiç internete çıkmayan bilgisayar için imzalı dosya; yalnız o bilgisayardan). Kilit kapalıyken üçü de boş döner |
| `patient_router.py` | Hasta CRUD (`/api/…`) — listele/ekle/sil/hepsini-sil. Hasta-auth kapısı (`_enforce_patient_auth`) yalnız `PEMF_REQUIRE_PATIENT_AUTH=1` iken operatör jetonu ister — VARSAYILAN KAPALI; klinik ağındaki istemciden yine eşleştirme anahtarı istenir (LE1, `auth.lan_istegi_mi`). İstisna: hepsini-sil YALNIZ cihazın kendisinden (loopback; token da yetmez — A-03, `auth.cihazin_kendisinden_mi`) |
| `session_router.py` | Aktif seans — mevcut seansı al, seans notu kaydet |
| `history_router.py` | Tedavi geçmişi (`/api/history`) — seans liste/detay, sil, not, coil-run CSV export, PDF rapor |
| `settings_router.py` | Uygulama ayarları — yükle/kaydet/güncelle |
| `session_plan_router.py` | **Seans şablonları** (SHP-24, `/api/seans-sablonlari`): Kontrol ayarını kullanıcının verdiği adla kaydet / listele / yeniden adlandır / sil / **yükle**. ⚠️ **Yükleme ≠ başlatma** — `/{kimlik}/yukle` yalnız değerleri döndürür (+ kullanım sayacı), karta / seansa DOKUNMAZ (sürüş / seans / donanım modülünü içe almaz; başlatma Kontrol'ün "Başlat"ı). ⚠️ **Hasta ALANI taşımaz** (`extra="forbid"`; dosyadan okunan kayıt da süzülür) — `ad` serbest metin: hayvan adı yazılırsa şifresiz dosyada kalır (arayüz ipucu B:G7b); hazır tedavi / tıbbi ad üretmez. Frekans / duty sınırlanmaz (sahip kararı). Depo veri kökünde seans_sablonlari.json (atomik yazım; bozuk dosya silinmez, yanına ayrılır); kimlikli (muaf değil) |
| `system_router.py` | Sistem bilgisi, gateway durumu, cihaz Wi-Fi karekodu (`/api/gateway/hotspot-karekod`, yalnız cihazın kendi ekranı — SHP-4), dashboard, health, keşif, KPI özeti, istemci-hata log |
| `ai_router.py` | AI-inference REST + **AI-Pro kapalı-döngü bobin sürme** (`_ai_pro_loop`); `analyze_*` model uçları, lazy model cache. **Sert onay kapısı** (öner → hekim onaylar → ancak sonra `/api/ai/pro/start`) ve **kare sahipliği** (`_ai_owner_client`: AKTİF sahipli seansta YABANCI istemci kareyi lokalize edip organ/bobin süremez). **HAZIRLIK önizlemesi** (`/api/ai/pro/hazirlik/baslat`\|`/durdur`, `_ai_hazirlik_loop`): web/sunucu-kamerasını ÖNİZLEMEDE ısıtıp seçili organı lokalize eder — **bobin SÜRMEZ, seans BAŞLATMAZ**; organ konumlanınca panel öneriyi otomatik ister, `/start` önizlemeyi devralır (tek kamera). Önizleme **bir hasta ve profil için** yapılır (2.4.5): başka hastanın ya da «hasta seçilmedi» önizlemesiyle `propose` / `approve` / `start` 409 + `X-PEMF-Neden` döner. Telefon hazırlık akışının sunucu-kamera karşılığı (1.9.24 — web'in "önce /propose → 409 organ konumlandırılmadı" kapalı döngüsünü kırar). Router `jeton_gate` + `ai_queue_gate` bağımlılıklarını taşır. **HEDEF MODELİ** (2026-09-09): `model` alanı `hazirlik/baslat` ve `propose` gövdelerinden gelir, öneri MÜHRÜNE yazılır ve `/start` onu **mühürden** okur (organ/süre ile aynı ilke — gövdeden model değiştirilemez); `/frame` de aktif modeli kullanır, gövdeden okumaz. Yeni rota AÇILMADI (route-contract sabit sayacı ve auth-muafiyet önekleri değişmedi) |
| `update_router.py` | OTA — `/api/update/status\|apply\|rollback` (→ `update_manager`) |
| `module_router.py` | Geliştirici modülü adresleri |
| `multipart_limit.py` | **Multipart form-alanı limiti** — `buyuk_form_alani_limitini_uygula()` Starlette'in DOSYA-DIŞI form alanı için 1MB `max_part_size` varsayılanını 32MB'a çıkarır (base64 görüntü `image_base64` bir form ALANI olduğu için 1MB'a takılıyordu — "Part exceeded maximum size of 1024KB"). Idempotent (`_pemf_multipart_patched`); `api_server.py` FastAPI() örneğinden ÖNCE çağırır |
| `request_context.py` | `get_request_id()` — contextvar tabanlı istek-başı korelasyon-id (yapılandırılmış log) |

## ⚠️ Güvenlik mekanizmaları (bu klasörde)
- `api_server._session_duration_watchdog` — süre dolunca **donanım-STOP** (firmware keep-alive tek başına durdurmaz).
- ESP telemetri watchdog + `emergency_stop` → tüm transport'lara STOP.
- `ai_approval.py` + `ai_router` **kare sahipliği** — otonom AI tedavisi hekim onayı olmadan başlamaz; başka bir istemci sahibin AI-Pro karesini ezip organ/parametre değiştiremez.
- `module_gate.py`, `entitlement.py` ve `token.py` **ticari kapı**, güvenlik-limitlerinden **bağımsız** (bilinçli) — süren seansı / acil-durdurmayı / kontrolü ASLA kapılamaz.

---
İlgili: [proje geneli](../../../../../.github/README.md) · [mimari](../../../../../docs/ARCHITECTURE.md) · [controllers/](../device/README.md) · [database/](../database/README.md)

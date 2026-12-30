# PEMF Veteriner Cihazı — Mimari (audit B-11.2)

Bileşen etkileşimi, veri akışı ve güven sınırları. Kod referansları `guii/` köküne görelidir.

## Bileşen diyagramı

```
                                 ┌───────────────────────────────────────────────┐
   İNTERNET                      │   KLİNİK PC (LattePanda, Windows — bkz. not ¹)│
 ┌──────────┐   named/quick      │   ┌───────────────────────────────────────┐   │
 │ Mobil    │   Cloudflare       │   │  PEMF Vet Client (başlatıcı, Rust)    │   │
 │ (Expo    │◄──────tünel───┐    │   │  indirir · kurar · günceller · açar   │   │
 │  RN/web) │   https/wss   │    │   └──────────────────┬────────────────────┘   │
 └────┬─────┘               │    │   ┌──────────────────▼────────────────────┐   │
      │ LAN (aynı WiFi)     └────┼──►│  PEMF_Backend.exe (frozen, bkz. not ¹)│   │
      │ http/ws :8000            │   │  FastAPI + uvicorn  :8000             │   │
      ├─────────────────────────►│   │  backend_service.py (tek giriş)       │   │
      │ eşleştirme anahtarı ister│   │   ├─ api/api_server.py (REST + WS)    │   │
      │                          │   │   │   ├─ ai · patient · session       │   │
      │ mDNS keşif               │   │   │   └─ history · settings · update  │   │
 ┌────▼─────┐                    │   │   ├─ device/hardware_controller       │   │
 │ Supabase │◄──anon RPC────────►│   │   ├─ headless_core (STM seri sürücü)  │   │
 │ devices  │   (offline-first)  │   │   └─ event_bus (pub/sub)              │   │
 │ hesap /  │   RLS + SECURITY   │   └──────┬──────────────┬─────────────────┘   │
 │ abonelik │   DEFINER          │          │ USB seri     │ MQTT :1883 (UYKUDA) │
 └──────────┘                    │     ┌────▼─────┐   ┌────▼──────┐              │
                                 │     │ STM32    │   │ Mosquitto │              │
   GitHub Releases               │     │ bobin1-7 │   │ (yerel)   │              │
 ┌──────────────┐ sürüm bildirimi│     └──────────┘   └────┬──────┘              │
 │ pemf-update  │◄──(manifest)───│                         │ WiFi hotspot        │
 │ program /    │   SHA256 +     │                    ┌────▼──────┐              │
 │ model / APK  │   host pini    │                    │ ESP8266   │              │
 └──────────────┘                │                    │ slot 8 YOK│              │
                                 │                    └───────────┘              │
                                 └───────────────────────────────────────────────┘
```

> ¹ **İki kurulum yolu var ve ikisi AYNI DEĞİL** — diyagram (b)'yi gösterir:
> - **(a) Installer yolu** (`tools/build/PEMF_Backend_Setup.iss` → `backend/server/scripts/setup_services.ps1`):
>   `PemfBackend` adlı **NSSM servisi**, `LocalSystem` hesabıyla.
> - **(b) Launcher yolu — SAHADAKİ KURULUM** (`docs/LAUNCHER_SPEC.md`): launcher `PEMF_Backend.exe`yi **doğrudan spawn eder**, servis kaydı
>   **YOK** (`Get-Service *PEMF*` ve `Win32_Service` boş döner); per-user
>   `%LOCALAPPDATA%\PEMF Vet Client`. `nssm stop PemfBackend` bu makinede boş döner.
>   ⚠️ Bu yolda backend `infra/deploy/device.env`i kendi okumaz; ortam değişkenlerini launcher
>   açıkça verir (`launcher/core/src/install.rs::ENV_*`).

> **Bobin topolojisi — tek kaynak `backend/server/src/pemf_backend/device/live_state.py::STM_COIL_IDS` /
> `ESP_COIL_IDS`:** STM32 **1-7** (bobin 6-7 faz-4 kararıyla ESP'den STM'ye taşındı),
> ESP tarafında yalnız **slot 8** kaldı; kartı **ESP8266** (`firmware/esp8266_pemf_coil`),
> **cihazı YOK, yol uykuda**. Kapı: `backend/server/tests/test_coil_topology.py`.

> ⚠️ **MQTT/ESP yolu VARSAYILAN OLARAK UYKUDA** — `PEMF_ESP_ENABLED=0`
> (`device/live_state.py::esp_etkin`). Bu hâlde MQTT dinleyicisi **hiç başlamaz** ("MQTT dinleyicisi
> ATLANDI — ESP alt sistemi kapalı", `api_server.py`). Yukarıdaki diyagramın ve
> aşağıdaki tablonun ESP/MQTT satırları yalnız `PEMF_ESP_ENABLED=1` ile geçerlidir.

## Veri akışı (özet)

| Akış | Yol | Koruma |
|---|---|---|
| Canlı telemetri | ESP→MQTT *(UYKUDA)* / STM→seri → api_server `_live_state` → **WebSocket** → mobil | cihazın kendi ekranı serbest · klinik ağı ve tünel anahtarla |
| Bobin komutu | mobil → `/api/coil` → STM (`hardware_controller`) veya ESP (`_mqtt_publish` — *UYKUDA*) | süre-watchdog auto-stop |
| Hasta/seans | mobil → `/api/patients` `/api/session` → **SQLCipher** DB (local) | at-rest şifreli (launcher `PEMF_ENCRYPT_AT_REST=1` geçirir) · PII maskeleme VARSAYILAN KAPALI (`PEMF_MASK_HISTORY_PII=1` ile opt-in; süreye bağlı saklama maskelemesi yalnız operatör onayıyla — A-09) |
| Uzaktan erişim | mobil ↔ Cloudflare tünel ↔ backend; adres Supabase `devices`'ta | anahtar + RLS + RPC-only |
| AI teşhis | mobil (foto/ses/CSV) → `/api/ai/*` → gömülü ONNX modelleri (offline) + torch CPN (scratch; opsiyonel GPU mikroservis :8100) | — |
| Program güncellemesi | başlatıcı → `pemf-update` manifesti → kullanıcı onayı (Y253) → indir + SHA256 → bobinler durur, katman takas edilir, yeniden başlar (`launcher/core/src/{flow,update_approval}.rs`); eski Inno yolunda backend → `exe/latest.json` → SHA256 + Authenticode (`update/update_manager.py`) | seans sürerken bekler · takas yarım kalırsa geri alınır |

## Güven sınırları

1. **LAN (klinik ağı — A-01, LE1)** — cleartext http; aynı WiFi'de olmak yetki VERMEZ (`security/auth.lan_istegi_mi`, 2.4.0'dan beri). Cihaz anahtarını yalnız eşleştirmeyle alır: `/api/auth/exchange`, cihaz ekranındaki kod (`/api/auth/token` yalnız cihazın kendi ekranına yanıt verir, LAN'dan 403). Anahtarsız KALANLAR: durdurma (`/api/hardware/emergency_stop`, `/api/session/stop`, `/api/ai/pro/stop`, `/api/ai/pro/hazirlik/durdur`; `/api/hardware/command` yalnız durdurma gövdesiyle) · sağlık, keşif, eşleştirme · AI ANALİZ uçları (`/api/ai/{vision,disease,rna,sound}`; bobin sürmez) · arayüzün statik dosyaları. Ayrıcalıklı sınıf (`security/auth.is_privileged_request`: dışa / içe aktarma, AI log silme, destek paketi, saklama ayarı, denetim izi …) loopback YA DA geçerli anahtar ister; kliniğin tamamını silme (`/api/patients/delete_all`) YALNIZ cihazın kendisinden (anahtar da yetmez — A-03). Hasta uçlarında EK operatör jetonu kapısı (`PEMF_REQUIRE_PATIENT_AUTH`) varsayılan KAPALI.
2. **Tünel/uzak (güvensiz)** — internet; **anahtar ZORUNLU** (fail-closed; yalnız yukarıdaki anahtarsız liste açık), https/wss, rate-limit.
3. **Bulut (Supabase)** — cihaz kaydı (uzak adres, sürüm) + hesap / abonelik / jeton; hasta ve seans eşitlemesi VARSAYILAN KAPALI (`PEMF_CLOUD_PATIENT_SYNC=0`), bulut yedeği YOK; **anon tablo erişimi YOK** (RLS + SECURITY DEFINER RPC).
4. **At-rest** — hasta/tedavi DB SQLCipher; sır dosyaları DPAPI + NTFS ACL.

## Kritik güvenlik mekanizmaları

- **Süre-watchdog** (`api_server._session_duration_watchdog`) — süre dolunca donanım-STOP (firmware keep-alive tek başına durdurmaz).
- **STM disconnect / ESP alarm** → `_emergency_stop_all` (tüm transport'lar).
- **Açılış mutabakatı** (`backend_service`) — çökme sonrası tüm bobinlere STOP.
- **Tünel → auth zorla** (`_force_auth_for_tunnel`) — internete kimliksiz erişim engeli.
- **Backend tedavi safety-clamp'i YOK** (bilinçli, B-1.5 · Y9; geri eklenmez) — backend'de STM duty tavanı (`STM32_DUTY_MAX_RATIO = None`) ve sıcaklık eşiği yok; termal kesme hiçbir katmanda yok (A-47). ⚠️ **Protokol-geçerlilik sınırı AYRI ve TAŞIYICIDIR** (`device/stm32_protocol_limits`: STM freq 1–25000 Hz, faz 0–360°, ESP freq ≤1000 Hz, AI Pro duty ≤0,50): firmware aralık dışı freq/fazı NACK'ler; kaldırılırsa bobin sessizce sürülmez (kapı `backend/server/tests/test_hc_protocol_limit_carrier.py`).
- **Firmware duty sınırı VAR ve TAŞIYICIDIR** (shoot-through koruması — "gereksiz" sanılıp kaldırılmaz): kart kip tavanının üstünü NACK'ler (`main.c` `DUTY_MAX_BIPOLAR` 0,5 · `DUTY_MAX_UNIPOLAR` 1,0 — D1.101 · Y20) ve ISR bipolar darbeyi `tpp/2 − DDS_BIPOLAR_GAP_TICKS` tick ile kıstırır (unipolar `tpp − 1`). Kapı `backend/server/tests/test_clamp_doc_three_way_split_D6_04.py`.

## Tek giriş noktası

`backend/server/src/pemf_backend/backend_service.py:main()` → logging + crash-handler + telemetri + ACL + DB init + HeadlessCore +
router wire + (reconcile/cloud-sync/db-maintenance/tunnel/update-checker) + uvicorn. `api_server.py`
modül-import'u yan-etkisizdir; arka-plan thread'ler **lifespan startup'ta** başlar.

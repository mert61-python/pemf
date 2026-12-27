# PEMF Veteriner Cihazı — Mimari (audit B-11.2)

Bileşen etkileşimi, veri akışı ve güven sınırları. Kod referansları `guii/` köküne görelidir.

## Bileşen diyagramı

```
                                 ┌─────────────────────────────────────────────┐
   İNTERNET                      │   KLİNİK PC (LattePanda, Windows — bkz. not ¹) │
 ┌──────────┐   named/quick      │                                               │
 │ Mobil    │   Cloudflare       │   ┌───────────────────────────────────────┐   │
 │ (Expo    │◄──────tünel───────►│   │  PEMF_Backend.exe (frozen, bkz. not ¹)│   │
 │  RN/web) │   https/wss        │   │  FastAPI + uvicorn  :8000              │   │
 └────┬─────┘                    │   │  backend_service.py (tek giriş)        │   │
      │ LAN (aynı WiFi)          │   │   ├─ backend/server/src/pemf_backend/api/api_server.py (REST+WS)   │   │
      │ http/ws :8000            │   │   │   ├─ ai_router / history / settings │   │
      ├─────────────────────────►│   │   │   ├─ update_router / patient_router │   │
      │                          │   │   │   └─ /metrics /ws /api/*            │   │
      │ mDNS keşif               │   │   ├─ backend/server/src/pemf_backend/device/hardware_controller   │   │
      │                          │   │   ├─ headless_core (STM seri sürücü)   │   │
 ┌────▼─────┐                    │   │   └─ event_bus (pub/sub)               │   │
 │ Supabase │◄──anon RPC────────►│   └──────┬──────────────┬─────────────────┘   │
 │ devices/ │   (offline-first)  │          │ USB seri     │ MQTT :1883          │
 │ patients │   RLS + SECURITY   │     ┌────▼─────┐   ┌────▼──────┐              │
 │ (RPC-only)│   DEFINER          │     │ STM32    │   │ Mosquitto │              │
 └──────────┘                    │     │ bobin1-7 │   │ (yerel)   │              │
                                 │     └──────────┘   └────┬──────┘              │
   GitHub Releases               │                         │ WiFi hotspot        │
 ┌──────────────┐  OTA           │                    ┌────▼──────┐              │
 │ pemf-update  │◄──latest.json──│                    │ ESP8266   │              │
 │ exe/mobil    │   SHA256+auth  │                    │ slot 8 YOK│              │
 └──────────────┘                │                    └───────────┘              │
                                 └───────────────────────────────────────────────┘
```

> ¹ **İki kurulum yolu var ve ikisi AYNI DEĞİL** — diyagram tek yolu anlatıyordu:
> - **(a) Installer yolu** (`tools/build/PEMF_Backend_Setup.iss` → `backend/server/scripts/setup_services.ps1`):
>   `PemfBackend` adlı **NSSM servisi**, `LocalSystem` hesabıyla.
> - **(b) Launcher yolu — SAHADAKİ KURULUM** (ölçüldü 2026-09-13, `docs/LAUNCHER_SPEC.md`
>   "Açık sorular"): launcher `PEMF_Backend.exe`yi **doğrudan spawn eder**, servis kaydı
>   **YOK** (`Get-Service *PEMF*` ve `Win32_Service` boş döner); per-user
>   `%LOCALAPPDATA%\PEMF Vet Client`. `nssm stop PemfBackend` bu makinede boş döner.
>   ⚠️ Bu yolda backend `infra/deploy/device.env`i kendi okumaz; ortam değişkenlerini launcher
>   açıkça verir (`launcher/core/src/install.rs::ENV_*`).

> **Bobin topolojisi — tek kaynak `backend/server/src/pemf_backend/device/live_state.py::STM_COIL_IDS` /
> `ESP_COIL_IDS`:** STM32 **1-7** (bobin 6-7 faz-4 kararıyla ESP'den STM'ye taşındı),
> ESP tarafında yalnız **slot 8** kaldı; kartı **ESP8266** (`firmware/esp8266_pemf_coil`),
> **cihazı YOK, yol uykuda**. Kapı: `backend/server/tests/test_bobin_topolojisi.py`.

> ⚠️ **MQTT/ESP yolu VARSAYILAN OLARAK UYKUDA** — `PEMF_ESP_ENABLED=0`
> (`live_state.py:144`). Bu hâlde MQTT dinleyicisi **hiç başlamaz** ("MQTT dinleyicisi
> ATLANDI — ESP alt sistemi kapalı", `api_server.py:1242`). Yukarıdaki diyagramın ve
> aşağıdaki tablonun ESP/MQTT satırları yalnız `PEMF_ESP_ENABLED=1` ile geçerlidir.

## Veri akışı (özet)

| Akış | Yol | Koruma |
|---|---|---|
| Canlı telemetri | ESP→MQTT *(UYKUDA)* / STM→seri → api_server `_live_state` → **WebSocket** → mobil | LAN-muaf / uzak-token |
| Bobin komutu | mobil → `/api/coil` → STM (`hardware_controller`) veya ESP (`_mqtt_publish` — *UYKUDA*) | süre-watchdog auto-stop |
| Hasta/seans | mobil → `/api/patients` `/api/session` → **SQLCipher** DB (local) | at-rest şifreli (launcher `PEMF_ENCRYPT_AT_REST=1` geçirir) · PII maskeleme VARSAYILAN KAPALI (`PEMF_MASK_HISTORY_PII=1` ile opt-in; süreye bağlı saklama maskelemesi yalnız operatör onayıyla — A-09) |
| Uzaktan erişim | mobil ↔ Cloudflare tünel ↔ backend; adres Supabase `devices`'ta | token + RLS + RPC-only |
| AI teşhis | mobil (foto/ses/CSV) → `/api/ai/*` → gömülü ONNX modelleri (offline) + torch CPN (scratch; opsiyonel GPU mikroservis :8100) | — |
| OTA/rollback | backend → `pemf-update/latest.json` → indir+SHA256+Authenticode → sessiz kur | fail-closed (aktif tedavi) |

## Güven sınırları

1. **LAN (güvenilir sayılır — A-01)** — aynı WiFi; sıradan uçlar auth-muaf, cleartext http kabul. ⚠️ Risk kaydı: klinik Wi-Fi'ına giren her cihaz `/api/auth/token` ile cihaz token'ı alabilir. İSTİSNA — ayrıcalıklı sınıf (`security/auth.is_privileged_request`: dışa/içe aktarma, AI log silme, destek paketi, saklama ayarı, denetim izi …) LAN'da da loopback YA DA geçerli token ister; kliniğin tamamını silme (`/api/patients/delete_all`) YALNIZ cihazın kendisinden (loopback; token da yetmez — A-03). Hasta CRUD'un `PEMF_REQUIRE_PATIENT_AUTH` kapısı varsayılan KAPALI.
2. **Tünel/uzak (güvensiz)** — internet; **token ZORUNLU** (fail-closed), https/wss, rate-limit.
3. **Bulut (Supabase)** — yalnız cihaz-registry + (opsiyonel) şifreli PII; **anon tablo erişimi YOK** (RLS + SECURITY DEFINER RPC).
4. **At-rest** — hasta/tedavi DB SQLCipher; sır dosyaları DPAPI + NTFS ACL.

## Kritik güvenlik mekanizmaları

- **Süre-watchdog** (`api_server._session_duration_watchdog`) — süre dolunca donanım-STOP (firmware keep-alive tek başına durdurmaz).
- **STM disconnect / ESP alarm** → `_emergency_stop_all` (tüm transport'lar).
- **Açılış mutabakatı** (`backend_service`) — çökme sonrası tüm bobinlere STOP.
- **Tünel → auth zorla** (`_force_auth_for_tunnel`) — internete kimliksiz erişim engeli.
- **Backend tedavi safety-clamp'i YOK** (bilinçli, B-1.5 · Y9; geri eklenmez) — backend'de STM duty tavanı (`STM32_DUTY_MAX_RATIO = None`) ve sıcaklık eşiği yok; termal kesme hiçbir katmanda yok (A-47). ⚠️ **Protokol-geçerlilik sınırı AYRI ve TAŞIYICIDIR** (`device/stm32_protocol_limits`: STM freq 1–25000 Hz, faz 0–360°, ESP freq ≤1000 Hz, AI Pro duty ≤0,50): firmware aralık dışı freq/fazı NACK'ler; kaldırılırsa bobin sessizce sürülmez (kapı `backend/server/tests/test_hc_protokol_siniri_TASIYICI.py`).
- **Firmware duty sınırı VAR ve TAŞIYICIDIR** (shoot-through koruması — "gereksiz" sanılıp kaldırılmaz): kart kip tavanının üstünü NACK'ler (`main.c` `DUTY_MAX_BIPOLAR` 0,5 · `DUTY_MAX_UNIPOLAR` 1,0 — D1.101 · Y20) ve ISR bipolar darbeyi `tpp/2 − DDS_BIPOLAR_GAP_TICKS` tick ile kıstırır (unipolar `tpp − 1`). Kapı `backend/server/tests/test_klemp_anlatimi_UCLU_AYRIM_D6_04.py`.

## Tek giriş noktası

`backend/server/src/pemf_backend/backend_service.py:main()` → logging + crash-handler + telemetri + ACL + DB init + HeadlessCore +
router wire + (reconcile/cloud-sync/db-maintenance/tunnel/update-checker) + uvicorn. `api_server.py`
modül-import'u yan-etkisizdir; arka-plan thread'ler **lifespan startup'ta** başlar.

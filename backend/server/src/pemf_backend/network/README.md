# network/ — Ağ ve Headless Destek Servisleri (Qt-siz)

> ## ⚠️ ESP ALT SİSTEMİ ŞU AN DEVRE DIŞI (2026-09-11)
>
> Sahip ESP kartlarını sistemden **söktü**. Bobin 6-7 zaten 2026-09-10'da STM32'ye taşınmıştı;
> geriye ESP olarak yalnız **slot 8** kalmıştı ve o da artık takılı değil.
>
> **Tek kaldıraç:** `PEMF_ESP_ENABLED` (varsayılan `0`) → `device/live_state.esp_etkin()`
> * `0` — MQTT dinleyicisi hiç başlamaz, `_mqtt_publish` yayın yapmadan `False` döner,
>   arayüzde "ESP / MQTT" rozeti çizilmez (durum `devre_disi`, arıza değil).
> * `1` — aşağıda anlatılan her şey **aynen** geri gelir.
>
> ⚠️ **KOD SİLİNMEDİ, SİLİNMEYECEK** (sahip: "ileride tekrar hibrit ESP+STM ya da sadece ESP
> sistemine dönebilirim"). Bu belgedeki MQTT/Mosquitto anlatımı **geçerlidir** — yalnız bugün
> kullanılmıyor. Kapı: `backend/server/tests/test_internetsiz_ve_esp_kapali.py`.


Backend'in altyapı servisleri: MQTT broker denetimi, ağ-durumu, LAN keşfi, cihaz kimlik-bilgileri ve DB bakımı.
Hepsi **Qt-bağımsızdır** (headless EXE'ye uygun).

## Dosyalar
| Dosya | Görev |
|---|---|
| `headless_services.py` | Üç denetleyici: **`MosquittoSupervisor`** (MQTT broker'ı bul/başlat/izle), **`NetworkStatusService`** (internet/hotspot/gateway-modu yoklama), **`UdpDiscoveryService`** (LAN UDP keşif yanıtlayıcı) |
| `mdns_service.py` | **`MDNSService`** — bağımsız mDNS ilancısı; host IP değişince servisi (ve MQTT'yi) yeniden kaydeden IP-izleme döngüsü |
| `auto_discovery.py` | mDNS/Zeroconf servis ilanı (`start_mdns`/`stop_mdns`) + IP re-register. Yalnız bu bilgisayara açık sunucu (`127.0.0.1`) ve `--no-headless-services` ile açılan sunucu kendini duyurmaz (`announcements_allowed`) |
| `hotspot_opening.py` | Cihaz Wi-Fi'si açılıyor mu: `/api/gateway/status` `hotspotAcilis` = `aciliyor` · `hala_aciliyor` (100 sn aşıldı; hata değil) · `null` |
| `mqtt_kimlik.py` | Yerel mesaj sunucusunun kimliği |
| `platform_support.py` | Çapraz-platform çalıştırılabilir/binary yol yardımcıları (`exe_suffix`, `find_executable`, `find_bundled_file`) |
| `sync_worker.py` | `CloudSyncWorker` — yerel SQLite (hasta/seans) → Supabase; cihaz-registry yayını |
| `tunnel_manager.py` | Cloudflare-tünel — `cloudflared` bul/indir, tünel başlat, public URL, reconnect watchdog |
| `zeroconf_singleton.py` | Süreç-geneli tek Zeroconf örneği + LAN-arayüz tazeleme + re-register callback'i (çok-homed mDNS fix) |

## Sistemdeki yeri
- `MosquittoSupervisor` yerel broker'ı (`backend/server/bin/mosquitto`) yönetir → ESP bobinler ve API buna bağlanır.
- `credential_manager` yalnız **elle koşulunca** (CLI) Mosquitto parola/ACL dosyalarını `<veri kökü>/config/credentials/` altına üretir (`CREDENTIALS_DIR`; deponun [`config/`](../../../config/README.md) dizini DEĞİL). Sahada Python yoktur; yerel broker kimliğini bugün `PEMF_Backend.exe --mqtt-kimlik hazirla` (`network/mqtt_kimlik.py`, A-04) hazırlar.
- `MosquittoSupervisor`, `NetworkStatusService` ve `UdpDiscoveryService` `headless_core.py` tarafından oluşturulur; `MDNSService`'i `MosquittoSupervisor` oluşturur (`headless_services.py`), `HeadlessDBMaintenance` `backend_service.py` → `start_headless_db_maintenance` ile başlar. API katmanından [`event_bus`](../event_bus.py) ile gevşek bağlıdırlar.

---
İlgili: [proje geneli](../../../../../README.md) · [servers/](../api/README.md) · [config/](../../../config/README.md) · [mimari](../../../../../docs/ARCHITECTURE.md)

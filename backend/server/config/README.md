# config/ — Uygulama Yapılandırması

> ## ⚠️ ESP ALT SİSTEMİ ŞU AN DEVRE DIŞI (2026-09-11)
>
> Sahip ESP kartlarını sistemden **söktü**. Bobin 6-7 zaten 2026-09-10'da STM32'ye taşınmıştı;
> geriye ESP olarak yalnız **slot 8** kalmıştı ve o da artık takılı değil.
>
> **Tek kaldıraç:** `PEMF_ESP_ENABLED` (varsayılan `0`) → `backend/server/src/pemf_backend/device/live_state.esp_etkin()`
> * `0` — MQTT dinleyicisi hiç başlamaz, `_mqtt_publish` yayın yapmadan `False` döner,
>   arayüzde "ESP / MQTT" rozeti çizilmez (durum `devre_disi`, arıza değil).
> * `1` — aşağıda anlatılan her şey **aynen** geri gelir.
>
> ⚠️ **KOD SİLİNMEDİ, SİLİNMEYECEK** (sahip: "ileride tekrar hibrit ESP+STM ya da sadece ESP
> sistemine dönebilirim"). Bu belgedeki MQTT/Mosquitto anlatımı **geçerlidir** — yalnız bugün
> kullanılmıyor. Kapı: `backend/server/tests/test_internetsiz_ve_esp_kapali.py`.


Backend'in okuduğu statik yapılandırma dosyaları. (Çalışma-zamanı özellik bayrakları **burada değil** —
kök `.env.example`'daki `PEMF_*` değişkenlerindedir.)

## Dosyalar
| Yol | İçerik |
|---|---|
| `config.json` | ⚠️ **Git-dışı** (`.gitignore`; temiz klonda YOK — yalnız yerel kopya). Çalışan uygulamanın kullanıcı config'i `<PEMF_DATA_DIR>\PEMF_GUI\config.json` (yoksa `~/.pemf_gui`), varsayılanlar pakete gömülü `config.json.template`'ten gelir. Ana app config: MQTT `mode:local` (Mosquitto 127.0.0.1:1883, HiveMQ bulut kaldırıldı), zamanlayıcılar, performans (sensör penceresi, sqlite batch, bulut-sync temposu) |
| `config.json.template` | Yukarıdakinin temizlenmiş şablonu |
| `pemf_config.json` | ⚠️ **KULLANIM DIŞI** (denetim 2026-08-03: hiçbir kod okumuyor; dosyanın kendi `_DEPRECATED` notu var). Eski sunucu-ağ config'i (`http_port 5080`, `websocket_port 5555`, UDP keşif 5766, `max_esp_devices 8`, SSL kapalı) — değerleri CANLI YAPILANDIRMA DEĞİL. Gerçek ayarlar: CORS/host/auth → `infra/deploy/*.env` (`PEMF_CORS_ORIGINS`/`PEMF_API_HOST`/`PEMF_REQUIRE_AUTH`); app ayarları → `config.json` + `backend/server/src/pemf_backend/common/production_config_manager.py`. Yeni ayar EKLEME |
| `credentials/` | **Sırlar** — depoda YOK (`.gitignore`). Elle koşulan `credential_manager` CLI'ı aynı adlı dosyaları `<veri kökü>/config/credentials/` altına yazar (`credentials.json`, `mosquitto_acl.conf`, `mosquitto_passwords.txt`, `hivemq_users.json`, `secrets_coil_<n>.h` ESP sır başlığı); çalışan backend bu dizini okumaz / yazmaz |
| `mosquitto/mosquitto.conf` | Yerel broker: `listener 1883 0.0.0.0`, taban `allow_anonymous true` + sonda `include_dir conf.d` — A-04 · D1.104: `PEMF_Backend.exe --mqtt-kimlik hazirla` oraya kimlik parçası (`allow_anonymous false` + parola + ACL) yazınca broker KİMLİKLİ olur; hazırlanmamışsa anonim (hotspot-subnet firewall + WPA2 ile savunulur), persistence kapalı |

## Notlar
- **Bobin GPIO haritası yalnız firmware'dedir** (`../../../firmware/stm32_pemf/Core/Src/main.c`), config'te değil.
- `credentials/` dosyalarını yalnız **elle koşulan CLI** [`backend/server/src/pemf_backend/security/credential_manager.py`](../src/pemf_backend/network/README.md) üretir (`python -m pemf_backend.security.credential_manager …`); çalışan backend onu içe aktarmaz / çağırmaz. Yerel broker kimliğini bugün `PEMF_Backend.exe --mqtt-kimlik hazirla` (`backend/server/src/pemf_backend/network/mqtt_kimlik.py`, A-04) hazırlar.
- ⚠️ `credentials/` sır içerir → repoya girmemeli / ACL-kilitli olmalı (bkz. [`../src/pemf_backend/security/file_acl.py`](../src/pemf_backend/common/README.md)).

---
İlgili: [backend/server/src/pemf_backend/ (credential_manager)](../src/pemf_backend/network/README.md) · [backend/server/src/pemf_backend/security/secrets_manager](../src/pemf_backend/common/README.md) · [infra/deploy/ (env profilleri)](../../../infra/deploy/README.md)

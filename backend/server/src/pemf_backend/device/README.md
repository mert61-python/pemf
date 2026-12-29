# device/ — Donanım Kontrol Katmanı (STM32 bobinler)

STM32 bobin komutlarının **tek geçiş noktası** (choke-point). API katmanı ile seri-port sürücüsü arasında durur.

> Not: klasör normal bir pakettir (`__init__.py` var); import `pemf_backend.device.hardware_controller` biçimindedir.

## Dosyalar
| Dosya | Görev |
|---|---|
| `hardware_controller.py` | **`HardwareController`** — STM32 bobin paketlerini kurar/normalize eder ve core kuyruğuna iter. Bellek-içi **7-bobin** durumunu (`STM_BOBIN_SAYISI = 7`) `RLock` altında tutar; **2 Hz keep-alive** (`KEEP_ALIVE_INTERVAL_S = 0.5`) thread'i çalıştırır — firmware'in 1500 ms ölü-adam watchdog'una ~1000 ms pay bırakır, düşürmeyin; **bobin-başı monotonik süre-deadline'ı** (donanım-tarafı güvenlik watchdog'u) uygular; düşen STOP çerçevelerini `STOP_RESEND_TICKS` tur (≈3 sn) **yeniden göndermeyi DENER**. ⚠️ `stop_all_coils` / `update_coil(start=False)` dönüşü "STOP paketi donanım **kuyruğuna VERİLDİ**" demektir — porta teslim ya da fiziksel teyit DEĞİL (kuyruk alamazsa `False`; gönderici iş parçacığı ölmüşken de `True` dönebilir — B-1.23, açık madde). Sınırlar için [`../device/stm32_protocol_limits.py`](../common/README.md) kullanır. |
| `current_sensing.py` | Akım sensörünü kapalı tutan tek bayrak |
| `driven_frequency.py` | Kart frekansı tam sayıya kırparak bildirir; onayladığı paketin virgülden sonrasını canlı ekrana taşır (yalnız gösterim) |
| `liveness_guard.py` | Karta giden canlılık paketinin aralığını izler |
| `estop_latch.py` | **ACİL DURDURMA MANDALI + SÜRÜŞ NESLİ** (D1.81 · sahip kararı Y4) — her acil durdurma mandallar, yalnız operatörün ayrı ve bilinçli "Kilidi aç"ı (UX-011; eski adı "Sıfırla" — uç aynı: `POST /api/hardware/estop_mandali/sifirla`) kaldırır, kilidi açmak BAŞLATMAZ. Her durdurma nesli artırır; START niyeti nesli niyet anında alır ve `HardwareController` onu DURUM KİLİDİ ALTINDA denetler → tahmin sırasında gelen durdurma uçuştaki START'ı diriltemez. YALNIZ START'ı reddeder (Ö.4-Y8). Yaprak modül (stdlib) |
| `firmware_flash_window.py` | Kart yazılımı yüklenirken sürüşü kapatan bayrak; `update`'e konsa karşılıklı bağımlılık doğar |
| `live_state.py` | Canlı cihaz durumunun tek kaynağı; WS istemci kaydı + serileştirilmiş broadcast; STM/bobin/seans/hasta canlı-güncelleme fonksiyonları. `activeTreatment.sureIsliyor`: AI Pro seansında süre işliyor mu (duraklarken `false`; seans yokken ve öteki seanslarda `null`) |
| `mlx_guard.py` | **MLX90393 bekçisi** — kayıp sensörü firmware yeniden arar; 10 sn içinde dönmezse kullanıcıya TEK sefer "manyetik alan sensörü düştü — kabloyu çıkarıp takın ya da kartın gücünü kesin" uyarısı, dönünce "yeniden bağlandı" |
| `mlx_offset.py` | **MLX90393 sıfır ofseti çıkarımı** — bobinler kapalıyken ölçülen eksen merkezi uygulamadaki B'den çıkarılır (sensörün kendi kayması ~0,34 mT ölçüldü; firmware değişmez). Bağlantı yeni açıldığında ilk birkaç saniye ham değer görünür |
| `sensor_recorder.py` | **Sensör telemetrisi yerel CSV kaydedici** (sahip kararı 2026-09-09) — kayıt HER ZAMAN açık; mevcut `pemf/coil/+/sensors` aboneliğine takılır (yeni abonelik/ağ yükü YOK). ⚠️ Hasta DB'sine YAZMAZ: ~16 MB/gün telemetri her açılış yedeğini şişirir ve tıbbi kaydın geri-yükleme süresini bozar |
| `stm32_id.py` | **STM32 firmware kimliği** — açılış banner'ını ayrıştırır (`STM_READY: DDS v2.x …` — banner ve uyum eşikleri `firmware/stm32_pemf/README.md`) ve **uyum denetimi** yapar. Öncesinde `headless_core.py` yalnız `"STM_READY" in decoded` bakıyordu — "bağlı" ile "uyumlu" aynı sanılıyordu |
| `stm32_protocol_limits.py` | **Güvenlik-limit sabitleri + normalizer'lar** — 7 STM (1-7) / 1 ESP (slot 8) bobin ⚠️ 2026-09-11'de düzeltildi (5/8 yazıyordu, 7-bobin geçişinde atlanmıştı), freq 1 Hz–25 kHz (`DDS_ISR_HZ/2`), faz 0–360°, süre 0–9999 dk (0=sınırsız), AI-Pro duty tavanı 0.50. Python-tarafı STM duty-max **yok** (firmware doyurur) |
| `stm32_transport.py` | **`Stm32SerialTransport`** — STM32 port seçimi (`PEMF_STM_PORT` env / sabit `COM10` / ST-Link VCP oto-algılama USB VID/PID ile), 115200 baud açılış + handshake, güvenli sıfır-duty probe paketi |
| `stm32_uart.py` | **STM32 UART okuma TEK KAYNAK** — port seçimi + açılış banner'ını dinleme. ⚠️ `tools/dev/` DEĞİL `utils/`: sevk edilen pakete betiklerden yalnız altı `.ps1` girer (`tools/build/make_base_zip.py::ADD_SCRIPTS`), `scripts/*.py` **hiç gitmez** — orada kalsaydı sahada hiç bulunmazdı. Yazdırmaz, kütüphanedir |
| `sleep_blocker.py` | Bobin sürülürken bilgisayarı uyutmaz |

## Sistemdeki yeri
```
api/api_server.py  →  HardwareController  →  HeadlessCore HW kuyruğu  →  device/stm32_transport (seri, COM10) → STM32 (bobin 1-7)
                          (ESP slotu 8 AYRI yoldan: api_server → MQTT publish — ⚠️ `PEMF_ESP_ENABLED` varsayılan 0, kart sökülü; `live_state.esp_etkin()` false iken `_mqtt_publish` yayın YAPMADAN False döner)
```
- Canlı bobin durumu ayrıca [`../device/live_state.py`](../api/README.md)'de aynalanır.
- STM32 seri portu [`../headless_core.py`](../headless_core.py)'un sahip olduğu `Stm32SerialTransport`'tur.

## ⚠️ Dikkat
- **Süre-deadline ve keep-alive hasta güvenliğidir** — bu davranışları zayıflatma. `emergency_stop` / süre-watchdog ile birlikte katmanlı korumadır.
- **Tedavi güvenlik-sınırı (safety clamp) YOK** (bilinçli, B-1.5; Ö.4-Y9 — geri EKLENMEZ): backend'de STM duty tavanı (`STM32_DUTY_MAX_RATIO = None`) ve sıcaklık eşiği yok, termal kesme hiçbir katmanda yok (A-47). Duty üst sınırı FIRMWARE'dedir ve TAŞIYICIDIR (shoot-through): kart kip tavanının üstünü NACK'ler (`main.c` `DUTY_MAX_BIPOLAR` 0,5 · `DUTY_MAX_UNIPOLAR` 1,0 — D1.101 · Y20), ISR bipolar darbeyi `tpp/2 − DDS_BIPOLAR_GAP_TICKS` ile kıstırır.
- ⚠️ **Protokol-geçerlilik sınırı AYRIDIR ve TAŞIYICIDIR — kaldırmayın:** `update_coil` / `start_all_coils` çağrı yerinde `normalize_frequency_hz` (1–25000 Hz), `normalize_phase_deg` (0–360°) ve `duty_percent_to_ratio` (alt sınır 0) uygulanır (`device/stm32_protocol_limits.py`). Firmware aralık dışı freq/fazı ve negatif duty'yi NACK'ler (`main.c` `RANGE coil=… field=freq|phase`, `duty < DUTY_MIN`) → sınır kaldırılırsa paket reddedilir ve bobin SESSİZCE sürülmez. ESP yolu (slot 8) ayrıca `normalize_esp_frequency_hz` (≤1000 Hz) kullanır. Kapı: `backend/server/tests/test_hc_protocol_limit_carrier.py` (D1.01) — `update_coil`: frekansın İKİ ucu (0,5 Hz → 1 Hz; 99999 → 25000), fazın iki ucu, duty'nin alt ucu; `start_all_coils`: frekansın iki ucu ve fazın üst ucu. 0 Hz bilerek ölçülmez (A-05 → D1.53).

---
İlgili: [servers/](../api/README.md) · [utils/](../common/README.md) · [firmware/](../../../../../firmware/README.md) · [mimari](../../../../../docs/ARCHITECTURE.md)

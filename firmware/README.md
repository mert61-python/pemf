# firmware/ — Bobin-Sürücü Firmware'leri (STM32 + ESP)

> **TEK kaynak: `firmware/stm32_pemf`** (`stm32_pemf_unipolar` ayna projesi 2026-09-11'de kaldırıldı). Kaynaktaki **v2.7**, 2.4.5'ten beri
> uygulamayla gelen ve önerilen kart yazılımıdır; v2.5 / v2.6 kartlar da çalışır ([`stm32_pemf/README.md`](stm32_pemf/README.md)).
>
> Sürüş kipi İKİ katmanlıdır:
> 1. **Donanım yeteneği (derleme zamanı)** — `PEMF_BOBIN_UNIPOLAR_MASKESI = 0x60`: bobin 6-7
>    sürücülerinde ikinci yarım köprü FİZİKSEL OLARAK YOK, bu bir **taban**tır, seçim değil.
> 2. **Operatör isteği (çalışma zamanı)** — pakete eklenen `unipolar_maskesi` baytı; arayüzdeki
>    **Sürüş Kipi** düğmesi gönderir. Firmware `etkin = yetenek || istek` uygular, yani
>    yeteneksiz bobin isteğe rağmen unipolar kalır. Uygulanan kip ACK'te `K=<maske>` döner.


Klinik cihazının bobinlerini süren gömülü firmware'ler. 2026-08-19'dan beri **hepsi burada, tek çatı**:

| Alt klasör | Ne | Bobin |
|---|---|---|
| [`stm32_pemf/`](stm32_pemf/README.md) | STM32F429 CubeIDE projesi — **TEK KAYNAK, main.c dahil**. Bobin başına bipolar (IN_A+IN_B) veya unipolar (yalnız IN_A); kip çalışma zamanında seçilir. | **1-7 (seri)** |
| [`esps3_pemf_coil/`](esps3_pemf_coil/README.md) | ESP32-S3 (tam-köprü + BLE) | — (tarihçe: eski bobin 6-7) |
| [`esp8266_pemf_coil/`](esp8266_pemf_coil/README.md) | ESP8266 (yarım-köprü, tek faz) | 8 (MQTT) |

> ### 🔴 `g_printf_float_zorla` SATIRINI SİLMEYİN
> `stm32_pemf/Core/Src/main.c` başındaki `&_printf_float` başvurusu kaldırılırsa **bütün
> sensör telemetrisi sessizce ölür** (newlib-nano'da `%f` hiçbir şey basmaz, hata da vermez).
> 2026-09-11 saha arızasının kök nedeni buydu. Ayrıntı + eşikler:
> [`stm32_pemf/README.md`](stm32_pemf/README.md).

Bu dosyanın altı **STM32 firmware'ini** anlatır; kanonik kaynak
`stm32_pemf/Core/Src/main.c` (elle yazılmış; satır sayısı belgede TUTULMAZ — `wc -l`; SYM-BIPOLAR + derleme-kapılı NTC). Güncel DDS banner'ı, sensör katmanı (MLX90393 yeniden bağlanma dahil) ve uyum eşikleri: [`stm32_pemf/README.md`](stm32_pemf/README.md).
⚠️ Eski `firmware/main.c` kök kopyası 2026-08-19'da SİLİNDİ — iki kopya sessiz ayrışma üretiyordu
(`firmware/tests/test_stm_main_health.py` geri gelmesini engeller). Derleme: CubeIDE'de `stm32_pemf/` aç → Build.

- **MCU:** STM32F429ZI (STM32F4, Nucleo-144), SYSCLK 168 MHz.
- **Ne sürer:** **7-kanal** yazılım DDS bobin PWM. TIM1 @50 kHz ISR, BSRR ile 14 GPIO'yu (bobin-başı IN_A/IN_B) yazılımla sürer; bobin-başı bağımsız frekans/duty/faz.
  Bobin 1-5 bipolar **ya da** unipolar sürülebilir (operatör seçer); bobin 6-7 sürücüsü tek yönlü → **daima unipolar**.
- **Protokol:** USART3 @115200 (ST-Link VCP) ikili protokol — **121 byte** `BinaryCmdPacket_t`
  (`0xAA 0x55` + duty/phase/freq/duration[7] + `ref_ms` + `unipolar_maskesi` + CRC32), yanıt
  `STM_OK`/`STM_NACK`/`STM_READY`. ⚠️ **ATOMİK SEVK:** 88 → 120 (2026-09-10, 7 bobin) → **121**
  (2026-09-11, kip alanı). Eski firmware yeni paketi CRC'den düşürür → `STM_NACK: CRC` seli ve
  HİÇBİR bobin çalışmaz. Paket biçimini değiştiren backend yayınında kart da güncellenir; uyum el sıkışmada denetlenir (banner `proto=` / `pkt=`, `assets/release/firmware_uyum.json`). Backend tarafı: [`../backend/server/src/pemf_backend/device/stm32_transport.py`](../backend/server/src/pemf_backend/device/README.md) + [`../backend/server/src/pemf_backend/device/hardware_controller.py`](../backend/server/src/pemf_backend/device/README.md).
- **ESP bobini (8) — bugün KAPALI** (`PEMF_ESP_ENABLED`; ESP kodu SİLİNMEZ): ESP8266 **slave**
  ([`esp8266_pemf_coil/`](esp8266_pemf_coil/README.md), tek faz — 8266'da GPIO7 flash hattı olduğu için sync
  KULLANILMAZ). Faz 4 (2026-09-10, 7 bobin): bobin 6-7 STM32'den sürülür (`backend/server/src/pemf_backend/device/live_state.py`
  `STM_COIL_IDS = set(range(1, 8))`, `ESP_COIL_IDS = {8}`). ~~**ESP bobinler (6-8):** ESP32-S3 / ESP8266 **slave**, PB1'deki
  master sync-pulse ile senkron. … [`esps3_pemf_coil/`](esps3_pemf_coil/README.md) (6-7, tam-köprü, faz senkron GPIO7'de)~~
  — TARİHÇE; ESP32-S3 kodu korunur.

## Güvenlik mantığı (firmware içinde)
- Aralık clamp'leri: `DUTY_MIN` / `FREQ_MIN..FREQ_MAX` / faz `0..360` / `DURATION_MAX_MINUTES 9999` + CRC + NACK.
- **Watchdog "Ölü Adam Devresi":** herhangi bobin aktif + seri >1500 ms yoksa → tüm duty 0.
- Bobin-başı **süre auto-stop**; A/B geçişlerinde **dead-time** (yapısal GAP + NOP break-before-make); duty **slew-rate** sınırlayıcı + **yarım-periyot − `DDS_BIPOLAR_GAP_TICKS` klempi** (HG-2 simetrik bipolar; eski `tpp-1` tavanı kalktı).
- ⚠️ **Dead-time süresi ÖLÇÜLMEMİŞTİR.** `DDS_DEADTIME_NOP_ITERS` (=21) `volatile` bir NOP
  döngüsüdür; gerçek süre `-O` seviyesine, FLASH bekleme durumlarına ve ART hızlandırıcıya
  bağlıdır (kaba tahmin ~0.75–1.25 µs). Daha önce belgelerde **üç farklı ve yanlış** değer
  yazıyordu (40 µs / 500 ns / kod). Bu, tam-köprüye karşı **tek yazılım korumasıdır** — MCU'da
  donanımsal dead-time üreteci yoktur. Değiştirmeden önce **osiloskopla ölçün**: IN_A düşen
  kenarı ↔ IN_B yükselen kenarı arası, MOSFET/sürücünün turn-off gecikmesinden büyük olmalı.

## Fault işleyici yaması (`stm32f4xx_it.c`) — ✅ UYGULANDI (2026-08-19 akşam)

Yama `stm32_pemf/Core/Src/stm32f4xx_it.c` **USER CODE bloklarına işlendi** (CubeMX
yeniden-üretimde korur): dört fault işleyicisi (`HardFault`/`MemManage`/`BusFault`/`UsageFault`)
artık boş `while(1)`e girmeden ÖNCE `PEMF_ForceAllCoilOutputsLow()` + `NVIC_SystemReset()`
çağırır. Gerekçe: fault'ta main() durur → 1500 ms ölü-adam bir daha koşamaz → bobinler
enerjili kalırdı. Sahadaki v2.6 bu yamayı içerir. Tezgâhta fault enjeksiyonu (örn. geçici `*(volatile int*)0 = 0;`) ile reset + LOW
davranışının ölçüldüğüne dair kayıt YOK. Aşağıdaki talimat REFERANS olarak durur (yamanın içeriği budur):

```c
/* USER CODE BEGIN PFP */
extern void PEMF_ForceAllCoilOutputsLow(void);
/* USER CODE END PFP */
```

Ardından **dört** işleyicinin `USER CODE BEGIN <ad>_IRQn 0` bloğuna (marker adları:
`HardFault`, `MemoryManagement`, `BusFault`, `UsageFault`):

```c
  PEMF_ForceAllCoilOutputsLow();   /* önce bobinleri kes */
  NVIC_SystemReset();              /* sonra MCU'yu resetle */
```

Reset sonrası `g_pwm_started = 0` ve `Coil_GpioInit` tüm pinleri LOW başlattığı için
kendiliğinden yeniden ateşleme olmaz.

> **IWDG bilinçli olarak EKLENMEDİ.** Bağımsız donanım watchdog'u main() döngüsünün her turda
> süre sınırına uymasını gerektirir; yanlış timeout tedavi ortasında MCU resetine yol açar.
> Tezgâh ölçümü isteyen ayrı bir iştir.

## Derleme doğrulaması

Artık HAL + CMSIS başlıkları **projede** (`stm32_pemf/Drivers/`) — tam derleme için CubeIDE'de
`stm32_pemf/` aç → Build (ölçüldü 2026-08-19: **0 hata / 0 uyarı**, `-Wall`). CubeIDE olmadan
komut satırından sözdizimi/tip kontrolü de mümkün:

```powershell
arm-none-eabi-gcc -c -mcpu=cortex-m4 -mthumb -mfpu=fpv4-sp-d16 -mfloat-abi=hard `
  -DUSE_HAL_DRIVER -DSTM32F429xx -Wall -Wextra -O2 `
  -Istm32_pemf\Core\Inc -Istm32_pemf\Drivers\STM32F4xx_HAL_Driver\Inc `
  -Istm32_pemf\Drivers\CMSIS\Include -Istm32_pemf\Drivers\CMSIS\Device\ST\STM32F4xx\Include `
  stm32_pemf\Core\Src\main.c -o main.o
```

**Beklenen sonuç: SIFIR uyarı.** (Daha önce 4 adet `-Wsign-compare` "bilinen uyarı" olarak
kabul ediliyordu — `for (int i = 0; i < NUM_COILS; i++)` ile `NUM_COILS`'un `5U` olması
karşılaştırması. Denetim 2026-08-04'te döngü sayaçları `uint32_t`'ye çevrildi; artık
`-Wall -Wextra` temiz. Uyarıları sıfırda tutun: gürültü, gerçek bir uyarıyı görünmez yapar.)

## Bilinen sınırlar (denetim 2026-08-04)

Aşağıdakiler **kusur olarak biliniyor ve bilinçli olarak kod değişikliği yapılmadı.** Amaç, sonraki
okuyucunun bunları "zaten hallolmuş" sanmaması.

### Süre sınırı tek başına bir güvenlik sınırı DEĞİL (#69)
Bobinin `dur_min` süresi dolunca firmware duty'yi sıfırlar ve `g_start_ms[i]`'yi 0'lar. Ancak ISR'ın
shadow→active bloğu "duty>0 ve `g_start_ms==0` ise süreyi başlat" der.

**Mekanizma (dikkat — sık yanlış anlatılıyor):** bobin çalışırken `g_start_ms` sıfır *değildir*,
dolayısıyla keep-alive paketleri sayaca **dokunmaz**; süre normal işler ve dolduğunda auto-stop
bobini kapatır. Sorun ondan *sonra* başlar: auto-stop `g_start_ms`'i 0'lar, host ise ölü-adam
watchdog'u (1500 ms) yüzünden aynı paketi (duty>0) 2 Hz göndermeye **devam etmek zorundadır** →
bir sonraki paket "kapalıyken açıldı" sayılıp süreyi baştan başlatır. Net sonuç: sınır tedaviyi
**sonlandırmaz**, süre-dolar/yeniden-başlar döngüsüne sokar. Enerjilemeyi gerçekten sınırlayan tek mekanizma host tarafındaki
`backend/server/src/pemf_backend/device/hardware_controller.py` → `_coil_deadline`'dır; **silinirse bobin süresiz enerjili
kalır.** Regresyon kapısı: `backend/server/tests/test_stm32_source_parity.py::test_host_tarafi_sure_deadlineI_hala_uygulaniyor`.

Firmware'de düzeltilmedi çünkü keep-alive'ı "yeni tedavi"den ayırmak **sabit boylu** pakete
(bugün 121 bayt; o gün 88'di)
sıra-numarası/başlat-bayrağı eklemeyi gerektirir (firmware + backend + simülatör üçünü birden
değiştiren protokol değişikliği). "Süre doldu" mandalı alternatifi ise hekimin aynı parametrelerle
yeniden başlat demesini sessizce etkisiz kılabilirdi — klinik bir cihazda kötü bir başarısızlık biçimi.

### Brown-out / PVD yapılandırılmıyor (#71)
`SystemClock_Config` yalnız HSE+PLL kurar; **BOR seviyesi (option byte) ve PVD kesmesi
ayarlanmıyor.** Besleme düşerken MCU tanımsız bir bölgede çalışabilir: GPIO'lar periyot ortasında
donarsa tam-köprü tek yönde DC olarak enerjili kalır (`PEMF_ForceAllCoilOutputsLow` yalnız
çağrılırsa yardımcı olur). Doğru çözüm, BOR'u option byte'tan `BOR_LEVEL_3`'e almak ve PVD ISR'ında
`PEMF_ForceAllCoilOutputsLow()` çağırmaktır.

Burada kod eklenmedi çünkü ~~bu depoda **gerçek CubeMX HAL başlıkları yok**~~ (O GÜN yoktu — BAYAT: bugün
`firmware/stm32_pemf/Drivers` altında 90 takipli HAL/CMSIS dosyası var, `git ls-files firmware/stm32_pemf/Drivers | wc -l`). Derleme doğrulaması,
denetim sırasında geçici olarak yazılan asgari bir **stub-HAL** ile yapıldı (`arm-none-eabi-gcc
-mcpu=cortex-m4 -O2 -Wall -Wextra -Wsign-compare` → 0 uyarı). ⚠️ O stub depoda DEĞİLDİR ve
bilerek öyle bırakıldı: sahte bir HAL'i depoya koymak, gerçek API yüzeyiyle karıştırılma riski
taşır. Stub yalnızca *bizim kodumuzun kendi iç tutarlılığını* sınar; `HAL_PWR_ConfigPVD` /
`HAL_FLASHEx_OBProgram` gibi çağrıların imzalarını **doğrulayamaz**. Denetlenmemiş bir güç-yönetimi çağrısı eklemek, doğrulanmış bir
düzeltmeden daha risklidir. Bu madde donanım erişimi olan bir oturuma bırakıldı.

## ⚠️ Dikkat
- **Termal/sıcaklık kesme mantığı bu firmware'de YOK.**

  > ⚠️ **DÜZELTME 2026-08-09 (denetim, Tier 2).** Burada önceden *"termal koruma sensör/ESP
  > tarafındadır"* yazıyordu. **Bu ifade 1-5 numaralı bobinler için DOĞRU DEĞİLDİ** ve yanlış
  > güvence veriyordu.
  >
  > **GÜNCEL TOPOLOJİ (Faz 4, 2026-10 — A-47):**
  >
  > | Bobin | Sürücü | Sıcaklık ölçümü | Termal kesme |
  > |---|---|---|---|
  > | 1-5 | STM32 (seri, binary paket) | **YOK** — bobin 1-5'te sıcaklık sensörü yok (yalnız ACS712 akım, `STM_TELE` `I=`) | **YOK** (A-47) |
  > | 6-7 | STM32 (seri) | var — I2C MLX90614, `STM_TELE` satırının `T=` alanı (`stm32_pemf/Core/Inc/pemf_sensor.h`) | **YOK** (A-47; 48 °C üstü yalnız görsel uyarı) |
  > | 8 | ESP8266 (MQTT — ESP bugün kapalı) | var (`pemf/coil/8/sensors` → `object_temp`) | ESP8266 firmware'inin kendi 100 °C kesmesi (Y40 — A-47 kapsamı dışında) |
  >
  > TARİHÇE — 2026-08-09 ölçülen durum (o günün 5 STM + 3 ESP topolojisi):
  >
  > | Bobin | Sürücü | Sıcaklık ölçümü | Termal kesme |
  > |---|---|---|---|
  > | 1-5 | STM32 (binary paket) | **YOK** — pakette sıcaklık alanı yok, STM sıcaklık yayınlamaz | **YOK** |
  > | 6-8 | ESP32 (MQTT) | var (`pemf/coil/<id>/sensors` → `object_temp`) | yalnız arayüz eşiği |
  >
  > ~~Tek kesme mantığı bir React bileşenindedir (`CoilParameterPanel.tsx`,
  > `SAFE_TEMP_CUTOFF = 48 °C`) ve `objectTemp` üzerinden çalışır.~~ (A-47 ile o kesme de KALDIRILDI — bugün 48 °C
  > üstü yalnız görsel uyarı, `SICAKLIK_UYARI_ESIGI_C`.) 1-5 için bu değer **hiç
  > gelmediğinden** (`live_state` varsayılanı `0.0`) koşul **hiçbir zaman** sağlanamaz — yani
  > 8 bobinin 5'i hastanın üzerinde **hiçbir sıcaklık koruması olmadan** enerjilenir.
  >
  > Yanlış güvence, korumasızlıktan tehlikelidir: bu satıra bakan biri korumanın var olduğunu
  > sanıp donanım tarafında önlem almayı erteler. **Gerçek çözüm donanımdadır** — 1-5 için
  > sıcaklık sensörü + STM telemetrisi + firmware tarafında kesme. O yapılana kadar bu sınır
  > BİLİNEREK taşınmalı ve kullanıcı arayüzü de "ölçülmüyor" demelidir (bkz.
  > `CoilParameterPanel` sıcaklık rozeti).
  >
  > ⚠️ **GÜNCELLEME 2026-08-19 (HG-1) — TARİHÇE:** `main.c` içine **tam bir NTC termal kesme** eklendi ama
  > **derleme-kapılı** (`PEMF_NTC_TERMAL_ENABLED 0` — NTC donanımı bağlı değilken kod derlenmez,
  > davranış birebir eski). ~~NTC'ler (bobin başına 10k NTC + 10k bölücü; ADC pinleri PA0/PA3/PA4/
  > PC0/PC3) fiziksel bağlandıktan sonra 1 yapın: 48/45 °C histerezisli kesme + kilitliyken
  > re-enerji reddi + `STM_EVT: TERMAL` seri satırı. Kablolamaya göre `g_ntc_kanal` tablosunu
  > güncelleyin ve Beta/R25'i NTC veri sayfasıyla doğrulayın.~~
  >
  > ⛔ **KAPANDI — A-47 (sahip kapalı kararı, 2026-09-29): NTC termal kesme YOK, bayrak `0` kalır; üstü çizili "1 yapın"
  > önerisi UYGULANMAZ.** ADC1 kanalları (PA0/PA3/PA4/PC0/PC3) 2026-09-10'da ACS712 akım sensörlerine devredildi; bayrak 1
  > yapılırsa `stm32_pemf/Core/Src/pemf_amps.c:35-36` `#error` ile derleme DURUR (D5.06'dan beri gerçekten — tek tanım ortak başlıkta
  > `stm32_pemf/Core/Inc/pemf_amps.h:71-73`; önceden yalnız `main.c`'deydi ve korkuluk ölüydü, B-8.14). Kapılar:
  > `firmware/tests/test_ntc_acs712_guard_in_preproc_D5_06.py` (önişlemci) · `firmware/tests/test_ntc_guard_doc_same_as_source_D6_35.py` (belge).
- **DALGA SÖZLEŞMESİ DEĞİŞTİ (HG-2, 2026-08-19):** STM DDS artık **simetrik bipolar** —
  A darbesi `[0,duty)`, B darbesi `[yarım, yarım+duty)`, aralarda **ikisi de LOW** → her duty'de
  net DC = 0 (ESP S3/8266 ile aynı anlam; duty = yarım-periyot doluluk oranı, tavan ~%50).
  Eski sözleşme (bir bacak hep enerjili) duty≠%50'de `V·(2·duty−1)` DC-bias üretiyordu →
  denetim HG-2. ⚠️ **Aynı sayısal duty'de teslim edilen enerji/alan ESKİ dalgadan FARKLIDIR** —
  ~~tezgahta doz yeniden kalibre edilmeli (skop + alan probu).~~ ⛔ Doz kalibrasyonu KALDIRILDI — YAPILMAYACAK (sahip
  kararı 2026-09-21 · Ö.4-Y5; `docs/VERIFICATION.md` §16). Kilit: `firmware/tests/test_stm_wave_contract.py`.
- Protokol-geçerlilik sınırları ve firmware duty klempi **hasta güvenliğidir** — zayıflatma. Backend'de tedavi duty tavanı YOK (Y9, `STM32_DUTY_MAX_RATIO = None`); frekans (STM 1–25000 Hz, ESP ≤1000 Hz) ve faz (0–360°) backend'de TAŞIYICI olarak normalize edilir; duty üst sınırı firmware'dedir (kip tavanı üstü NACK — `DUTY_MAX_BIPOLAR` 0,5 / `DUTY_MAX_UNIPOLAR` 1,0; ISR bipolar klempi `tpp/2 − DDS_BIPOLAR_GAP_TICKS`). Testler: `backend/server/tests/` altında `test_stm32_protocol_limits.py` · `test_hc_protocol_limit_carrier.py` · `test_clamp_doc_three_way_split_D6_04.py`.

---
İlgili: [backend/server/src/pemf_backend/](../backend/server/src/pemf_backend/device/README.md) · [backend/server/src/pemf_backend/device/stm32_*](../backend/server/src/pemf_backend/device/README.md) · [testler](../tools/testkit/README.md) · [mimari](../docs/ARCHITECTURE.md)

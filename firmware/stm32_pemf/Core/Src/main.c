/**
 ******************************************************************************
 * @file    main.c
 * @brief   STM32F4 — 7-Kanal Yazılımsal DDS Bipolar Full Bridge PWM Kontrolörü
 * @version 2.3.0 (Software DDS — SYM-BIPOLAR Full Bridge + ref_ms Senkron Desteği)
 *
 * ============================================================================
 * MİMARİ ÖZET
 * ============================================================================
 *
 *  ┌───────────────────────────────────────────────────────────────────────┐
 *  │  YAZILIMSAL DDS BİPOLAR FULL BRIDGE                                 │
 *  │                                                                     │
 *  │  TIM1 (50 kHz Kesme Kaynağı) — APB2, 168 MHz                       │
 *  │    Yalnızca Update Interrupt üretir — PWM kanalı KULLANILMAZ        │
 *  │    Her kesmede yazılımsal DDS ile 7 bobinin GPIO çıkışı üretilir    │
 *  │                                                                     │
 *  │  GPIO Çıkışları (Push-Pull, doğrudan BSRR ile sürülür):            │
 *  │    PC8  (IN_A Bobin 1)   PD12 (IN_B Bobin 1)                      │
 *  │    PC9  (IN_A Bobin 2)   PE10 (IN_B Bobin 2)                      │
 *  │    PD10 (IN_A Bobin 3)   PD11 (IN_B Bobin 3)                      │
 *  │    PC6  (IN_A Bobin 4)   PC7  (IN_B Bobin 4)                      │
 *  │    PA8  (IN_A Bobin 5)   PA9  (IN_B Bobin 5)                      │
 *  │    PE13 (IN_A Bobin 6)   PE12 (IN_B Bobin 6)                      │
 *  │    PE15 (IN_A Bobin 7)   PD13 (IN_B Bobin 7)                      │
 *  │                                                                     │
 *  │  Her bobin BAĞIMSIZ faz kaydırmasına sahiptir!                      │
 *  │  Dead Time: A/B geçişinde NOP döngüsü (DDS_DEADTIME_NOP_ITERS) — ÖLÇÜLMEMİŞ  │
 *  │  DALGA (HG-2, 2026-08-19): SİMETRİK BİPOLAR — A=[0,duty), B=[½,½+duty),      │
 *  │  arada İKİSİ DE LOW → her duty'de net DC=0 (ESP S3/8266 ile AYNI sözleşme).  │
 *  │  Eski "bir bacak hep enerjili" sözleşmesi duty≠%50'de DC-bias üretiyordu.    │
 *  │                                                                     │
 *  │  SÜRÜŞ KİPİ — İKİ KATMANLI (2026-09-11 sahip isteğiyle yeniden yazıldı) │
 *  │                                                                     │
 *  │  ⚠️ ESKİ ANLATIM SİLİNDİ: burada bir süre `PEMF_SURUS_UNIPOLAR`     │
 *  │  derleme bayrağı ve "aynı main.c iki projede derlenir               │
 *  │  (stm32_pemf / stm32_pemf_unipolar)" yazıyordu. O ayna proje         │
 *  │  2026-09-11'de KALDIRILDI; TEK kaynak bu projedir.                   │
 *  │                                                                     │
 *  │  KATMAN 1 — DONANIM YETENEĞİ (derleme zamanı, pemf_surus.h):        │
 *  │    PEMF_BOBIN_UNIPOLAR_MASKESI = 0x60 → g_yalniz_unipolar[]         │
 *  │    Bit i set = bobin i+1 YALNIZ unipolar sürülebilir. Bu bir TABAN, │
 *  │    seçim DEĞİL: hiçbir istek onu kaldıramaz.                        │
 *  │                                                                     │
 *  │  KATMAN 2 — OPERATÖR İSTEĞİ (çalışma zamanı, paket baytı):          │
 *  │    BinaryCmdPacket_t.unipolar_maskesi → Coil_KipUygula()            │
 *  │    Arayüzdeki "Sürüş Kipi" düğmesi gönderir.                        │
 *  │                                                                     │
 *  │    ETKİN: g_unipolar[i] = g_yalniz_unipolar[i] || istenen[i]        │
 *  │    ACK her pakette `K=<etkin maske>` döndürür → düğmenin GERÇEKTEN  │
 *  │    ne yaptığı yalnız oradan doğrulanır.                             │
 *  │                                                                     │
 *  │  BİPOLAR  : A=[0,duty), B=[½,½+duty) — 4 kenar/periyot, alan −B↔+B  │
 *  │             duty tavanı ½periyot−GAP (⚠️ SHOOT-THROUGH koruması)    │
 *  │  UNİPOLAR : yalnız IN_A [0,duty), IN_B kalıcı LOW — 2 kenar/periyot │
 *  │             alan 0→+B, duty tavanı tpp−1 (tek anahtar, kısa devre   │
 *  │             riski yok)                                              │
 *  │                                                                     │
 *  │  PİN DURUMU — ⚠️ SAHİP DÜZELTMESİ 2026-09-11                        │
 *  │    Burada "IN_B pinlerine KABLO YOK" yazıyordu. **YANLIŞTI.**       │
 *  │    Bobin 1-5: TAM KÖPRÜ, İKİ PWM DE BAĞLI                           │
 *  │      1: PC8/PD12 · 2: PC9/PE10 · 3: PD10/PD11 · 4: PC6/PC7          │
 *  │      5: PA8/PA9        → bipolar da unipolar da sürülebilir         │
 *  │    Bobin 6-7: SÜRÜCÜ TEK YÖNLÜ, ikinci yarım köprü FİZİKSEL YOK     │
 *  │      6: PE13 (IN_A) · PE12 boşta   7: PE15 (IN_A) · PD13 boşta      │
 *  │      → DAİMA unipolar (maske 0x60'ın sebebi budur)                  │
 *  │    ⚠️ Bobin 6-7 ESP8266'dan STM'e TAŞINDI (sahip kararı 2026-09-10). │
 *  │    ⚠️ PEMF_BOBIN_TERS_MASKESI = 0x00 ve ÖYLE KALIR (sahip kararı    │
 *  │    2026-09-10): hiçbir bobinde A↔B ters DEĞİL, ters sargı bobin     │
 *  │    uçları çevrilerek DONANIMDA düzeltildi. Maskeyi açmak darbeyi    │
 *  │    yanlış bacağa taşır.                                             │
 *  │    Sürülmeyen pinler yine push-pull ÇIKIŞ + kalıcı LOW kurulur      │
 *  │    (yarım-köprü girişi için güvenli durum). Başka işe AYRILMIŞ pin  │
 *  │    YOK — ayırmak için coil_gpio[].portA/portB ve Coil_GpioInit      │
 *  │    değişmeli.                                                       │
 *  └───────────────────────────────────────────────────────────────────────┘
 *
 *  ┌───────────────────────────────────────────────────────────────────────┐
 *  │  GLITCH-FREE GÜNCELLEME MEKANİZMASI                                 │
 *  │                                                                     │
 *  │  PC ──UART──► ISR State Machine ──► g_shadow (main döngüsü)        │
 *  │                                           │                         │
 *  │                       DDS Periyot Başı    │ (her 500 tick = 10ms)   │
 *  │                                           ▼                         │
 *  │                        g_shadow.pending==1 → g_active              │
 *  │                           → duty_ticks[] + phase_ticks[] hesapla   │
 *  │                                                                     │
 *  │  Her 50kHz kesmede:                                                 │
 *  │    → Faz ofsetli tick hesapla                                       │
 *  │    → Bipolar A/B durumunu belirle                                   │
 *  │    → GPIO BSRR ile çıkışı güncelle                                 │
 *  └───────────────────────────────────────────────────────────────────────┘
 *
 * ============================================================================
 * UART PAKET FORMATI (AKTIF)
 * ============================================================================
 *
 *   BinaryCmdPacket_t (121 byte — 7 bobin + 2026-09-11'de eklenen kip alani):
 *     0xAA 0x55
 *     float duty[7]
 *     float phase[7]
 *     float freq[7]
 *     uint32_t duration[7]
 *     uint16_t ref_ms
 *     uint32_t crc32
 *
 *   d      = Duty cycle    : >= 0.0 (float ratio; üst limit yok, timer tick
 * saturasyonu fiziksel sınırı uygular) — 7 bobin p      = Faz açısı     : 0.0
 * – 360.0 (float, derece)                    — 7 bobin f      = Frekans  : 1.0
 *  – FREQ_MAX (float, Hz)                     — 7 bobin dur    = Süre (dakika)
 * : 0 – DURATION_MAX_MINUTES                        — 7 bobin ref_ms = Periyot
 * içi zaman ofseti (int, 0 – period_ms-1) Python tarafından time.monotonic() %
 * 1000 olarak hesaplanır. STM32, g_dds_tick'i bu değere göre hizalar (Sorun 1b
 * fix).
 *
 *   GUI handshake/ping de aynı binary formatta sıfır-duty paket gönderir.
 *   Paket geçerli ve CRC doğruysa STM32 "STM_OK" ACK mesajı döndürür.
 *
 * ============================================================================
 * DDS PARAMETRE HESABI
 * ============================================================================
 *
 *   SYSCLK = 168 MHz
 *   APB2   = 84  MHz (÷2)  →  TIM1 Saat = 168 MHz (×2)
 *
 *   TIM1 (Kesme Kaynağı):
 *     PSC=167, ARR=19 → 168MHz / 168 / 20 = 50 kHz
 *
 *   DDS Yazılımsal PWM:
 *     TICKS_PER_PERIOD = 50000 / 100 = 500  (100 Hz PWM çıkışı)
 *     Duty çözünürlüğü: 1/500 = 0.2%
 *     Faz çözünürlüğü : 360°/500 = 0.72°
 *
 * ============================================================================
 * DONANIM PIN HARİTASI (STM32F429ZI Nucleo-144) — Software DDS
 * ============================================================================
 *
 *   USART3  TX → PD8  (AF7)   USART3  RX → PD9  (AF7)
 *   [ST-Link VCP → USART3 — LattePanda USB kablo ile doğrudan erişim]
 *   PC8   → GPIO OUT (IN_A Bobin 1)   PD12  → GPIO OUT (IN_B Bobin 1)
 *   PC9   → GPIO OUT (IN_A Bobin 2)   PE10  → GPIO OUT (IN_B Bobin 2)
 *   PD10  → GPIO OUT (IN_A Bobin 3)   PD11  → GPIO OUT (IN_B Bobin 3)
 *   PC6   → GPIO OUT (IN_A Bobin 4)   PC7   → GPIO OUT (IN_B Bobin 4)
 *   PA8   → GPIO OUT (IN_A Bobin 5)   PA9   → GPIO OUT (IN_B Bobin 5)
 *   PE13  → GPIO OUT (IN_A Bobin 6)   PE12  → GPIO OUT (IN_B Bobin 6, sürücü tek yönlü)
 *   PE15  → GPIO OUT (IN_A Bobin 7)   PD13  → GPIO OUT (IN_B Bobin 7, sürücü tek yönlü)
 *   LED   → PB0
 *
 *   ⚠️ "kablo YOK" İDDİASI DÜZELTİLDİ (sahip, 2026-09-11): bobin 1-5'te İKİ PWM DE
 *   BAĞLIDIR (tam köprü). Yalnız bobin 6-7'nin sürücüsünde ikinci yarım köprü yoktur.
 *
 *   SÜRÜŞ KİPİ — bobin başına, ÇALIŞMA ZAMANINDA (Core/Inc/pemf_surus.h + paket baytı):
 *     etkin[i] = g_yalniz_unipolar[i] || istenen[i]
 *       · g_yalniz_unipolar ← PEMF_BOBIN_UNIPOLAR_MASKESI (0x60) = donanım TABANI
 *       · istenen           ← BinaryCmdPacket_t.unipolar_maskesi = arayüz düğmesi
 *     BİPOLAR  sürülen bobinde IN_A + IN_B darbelenir (A=[0,duty), B=[½,½+duty)).
 *     UNİPOLAR sürülen bobinde yalnız IN_A darbelenir, IN_B kalıcı LOW.
 *     A↔B rolleri PEMF_BOBIN_TERS_MASKESI ile ters çevrilebilirdi ama o maske
 *     0x00'dır ve ÖYLE KALIR → hiçbir bobinde ters YOK.
 *     Sürülmeyen pinler çıkış olarak kurulu + kalıcı LOW (yarım-köprü için güvenli).
 *     ⚠️ Ayna proje (`stm32_pemf_unipolar`) 2026-09-11'de KALDIRILDI — TEK kaynak burası.
 *
 ******************************************************************************
 */

#include "main.h"
#include "pemf_surus.h" /* PEMF_BOBIN_UNIPOLAR_MASKESI: bobin basina kip (bit set = tek-bacak) */
#include "pemf_sensor.h" /* Bobin 6-7 I2C sensorleri (MLX90614 + MLX90393) — BLOKLAMAYAN */
#include "pemf_akim.h"   /* Bobin 1-5 ACS712-30A akim olcumu (ADC1) — BLOKLAMAYAN */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* ============================================================================
 * ⚠️⚠️ printf FLOAT DESTEĞİNİ ZORLA — TÜM SENSÖR TELEMETRİSİ BUNA BAĞLI
 * ============================================================================
 * SAHA ARIZASI 2026-09-11 (kök neden): seans CSV'si bomboş çıkıyordu
 * (`# olcum_satiri,0`), arayüzde sıcaklık/alan/akım hep "—" gösteriyordu, seans
 * kartındaki yoğunluk reçete değerinde kalıyordu. Bobinler ise sorunsuz sürülüyordu.
 *
 * SEBEP: proje `-specs=nano.specs` (newlib-nano) ile bağlanıyor ve newlib-nano'da
 * `printf` ailesinin FLOAT dönüşümü VARSAYILAN OLARAK BAĞLANMAZ. `-u _printf_float`
 * bayrağı ne `.cproject`te ne de `tools/build/firmware_derle.py`de vardı. Sonuç:
 * `snprintf(..., "%.3f", x)` o dönüşüm için HİÇBİR ŞEY basmaz — hata da vermez.
 *
 * Yani hatta giden satır şuydu:
 *     -> STM_TELE: C=6,T=,A=,B=,N=412,XN=,XP=,YN=,YP=,ZN=,ZP=
 * Backend ayrıştırıcısı (headless_core._parse_stm_tele) hiçbir sayısal alan
 * eşleştiremeyip `None` döndü → olay HİÇ yayınlanmadı → CSV satırı yok, sıcaklık yok,
 * alan yok, akım yok. ACK (`STM_OK`) tamsayı biçimleyicilerle (`Coil_AckSayi`)
 * kurulduğu için ETKİLENMEDİ — arıza bu yüzden "bobinler çalışıyor ama sensör yok"
 * diye göründü ve sensör/kablo arızası sanıldı.
 *
 * ⚠️ NEDEN LINKER BAYRAĞI DEĞİL DE BURASI: bayrak CubeIDE proje ayarında yaşar ve
 * yeniden import / ayar sıfırlama / başka bir makinede derleme ile SESSİZCE kaybolur —
 * kaybolduğunda da hiçbir hata vermez, yalnız tüm ölçümler bir daha gelmez. Bu satır
 * KAYNAĞIN İÇİNDE: hangi IDE, hangi makine, hangi ayar olursa olsun taşınır.
 * Ölçülen maliyet: ~13,8 KB flash (2 MB'ın %0,7'si).
 *
 * Kapılar: `firmware/tests/test_stm_printf_float_kapisi.py` (kaynak) +
 * `tools/build/firmware_derle.py` (bağlanan ELF'te sembolü ARAR, yoksa derleme DÜŞER).
 * ⚠️ Bu yüzden derleme betiğine `-u _printf_float` EKLENMEZ: eklenirse betik kendi
 * sağladığı bayrağı doğrulamış olur ve CubeIDE'nin ürettiği ikiliyi ölçmez.
 */
/* ⚠️ DÜZ C ile yazıldı, `asm(".global _printf_float")` ile DEĞİL: ikisi de aynı işi görür
 * (ölçüldü: `--gc-sections` altında da sembol bağlanır, aynı boyut, uyarı yok) ama asm
 * yazımı bazı IDE ayrıştırıcılarında "expected a type specifier" diye KIRMIZI görünür ve
 * kalıcı sahte hata bırakır. Gerçek bir başvuru ise her ayrıştırıcı için geçerli C'dir.
 *
 * Gerçek imza farklıdır (newlib içi, `struct _reent*` alır) — ÇAĞIRMIYORUZ, yalnız ADRESİNİ
 * alıyoruz: bağlayıcı çözümlemede sembolü kütüphaneden çeker, nano'nun `vfprintf`indeki
 * zayıf başvuru da böylece çözülür ve `%f` gerçekten basılır. */
extern int _printf_float(void);
void *const g_printf_float_zorla = (void *)&_printf_float;

/* ============================================================================
 * SABİTLER
 * ============================================================================
 */

/**
 * @defgroup DDSConfig Yazılımsal DDS Konfigürasyonu
 * @{
 */

/**
 * TIM1 Kesme Kaynağı (APB2 timer saati: 168 MHz)
 *   PSC=167  → Timer tick = 168MHz / 168 = 1 MHz
 *   ARR=19   → Kesme = 1MHz / 20 = 50 kHz (20 µs periyot)
 */
#define DDS_TIMER_PSC 167U
#define DDS_TIMER_ARR 19U

/** DDS Yazılımsal PWM Parametreleri */
#define DDS_ISR_HZ 50000.0f  /**< TIM1 update interrupt frekansi (Hz) */
#define DDS_PWM_FREQ_HZ 100U /**< Hedef PWM frekansı (Hz) */
#define DDS_TICKS_PER_PERIOD                                                   \
  (50000U / DDS_PWM_FREQ_HZ) /**< = 500 tick/periyot */
#define DDS_MIN_TICKS_PER_PERIOD                                               \
  2.0f /**< Nyquist/teknik alt sinir: periyot basina en az 2 tick */
#define DDS_DEAD_TIME_TICKS                                                    \
  0U /**< KULLANIM DISI (HG-2, 2026-08-19): duty klempi artik DDS_BIPOLAR_GAP_TICKS
      *   ile yarim-periyot tabanli. NOP dead-time (DDS_DEADTIME_NOP_ITERS) suruyor.
      *   Tanim tarihsel referans icin birakildi. */
/**
 * A/B tam-kopru gecisinde uygulanan dead-time NOP dongusu iterasyon sayisi.
 *
 * ⚠️ DENETIM 2026-08-04: bu deger koda gomulu SIHIRLI bir sayiydi (21) ve BELGELER UC FARKLI
 * DEGER soyluyordu: dosya basligi "2 tick x 20us = 40us", satir-ici yorum ve README ise
 * "~500 ns". Ucu de kodla uyusmuyordu.
 *
 * GERCEK SURE OLCULMEMISTIR ve bu koddan HESAPLANAMAZ: dongu sayaci `volatile` oldugu icin her
 * iterasyon bellek load/store yapar; sure -O seviyesine, FLASH_LATENCY_5 bekleme durumlarina ve
 * ART hizlandirici isabet/kacirmasina baglidir. Kaba tahmin ~6-10 cevrim/iterasyon → 168 MHz'de
 * 21 iterasyon ≈ 0.75-1.25 us. Yani gercek deger belgelenen 500 ns'den BUYUK (guvenli yon: daha
 * fazla dead-time = shoot-through riski daha dusuk) ama 40 us'ten cok KUCUK.
 *
 * ⚠️ Bu, tam-kopruye karsi TEK yazilim korumasidir (MCU'da donanimsal dead-time ureteci YOK).
 * Degistirmeden once OSILOSKOPLA olcun: IN_A dusen kenari ile IN_B yukselen kenari arasindaki
 * sure, kullanilan MOSFET/surucunun veri sayfasindaki turn-off gecikmesinden BUYUK olmalidir.
 */
#define DDS_DEADTIME_NOP_ITERS 21U
/**
 * HG-2 (2026-08-19): Simetrik bipolar dalgada A darbesi ile B darbesi arasında GARANTİLİ
 * her-iki-bacak-LOW boşluğu (tick). ESP S3'ün DEAD_TIME_TICKS=2 değeriyle birebir (aynı 50 kHz
 * tick tabanı → 2 tick = 40 µs). duty klempi = (tpp/2 − bu değer); böylece A=[0,duty) ve
 * B=[yarım, yarım+duty) pencereleri YAPISAL olarak çakışamaz. Uç frekansta (tpp<6) klemp tabanı
 * 1 tick'e düşer ve boşluk kaybolabilir — o rejimde koruma NOP tabanlı break-before-make'tir
 * (DDS_DEADTIME_NOP_ITERS, her geçişte zaten uygulanır). Tipik PEMF (≤100 Hz, tpp≥500) bol boşluklu.
 */
#define DDS_BIPOLAR_GAP_TICKS 2
#define DDS_MAX_DUTY_SLEW                                                      \
  25 /**< Periyot başı max duty değişimi (tick) — 100 Hz referans değeri */
#define DDS_SLEW_FULLSCALE_S                                                   \
  0.2f /**< Tam-ölçek (0↔%100) duty rampasının hedef SÜRESİ, saniye.           \
        *   slew = tpp / (freq * bu) → ramp süresi frekanstan BAĞIMSIZ.        \
        *   100 Hz'de 500/(100*0.2) = 25 tick = eski sabitin AYNISI.           \
        *   (DENETİM P0: sabit 25, 1 Hz'de STOP'u ~16.7 dk geciktiriyordu.) */

/** @} */

/** Bobin sayısı */
#define NUM_COILS 7U

/**
 * Y68 (sahip; Oturum 13 / TD1) — KOMUT PAKETİ PROTOKOL REVİZYONU. Banner ve kimlik yanıtı (STM_ID) basar.
 * ⚠️ NEDEN: 120 ve 121 baytlık firmware'ler AYNI banner'ı basıyordu (`DDS v2.3 (7-ch KARMA uni=0x60 + HW_SYNC@PB1)`, tezgâh
 * 2026-10-14 ÖLÇTÜ) → uygulama uyumsuz kartı "uyumlu" sanıyordu, yakma akışı yakmanın gerçekleştiğini banner'dan
 * ayıramıyordu. Revizyon = paket DÜZENİNİN sürümü (sürüm dizesinden AYRI): 1 = 5 kanal / 88 B · 2 = 7 kanal / 120 B (kip
 * baytı yok) · 3 = 7 kanal + `unipolar_maskesi` / 121 B + kimlik sorgusu. Düzen değişirse ARTIRILIR.
 * Backend karşılığı `utils/stm32_transport.STM_PROTOKOL_REV` (kapı: backend/server/tests/test_stm32_source_parity.py). Paket boyu banner'a
 * `BINARY_PKT_SIZE`'tan (sizeof) basılır — ELLE YAZILMAZ.
 */
#define PEMF_PROTOKOL_REV 3U

/**
 * Y68 — KİMLİK SORGUSU çerçevesi: 0xA5 0x5A 'I' 'D' (4 bayt). Kart `-> STM_ID: <banner gövdesi>` ile yanıtlar.
 * ⚠️ 0xAA İÇERMEZ: ESKİ firmware'in RX durum makinesi IDLE'da yalnız 0xAA'yı bekler → bu baytları SESSİZCE yok sayar
 * (NACK yok, PWM'e dokunulmaz). Yanıtın YOKLUĞU eski kartın işaretidir; backend o durumda paket kabul / red kanıtına düşer.
 * Backend karşılığı `utils/stm32_transport.STM_KIMLIK_SORGUSU` (kapı: backend/server/tests/test_stm32_source_parity.py).
 */
#define KIMLIK_SORGU_B0 0xA5U
#define KIMLIK_SORGU_B1 0x5AU
#define KIMLIK_SORGU_B2 0x49U /* 'I' */
#define KIMLIK_SORGU_B3 0x44U /* 'D' */

/** UART RX tampon boyutu (bayt) */
#define UART_RX_BUF_SZ 128U

/**
 * @defgroup SafetyLimits Güvenlik Sınırları
 * @{
 */
#define DUTY_MIN 0.0f        /**< Minimum duty cycle (Kapalı durum) */
#define DUTY_MAX_BIPOLAR 0.5f  /**< D1.101 · Y20: bipolar duty tavanı (A ve B periyodu paylaşır) — üstü NACK */
#define DUTY_MAX_UNIPOLAR 1.0f /**< D1.101: tek-bacak duty tavanı (tam periyot) — üstü NACK */
#define PHASE_DEG_MIN 0.0f   /**< Minimum faz açısı */
#define PHASE_DEG_MAX 360.0f /**< Maksimum faz açısı */
#define FREQ_MIN 1.0f        /**< Minimum frekans (Hz) */
#define FREQ_MAX                                                               \
  (DDS_ISR_HZ / DDS_MIN_TICKS_PER_PERIOD) /**< Teknik DDS maksimumu: 50kHz ISR \
                                             / 2 = 25kHz */
#define DURATION_MAX_MINUTES                                                   \
  9999U                 /**< GUI manuel/otomatik sure ust siniriyle uyumlu */
_Static_assert((unsigned long long)DURATION_MAX_MINUTES * 60000ULL < 0x80000000ULL,
               "sure denetimi isaretli ms farki kullanir: hedef 2^31 ms'nin altinda kalmali");
#define REF_MS_MAX 999U /**< GUI time.monotonic() % 1000 gonderir */
/** @} */

/* ============================================================================
 * TİP TANIMLAMALARI
 * ============================================================================
 */

/** Tek bir bobinin çalışma parametresi */
typedef struct {
  float duty;       /**< Duty cycle: >= 0.00 ratio; üst limit yok */
  float phase;      /**< Faz açısı : 0.0  – 360.0 derece */
  float freq;       /**< Frekans (Hz): FREQ_MIN - FREQ_MAX */
  uint32_t dur_min; /**< Süre (dakika): 0 = süresiz */
} CoilParam_t;

/**
 * NUM_COILS bobinin parametre seti.
 * volatile: ISR ve main arasında paylaşıldığı için zorunlu.
 */
typedef struct {
  CoilParam_t coil[NUM_COILS];
  volatile uint8_t pending; /**< 1 = ISR'da uygulanmayı bekliyor */
  uint8_t ref_ms_valid;     /**< [FIX-1b] 1 = ref_ms bloğu parse edildi */
  uint16_t ref_ms;          /**< [FIX-1b] 0 .. 999, g_dds_tick hizalama için */
} CoilParamSet_t;

/** Bir bobinin A/B GPIO çıkış tanımı
 *  NOT: Ana projenin main.h'i ile çakışmayı önlemek için PEMF_ önekli
 *  kendi typedef'imizi kullanıyoruz. */
typedef struct PEMF_CoilGPIO_Tag {
  GPIO_TypeDef *const portA; /**< IN_A (pozitif faz) portu — pointer */
  uint16_t const pinA;       /**< IN_A pin maskesi */
  GPIO_TypeDef *const portB; /**< IN_B (negatif faz) portu — pointer */
  uint16_t const pinB;       /**< IN_B pin maskesi */
} PEMF_CoilGPIO_t;

/** UART alım durum makinesi durumları (RX_KIMLIK_*: Y68 kimlik sorgusu çerçevesinin 2., 3., 4. baytı beklenir) */
typedef enum { RX_IDLE = 0, RX_WAIT_HEADER2, RX_DATA, RX_KIMLIK_1, RX_KIMLIK_2, RX_KIMLIK_3 } UartRxState_t;

#pragma pack(push, 1)
typedef struct {
  uint8_t header[2]; // 0xAA, 0x55
  float duty[NUM_COILS];
  float phase[NUM_COILS];
  float freq[NUM_COILS];
  uint32_t duration[NUM_COILS];
  uint16_t ref_ms;
  /**
   * İSTENEN sürüş kipi — bit i SET → bobin i+1 UNIPOLAR sürülsün (arayüz düğmesi).
   * ⚠️ Bu bir İSTEKTİR, emir değil: `PEMF_BOBIN_UNIPOLAR_MASKESI` (donanım yeteneği)
   * ile OR'lanır → yalnız-unipolar bir bobin bu alanla bipolara ÇEVRİLEMEZ.
   * ⚠️ Paket 120 → 121 bayt. ATOMİK SEVK: eski firmware yeni paketi NACK'ler.
   */
  uint8_t unipolar_maskesi;
  uint32_t crc32;
} BinaryCmdPacket_t;
#pragma pack(pop)

/* ⚠️ SAYIYI ELLE YAZMA: boyut NUM_COILS'ten TUREUR (7 bobin + kip alani → 121 bayt).
 * Python tarafi (hardware_controller / stm32_transport / stm32_simulator) ve
 * backend/server/tests/test_stm32_source_parity.py bu boyutu ayni kaynaktan cozer. */
#define BINARY_PKT_SIZE sizeof(BinaryCmdPacket_t)

/* ⚠️ DOLGU (padding) KAPISI. `unipolar_maskesi` eklendiginde alan dizilimi
 * [uint16 ref_ms][uint8 kip][uint32 crc32] oldu. `#pragma pack(1)` DUSERSE ya da bir
 * derleyici onu yok sayarsa crc32 4 bayta hizalanir, araya 1 bayt dolgu girer ve paket
 * 122 bayt olur. Sonuc SESSIZ degil ama TESHISI ZOR: her paket CRC'den duser, kart
 * hicbir komutu almaz (2026-09-11'de bayat ELF ile yasanan `STM_NACK: CRC` seli ile
 * AYNI belirti, bambaska sebep). Derleme zamaninda yakala. */
_Static_assert(BINARY_PKT_SIZE == (2U + NUM_COILS * 16U + 2U + 1U + 4U),
               "BinaryCmdPacket_t DOLGU aldi -> #pragma pack(1) kaybolmus (paket 121 olmali)");
/* D1.21 (B-8.19, 2026-10-01): alim tamponu TAM paketi tasimali. Pakete alan eklenip (ornegin bir
 * protokol isareti) tampon buyutulmezse UART durum makinesi paketi keser ve HER paket NACK'lenir —
 * kart hicbir komutu almaz. Yalniz ana makine testine degil DERLEYICIYE bagli (CubeIDE de durur). */
_Static_assert(UART_RX_BUF_SZ >= BINARY_PKT_SIZE,
               "UART_RX_BUF_SZ paketten kucuk -> paket tampona sigmaz (her paket NACK)");

uint32_t calculate_crc32(const uint8_t *data, size_t length) {
  uint32_t crc = 0xFFFFFFFF;
  for (size_t i = 0; i < length; i++) {
    crc ^= data[i];
    for (int j = 0; j < 8; j++) {
      if (crc & 1) {
        crc = (crc >> 1) ^ 0xEDB88320;
      } else {
        crc >>= 1;
      }
    }
  }
  return crc ^ 0xFFFFFFFF;
}

/* ============================================================================
 * PERİFERİ HANDLELERİ
 * ============================================================================
 */
TIM_HandleTypeDef
    htim1; /**< 50 kHz DDS kesme kaynağı (TIM8 artık kullanılmıyor) */
UART_HandleTypeDef
    huart3; /**< PC bağlantısı @ 115200 baud — ST-Link VCP (PD8/PD9 USART3) */

/* ============================================================================
 * BOBİN GPIO HARİTASI
 * ============================================================================
 *
 * Her bobinin iki yarı-köprü çıkışı (IN_A / IN_B) doğrudan GPIO olarak sürülür.
 * Timer OC kanalları KULLANILMAZ — tüm dalga formu yazılımsal DDS ile üretilir.
 */
static const PEMF_CoilGPIO_t coil_gpio[NUM_COILS] = {
    [0] = {.portA = GPIOC,
           .pinA = GPIO_PIN_8,
           .portB = GPIOD,
           .pinB = GPIO_PIN_12}, /* Bobin 1: PC8  (A), PD12 (B) */
    [1] = {.portA = GPIOC,
           .pinA = GPIO_PIN_9,
           .portB = GPIOE,
           .pinB = GPIO_PIN_10}, /* Bobin 2: PC9  (A), PE10 (B) */
    [2] = {.portA = GPIOD,
           .pinA = GPIO_PIN_10,
           .portB = GPIOD,
           .pinB = GPIO_PIN_11}, /* Bobin 3: PD10 (A), PD11 (B) */
    [3] = {.portA = GPIOC,
           .pinA = GPIO_PIN_6,
           .portB = GPIOC,
           .pinB = GPIO_PIN_7}, /* Bobin 4: PC6  (A), PC7  (B) */
    [4] = {.portA = GPIOA,
           .pinA = GPIO_PIN_8,
           .portB = GPIOA,
           .pinB = GPIO_PIN_9}, /* Bobin 5: PA8  (A), PA9  (B) */
          {.portA = GPIOE,
           .pinA = GPIO_PIN_13,
           .portB = GPIOE,
           .pinB = GPIO_PIN_12}, /* Bobin 6: PE13 (IN_A). PE12 (IN_B) surucude KARSILIGI YOK -> daima LOW */
          {.portA = GPIOE,
           .pinA = GPIO_PIN_15,
           .portB = GPIOD,
           .pinB = GPIO_PIN_13}, /* Bobin 7: PE15 (IN_A). PD13 (IN_B) surucude KARSILIGI YOK -> daima LOW */
};

/* ============================================================================
 * SHADOW (GÖLGE) DEĞİŞKENLER
 * ----------------------------------------------------------------------------
 * g_shadow  : main() veya UART ISR tarafından yazılır
 *             TIM1 Update ISR tarafından okunur
 * g_active  : YALNIZCA TIM1 Update ISR içinde YAZILIR (donanıma son uygulanan değerler),
 *             ama main() döngüsünde OKUNUR (süre auto-stop + ölü-adam watchdog kapısı)
 *             → volatile ZORUNLU (bkz. tanımındaki DENETİM notu)
 * ============================================================================
 */
/* ⚠️ SIFIRLA baslatilir; SIFIR-OLMAYAN varsayilan (freq) Coil_StateInit() icinde DONGUYLE atanir.
 * NEDEN: eskiden burada bobin basina bir satirlik ELLE yazilmis initializer listesi vardi (5 satir).
 * NUM_COILS artarsa C eksik elemanlari SESSIZCE sifirlar ve DERLEYICI UYARMAZ → yeni bobinler
 * freq=0 ile acilir. Tek kaynak NUM_COILS olsun diye elle liste birakilmadi. */
static volatile CoilParamSet_t g_shadow = {0};

/** ISR'ın doğrudan eriştiği aktif parametre seti.
 *
 * DENETİM 2026-08-04: `volatile` EKSİKTİ ve bu bir stil sorunu DEĞİLDİ. g_active TIM1 Update
 * ISR'ında YAZILIR (memcpy, aşağıda) ama main() `while(1)` döngüsünde OKUNUR:
 *   - süre auto-stop kontrolü : `g_active.coil[i].dur_min` / `.duty`
 *   - ÖLÜ-ADAM WATCHDOG KAPISI: `if (g_active.coil[i].duty > 0.0f) any_coil_active = 1;`
 * Derleyici, main döngüsü içinde bu değişkeni değiştiren bir şey GÖREMEZ (ISR'ı bilmez), bu yüzden
 * okumaları döngü dışına taşıyıp registera önbellekleyebilir. O anda `any_coil_active` sonsuza dek
 * 0 (başlangıç değeri) sabitlenir ve 1500 ms'lik ölü-adam kontrolü BİR DAHA ATEŞLEMEZ — sessizce,
 * hiçbir uyarı vermeden. Bugün çalışmasının tek sebebi HAL_GetTick()'in ayrı bir çeviri biriminde
 * olması (derleyici çağrı sonrası globalleri yeniden yüklemek zorunda); LTO açıldığı ya da HAL
 * inline edildiği gün bu tesadüfi koruma kaybolur. Diğer TÜM paylaşılan değişkenler (g_shadow,
 * g_dds_tick, g_tpp, g_start_ms, g_pktReady, g_rxState) zaten volatile — g_active tek istisnaydı.
 */
static volatile CoilParamSet_t g_active;

/** PWM çıkışlarının başlatılıp başlatılmadığını takip eden bayrak */
static uint8_t g_pwm_started = 0;

/* ============================================================================
 * DDS DURUM DEĞİŞKENLERİ
 * ============================================================================
 */

/** Her bobin için ayrı DDS tick sayacı (0 … tpp-1, 50kHz'de artırılır) */
static volatile uint32_t g_dds_tick[NUM_COILS] = {0};

/** Her bobinin Ticks Per Period değeri (50000 / freq) */
static volatile uint32_t g_tpp[NUM_COILS] = {0}; /* varsayilan Coil_StateInit'te */

/** Süre kontrolü için başlangıç zamanı (systick tabanlı milisaniye) */
static volatile uint32_t g_start_ms[NUM_COILS] = {0};

/** Anlık duty tick değerleri (slew rate limiter çıkışı) */
static int32_t g_duty_ticks[NUM_COILS] = {0};

/** Hedef duty tick değerleri (slew rate limiter girişi) */
static int32_t g_target_duty_ticks[NUM_COILS] = {0};

/**
 * Periyot başına izin verilen duty değişimi (tick) — FREKANSA GÖRE ölçeklenir.
 *
 * DENETİM P0: eskiden sabit DDS_MAX_DUTY_SLEW (=25 tick/periyot) kullanılıyordu. Periyot süresi
 * 1/f olduğundan ramp SÜRESİ 1/f² ile büyüyordu: 100 Hz'de 0.1 s, 10 Hz'de 10 s, 1 Hz'de
 * ~16.7 DAKİKA. AI Pro tam da 1 Hz'de sürüyor (_AI_PRO_FREQ_HZ). Acil durdurma / süre-bitişi /
 * ölü-adam watchdog'unun hepsi yalnızca HEDEFİ sıfırlıyor, çıkış ise slew'lenmiş değere göre
 * sürüldüğü için bobin dakikalarca enerjili kalabiliyordu.
 * Yeni ölçek: slew = tpp / (f * DDS_SLEW_FULLSCALE_S) → tam-ölçek ramp süresi frekanstan
 * BAĞIMSIZ ~0.1 s. 100 Hz'de sonuç tam olarak 25'tir; nominal davranış birebir korunur.
 */
static int32_t g_slew_ticks[NUM_COILS] = {0}; /* varsayilan Coil_StateInit'te */

/** Faz offset tick değerleri */
static int32_t g_phase_ticks[NUM_COILS] = {0};

/** Önceki çıkış durumları (1: A darbesi, 0: B darbesi, 2: IDLE/kapalı,
 *  3: GAP her-iki-LOW [HG-2 simetrik bipolar], 255: init/bilinmiyor) */
static uint8_t g_prev_state[NUM_COILS] = {0}; /* 255 (init) Coil_StateInit'te */

/**
 * İG-8.28 (1-G) — KÖPRÜ BOŞLUĞU SÜREKSİZLİKTE DE: son AÇIK bacak (0 = hiç açılmadı · 1 = IN_A · 2 = IN_B; polarite
 * terslemesinden SONRA fiziksel bacak) ve o bacak kapandıktan beri geçen ISR tick'i (255'te doyar). Bir bacak, KARŞI
 * bacak en az DDS_BIPOLAR_GAP_TICKS tick (tpp < 6'da kararlı dalganın boşluğu: yarım − 1 — 1G-YB2) kapalı kalmadan
 * AÇILMAZ (bkz. çıkış döngüsü). Sıfır başlangıç = "hiçbir bacak
 * açılmadı" → elle başlatıcı listesi YOK (NUM_COILS'e bağlı liste eksik elemanı SESSİZCE sıfırlar).
 */
static uint8_t g_son_acik_bacak[NUM_COILS] = {0};
static uint8_t g_kapali_tick[NUM_COILS] = {0};
_Static_assert(DDS_BIPOLAR_GAP_TICKS < 255, "g_kapali_tick 8 bit: DDS_BIPOLAR_GAP_TICKS 255'in altinda olmali");

/**
 * Bobin başına sürüş kipi — `PEMF_BOBIN_UNIPOLAR_MASKESI`ten ÖNCEDEN ÇÖZÜLÜR.
 * 1 = tek-bacak (unipolar, yalnız IN_A) · 0 = simetrik bipolar (IN_A + IN_B aynalı)
 *
 * ⚠️ NEDEN DİZİ, NEDEN ISR'DA MASKE KAYDIRMA DEĞİL: çıkış aşaması 50 kHz × 7 bobin =
 * saniyede 350 bin kez koşar. Maskeyi her tick'te kaydırıp maskelemek yerine bir kez
 * çözülür; sıcak yolda tek bir dizi okuması kalır. ISR bütçesi 7 bobinde ~%28 (TAHMİN,
 * ölçülmemiş) — bu yola eklenen her komut ölçülmeden büyütülmemeli.
 *
 * ⚠️ DUTY KLEMPİ İLE ÇIKIŞ AŞAMASI AYNI DİZİYİ OKUMAK ZORUNDA: ayrışırlarsa bipolar bir
 * bobin yarım-periyottan uzun duty alır, A ve B pencereleri ÇAKIŞIR ve iki bacak aynı anda
 * HIGH olur → SHOOT-THROUGH (sürücü yanar). Kapı: firmware/tests/test_stm_bobin_basina_kip.py
 */
static uint8_t g_unipolar[NUM_COILS];

/** DONANIM YETENEĞİ — `PEMF_BOBIN_UNIPOLAR_MASKESI`ten bir kez çözülür. 1 = bu bobin
 *  YALNIZ unipolar sürülebilir; arayüz isteği bunu KALDIRAMAZ (taban). */
static uint8_t g_yalniz_unipolar[NUM_COILS];

/** Arayüzden gelen İSTEK (son geçerli paket). Etkin kip = yetenek || istek. */
static volatile uint8_t g_istenen_unipolar_maskesi = 0U;

/* ============================================================================
 * BOŞTA MANYETİK REFERANS ÖLÇÜMÜ (STM_MAGCHK) — bir kez, hat başına
 * ============================================================================
 * "Sensör doğru okuyor mu?" sorusunun sahada okunabilir cevabı. Kart açılışta,
 * daha hiç bobin sürülmemişken gördüğü alanı BİR KEZ bildirir.
 *
 * ⚠️ EŞİKLER ÖLÇÜLMÜŞ FİZİKTEN GELİR, KEYFİ DEĞİL:
 *  · Dünyanın toplam manyetik alan şiddeti Türkiye'de ~47 µT (yatay ~27, düşey ~38).
 *    Dünya genelinde 25-65 µT. Sensör boştayken BUNU görmelidir.
 *  · Alt eşik 5 µT: dünya alanının en zayıf bölgesinin (~25 µT) beşte biri. Bunun
 *    altı "ekvatorda bile olamaz" demektir → eksenler okunmuyor/sıfır dönüyor.
 *    ⚠️ Sensörün kendi gürültüsü (~0,75 µT/LSB, birkaç LSB) bu eşiğin ALTINDA kalır,
 *    yani gürültü tek başına "NORMAL" verdirmez.
 *  · Üst eşik 150 µT: dünya alanının en güçlü bölgesinin (~65 µT) iki katının üstü.
 *    Aşılıyorsa yakında demir/mıknatıs var; bu bir DC ofsettir.
 */
#define MAGCHK_SUPHELI_DUSUK_UT 5.0f
#define MAGCHK_DUNYA_UST_UT 150.0f

/** Hat başına "STM_MAGCHK basıldı" biti (bit i = `g_hat[i]`). */
static uint8_t g_magchk_basildi = 0U;
_Static_assert(PEMF_SENSOR_BOBIN_SAYISI <= 8U,
               "g_magchk_basildi 8 bit -> sensor hatti sayisi artarsa TIP BUYUTULMELI");

/* ============================================================================
 * DONANIM SYNC — Master Sync Pulse (PB1)
 * ============================================================================
 * Her PWM periyodunun başında (period_reset anında) PB1 HIGH yapılır.
 * DDS_SYNC_PULSE_TICKS tick sonra LOW'a çekilir.
 * ESP32/ESP8266 Slave cihazlar bu RISING kenarı EXTI kesmesiyle yakalar
 * ve kendi DDS sayaçlarını sıfırlar → mikrosaniye hassasiyetinde faz kilidi.
 * ============================================================================
 */
#define DDS_SYNC_PULSE_TICKS 5U /**< Sync pulse genişliği: 5×20µs = 100µs */
static volatile uint8_t g_sync_pulse_countdown =
    0U; /**< Kaç tick daha HIGH kalacak */

/* ============================================================================
 * UART ALIM STATE MACHINE DEĞİŞKENLERİ
 * ============================================================================
 */
static volatile uint8_t g_rxByte; /**< HAL IT hedef bayt    */
static volatile uint8_t g_rxBuf[UART_RX_BUF_SZ];
static volatile uint16_t g_rxLen = 0;
static volatile UartRxState_t g_rxState = RX_IDLE;
static volatile uint8_t g_pktBuf[BINARY_PKT_SIZE];
static volatile uint8_t g_pktReady = 0;
/** Y68: tam bir kimlik sorgusu çerçevesi alındı (ISR kurar, ana döngü STM_ID'yi yuvaya yazıp indirir). */
static volatile uint8_t g_kimlik_istendi = 0U;
/* DENETIM 2026-08-04: cerceve senkronizasyonunda BAYT-ARASI ZAMAN ASIMI yoktu. Durum makinesi
 * yalnizca 0xAA/0x55 desenine ve paket-boyu sayimina dayaniyordu; bir bayt DUSERSE RX_DATA hedefi
 * doldurmak icin BIR SONRAKI paketten bayt yiyor, boylece iki paket birden bozuluyordu.
 * 115200 8N1'de 121 bayt = 10.5 ms → aralarinda 50 ms'lik bir sessizlik KESINLIKLE cerceve
 * sinirdir. Sessizlik gorulurse yarim cerceve ATILIR ve taze senkronizasyona gecilir. */
#define RX_FRAME_GAP_MS 50U
static volatile uint32_t g_rxLastByteMs = 0;

/* ============================================================================
 * UART TX ZAMANLAYICISI (D1.106 · B-8.2 · B-8.3 · B-8.4, 1-G)
 * ----------------------------------------------------------------------------
 * ⚠️ ÖLÇÜLDÜ (ana makine döngü takımı: gerçek main.c + HAL 1.8.5, USART bayt süresi BRR'den): tek TX'i
 * paylaşan satırlar "TX boşsa bas, değilse ATLA" deseniyle yazılıyordu. Akım turu (~1,2 ms) her turda TX
 * boşsa YALNIZ bobin 1'i basıyor (`gState != READY → break`), C2..C5 HİÇ gitmiyordu ve TX neredeyse hep
 * meşguldü → 40 paketin yalnız 14-17'sine STM_OK; READY ping'i, Watchdog Timeout satırı, STM_STOPPED
 * `HAL_UART_Transmit_IT`'in HAL_BUSY'sinde, NACK bloklayan Transmit'in HAL_BUSY'sinde SESSİZCE düşüyordu;
 * I2C1'in T= satırı TX'i meşgul edince I2C2'nin B= satırı ve MAGCHK HİÇ basılamıyordu.
 *
 * YENİ KURAL: her satır türünün KENDİ yuvası (tamponu) vardır; üretici yuvaya yazar ("bekliyor"),
 * `Tx_Pompala` TX boşaldıkça yuvayı TEK uçuş tamponuna KOPYALAYIP gönderir → uçuştaki bayt asla ezilmez,
 * hiçbir satır "TX meşgul" diye atılmaz. Bekleyen yuva yeniden yazılırsa EN YENİSİ kazanır (eski ACK/
 * telemetri değeri değil son durum gider). ÖNCELİK: Watchdog > STOPPED > NACK > ACK > KİMLİK (Y68) > READY > MAGCHK;
 * sonra telemetri (sensör + akım) DÖNÜŞÜMLÜ (hiçbiri aç kalmaz). Akım telemetrisine hız sınırı
 * (AKIM_TELE_PERIYOT_MS). Bobin kesme yolları (ölü adam, süre, ACİL) bu sıraya BAĞLI DEĞİL — satır
 * yalnız bildirimdir; termal kesme EKLENMEZ (sahip kararı).
 * Kapı: firmware/tests/test_firmware_ANA_DONGU_UART_teslimi_D1106.py. ⚠️ TEZGÂH (Oturum 13): gerçek UART.
 */
#define AKIM_TELE_PERIYOT_MS 500U /**< bobin başına akım satırı en çok 2 Hz (backend tazelik penceresi 5 sn) */
typedef enum {
  TX_WDT = 0, /* STM_ERR Watchdog Timeout — ölü adam bobinleri 0'ladı */
  TX_DURDU,   /* STM_STOPPED — süre doldu */
  TX_NACK,
  TX_ACK,
  TX_KIMLIK, /* Y68: STM_ID — kimlik sorgusunun yanıtı */
  TX_READY,
  TX_MAGCHK,
  TX_TELE_0, /* sensör hattı başına (I2C1, I2C2) */
  TX_AKIM_0 = TX_TELE_0 + PEMF_SENSOR_BOBIN_SAYISI, /* bobin 1..5 akım */
  TX_YUVA_SAYISI = TX_AKIM_0 + PEMF_AKIM_BOBIN_SAYISI
} TxYuva_e;
typedef struct {
  char *metin;
  uint16_t kapasite;
  uint16_t uzunluk; /* 0 = boş; > 0 = gönderilmeyi bekliyor */
} TxYuva_t;
static char g_tx_wdt[80], g_tx_durdu[64], g_tx_nack[160], g_tx_ready[160], g_tx_magchk[176];
static char g_tx_kimlik[160]; /* Y68: "-> STM_ID: <banner gövdesi>" (banner gövdesi init_msg'den TÜRER) */
/* ACK yuvası: adı `ack_msg` KALIR — ACK biçimi kapıları (test_stm_ack_firmwareden_TURETILIR) yorumsuz kaynaktan
 * `Coil_AckMetin(ack_msg, sizeof(ack_msg), …)` çağrılarını okur; dizi olduğu için sizeof doğru boyu verir. */
static char ack_msg[420];
static char g_tx_tele[PEMF_SENSOR_BOBIN_SAYISI][192];
static char g_tx_akim[PEMF_AKIM_BOBIN_SAYISI][80];
static char g_tx_ucan[420]; /* HAL_UART_Transmit_IT'in okuduğu TEK tampon */
static TxYuva_t g_tx[TX_YUVA_SAYISI];
static uint32_t g_tx_telem_sira = 0U;
_Static_assert(sizeof(g_tx_ucan) >= sizeof(ack_msg), "ucan tampon en buyuk yuvadan kucuk olamaz");

static void Tx_Kur(void) {
  g_tx[TX_WDT] = (TxYuva_t){g_tx_wdt, (uint16_t)sizeof(g_tx_wdt), 0U};
  g_tx[TX_DURDU] = (TxYuva_t){g_tx_durdu, (uint16_t)sizeof(g_tx_durdu), 0U};
  g_tx[TX_NACK] = (TxYuva_t){g_tx_nack, (uint16_t)sizeof(g_tx_nack), 0U};
  g_tx[TX_ACK] = (TxYuva_t){ack_msg, (uint16_t)sizeof(ack_msg), 0U};
  g_tx[TX_KIMLIK] = (TxYuva_t){g_tx_kimlik, (uint16_t)sizeof(g_tx_kimlik), 0U};
  g_tx[TX_READY] = (TxYuva_t){g_tx_ready, (uint16_t)sizeof(g_tx_ready), 0U};
  g_tx[TX_MAGCHK] = (TxYuva_t){g_tx_magchk, (uint16_t)sizeof(g_tx_magchk), 0U};
  for (uint32_t i = 0U; i < PEMF_SENSOR_BOBIN_SAYISI; i++) {
    g_tx[TX_TELE_0 + i] = (TxYuva_t){g_tx_tele[i], (uint16_t)sizeof(g_tx_tele[i]), 0U};
  }
  for (uint32_t i = 0U; i < PEMF_AKIM_BOBIN_SAYISI; i++) {
    g_tx[TX_AKIM_0 + i] = (TxYuva_t){g_tx_akim[i], (uint16_t)sizeof(g_tx_akim[i]), 0U};
  }
}

/** Yuvanın tamponuna YAZILMIŞ `uzunluk` baytı gönderime işaretle (kesik/negatif uzunluk gönderilmez). */
static void Tx_Kuyrukla(uint32_t yuva, int uzunluk) {
  if ((yuva < (uint32_t)TX_YUVA_SAYISI) && (uzunluk > 0) && (uzunluk < (int)g_tx[yuva].kapasite)) {
    g_tx[yuva].uzunluk = (uint16_t)uzunluk;
  }
}

static void Tx_Metin(uint32_t yuva, const char *metin) {
  const size_t n = strlen(metin);
  if ((yuva < (uint32_t)TX_YUVA_SAYISI) && (n > 0U) && (n < g_tx[yuva].kapasite)) {
    memcpy(g_tx[yuva].metin, metin, n);
    g_tx[yuva].uzunluk = (uint16_t)n;
  }
}

/** TX boşsa en öncelikli bekleyen yuvayı gönder (ana döngüden; ISR'dan ÇAĞRILMAZ). */
static void Tx_Pompala(void) {
  if (huart3.gState != HAL_UART_STATE_READY) {
    return;
  }
  uint32_t sec = (uint32_t)TX_YUVA_SAYISI;
  for (uint32_t y = 0U; y < (uint32_t)TX_TELE_0; y++) {
    if (g_tx[y].uzunluk != 0U) {
      sec = y;
      break;
    }
  }
  if (sec == (uint32_t)TX_YUVA_SAYISI) {
    const uint32_t n = (uint32_t)TX_YUVA_SAYISI - (uint32_t)TX_TELE_0;
    for (uint32_t k = 0U; k < n; k++) {
      const uint32_t y = (uint32_t)TX_TELE_0 + ((g_tx_telem_sira + k) % n);
      if (g_tx[y].uzunluk != 0U) {
        sec = y;
        g_tx_telem_sira = (y - (uint32_t)TX_TELE_0 + 1U) % n;
        break;
      }
    }
  }
  if (sec == (uint32_t)TX_YUVA_SAYISI) {
    return;
  }
  const uint16_t n = g_tx[sec].uzunluk;
  memcpy(g_tx_ucan, g_tx[sec].metin, n);
  if (HAL_UART_Transmit_IT(&huart3, (uint8_t *)g_tx_ucan, n) == HAL_OK) {
    g_tx[sec].uzunluk = 0U;
  }
}

/* ============================================================================
 * FONKSİYON PROTOTİPLERİ
 * ============================================================================
 */

/* Timer Kurulum */
static void Coil_TimInit(void);         /* TIM1 → 50kHz DDS kesme kaynağı */
static void Coil_StateInit(void);       /* NUM_COILS'e bagli SIFIR-OLMAYAN varsayilanlar */
static int Coil_AckMetin(char *buf, size_t cap, int pos, const char *metin);
static int Coil_AckSayi(char *buf, size_t cap, int pos, long deger);
static void Coil_StartPwmOutputs(void); /* GPIO'ları güvenli başlangıca al */

/* UART */
static void Coil_UartInit(void);
static void Coil_UartStartReceive(void);
static void Coil_SendNack(const char *reason);
static long Coil_FloatMilliForLog(float value);
static uint8_t Coil_DecodeAndValidatePacket(const BinaryCmdPacket_t *pkt,
                                            CoilParamSet_t *out,
                                            char *nack_reason,
                                            size_t nack_reason_sz);

/* GPIO */
static void Coil_GpioInit(void);

/* Core */
void SystemClock_Config(void);
void Error_Handler(void);

/**
 * @brief  TÜM bobin çıkışlarını doğrudan BSRR ile LOW'a çeker (ISR-güvenli, yeniden-girişli).
 * @note   DIŞA AÇIK (static DEĞİL): `Core/Src/stm32f4xx_it.c` içindeki fault işleyicileri
 *         buradan çağırır — bkz. firmware/README.md "Fault işleyici yaması". Yalnız BSRR
 *         yazar; kesme/HAL/kilit gerektirmez, bu yüzden fault bağlamında güvenlidir.
 */
void PEMF_ForceAllCoilOutputsLow(void);

/**
 * NUM_COILS'e bagli SIFIR-OLMAYAN baslangic degerleri — TEK KAYNAK KURALI.
 *
 * ⚠️ NEDEN FONKSIYON: bu degerler eskiden dosya kapsaminda ELLE yazilmis initializer
 * listeleriydi (`{500, 500, 500, 500, 500}` gibi, bobin basina bir eleman). NUM_COILS
 * artirildiginda C eksik elemanlari SESSIZCE sifirlar ve derleyici UYARMAZ → yeni bobinler
 * tpp=0 (50000/0), slew=0 (duty asla yukselmez) ve prev_state=0 ("B darbesi surüyor" yalani)
 * ile acilir. Dongu, sayiyi NUM_COILS'ten TUREUTIR; ayrisma imkansiz.
 *
 * ⚠️ CAGRI SIRASI: `Coil_TimInit()`ten (ISR'i baslatir) ve g_shadow→g_active memcpy'sinden
 * ONCE cagrilmalidir. Kapi: firmware/tests/test_stm_bobin_sayisi_tek_kaynak.py
 */
/** `PEMF_BOBIN_UNIPOLAR_MASKESI`i bobin başına diziye çözer (bir kez, açılışta). */
static void Coil_KipInit(void) {
  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    g_yalniz_unipolar[i] = (uint8_t)(((PEMF_BOBIN_UNIPOLAR_MASKESI >> i) & 1U) != 0U);
    /* Açılışta istek YOK → etkin kip = yetenek. Yetenekli bobinler BİPOLAR başlar. */
    g_unipolar[i] = g_yalniz_unipolar[i];
  }
}

/**
 * İstenen kipi uygula — YETENEK TABANIYLA.
 *
 * ⚠️ `etkin = yetenek || istek`: yalnız-unipolar bir bobin (6-7) hiçbir istekle bipolara
 * çevrilemez. Tersi serbest: bipolar yetenekli bir bobin istek üzerine unipolar sürülür
 * (sahip: "unipolarda B'leri kapatsın").
 *
 * ⚠️ ISR'DAN DEĞİL ANA DÖNGÜDEN çağrılır ve `g_unipolar` tek baytlık yazmadır → ISR
 * yarım güncellenmiş bir dizi görmez. Duty klempi de AYNI diziyi okuduğu için kip
 * değişince tavan bir sonraki periyot hesabında kendiliğinden düzelir.
 */
static void Coil_KipUygula(uint8_t istenen) {
  g_istenen_unipolar_maskesi = istenen;
  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    g_unipolar[i] = (uint8_t)(g_yalniz_unipolar[i] || (((istenen >> i) & 1U) != 0U));
  }
}

static void Coil_StateInit(void) {
  Coil_KipInit();
  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    g_shadow.coil[i].duty = 0.0f;
    g_shadow.coil[i].phase = 0.0f;
    g_shadow.coil[i].freq = 100.0f; /* acilis varsayilani; ilk pakete kadar duty=0 → surus YOK */
    g_shadow.coil[i].dur_min = 0U;
    g_tpp[i] = 500U;                       /* 50000/100Hz */
    g_slew_ticks[i] = DDS_MAX_DUTY_SLEW;
    g_prev_state[i] = 255U;                /* init/bilinmiyor */
  }
  g_shadow.pending = 0U;
  g_shadow.ref_ms_valid = 0U;
  g_shadow.ref_ms = 0U;
}

/** ACK tamponuna metin ekler; TASMA YAZMAZ, yeni uzunlugu doner. */
static int Coil_AckMetin(char *buf, size_t cap, int pos, const char *metin) {
  if ((pos < 0) || ((size_t)pos + 1U >= cap)) {
    return pos;
  }
  int n = snprintf(buf + pos, cap - (size_t)pos, "%s", metin);
  if ((n < 0) || ((size_t)n >= cap - (size_t)pos)) {
    return (int)cap - 1; /* kesildi → bir daha yazma */
  }
  return pos + n;
}

/** ACK tamponuna tam sayi ekler; TASMA YAZMAZ, yeni uzunlugu doner. */
static int Coil_AckSayi(char *buf, size_t cap, int pos, long deger) {
  if ((pos < 0) || ((size_t)pos + 1U >= cap)) {
    return pos;
  }
  int n = snprintf(buf + pos, cap - (size_t)pos, "%ld", deger);
  if ((n < 0) || ((size_t)n >= cap - (size_t)pos)) {
    return (int)cap - 1;
  }
  return pos + n;
}

/**
 * Y69 (sahip, S-G4) — ETKİN duty, BİNDE (‰; 496 = %49,6): ISR'ın bu parametre setiyle KARARLI durumda (slew rampası
 * bittikten sonra) bir bacağı süreceği oran. ACK'in `D=` alanı İSTENENİ yankılar (D1.101 sözleşmesi); yüksek frekansta
 * yapısal ölü-zaman (bipolar tavan = yarım − DDS_BIPOLAR_GAP_TICKS) ve tick nicelemesi uygulanan oranı düşürür — 1-G
 * ölçümü, bipolar %50: 1 kHz %46 · 5 kHz %30 · 10 kHz %20; 10 kHz %10 → 0 tick (bobin SÜRÜLMEZ ama `D=10`).
 *
 * ISR'ın KENDİ adımları (HAL_TIM_PeriodElapsedCallback): f FREQ_MIN..FREQ_MAX'a kıstırılır · tpp = (uint32)(50000/f) ·
 * hedef = (int32)(max(duty, DUTY_MIN)·tpp) · tavan = tek-bacak ? tpp−1 : tpp/2 − GAP (en az 1) · hedef ≤ 0 → çıkış
 * kapalı; kararlı durum = min(hedef, tavan). Binde = yuvarlanmış tavan-sonrası tick / tpp.
 * ⚠️ SÜRÜŞÜ DEĞİŞTİRMEZ — YALNIZ RAPOR eder; ISR bu işlevi ÇAĞIRMAZ. ISR'la eşitliği ÖLÇÜMLE kilitli (ISR takımının GPIO
 * kenarlarından ölçülen oran = bu işlev, bir ızgarada): firmware/tests/test_firmware_ETKIN_duty_ACK_Y69.py. ⚠️ TEZGÂH (Oturum 13).
 * hedef ≤ tpp ≤ 50000 (FREQ_MIN 1 Hz) → hedef·1000 ≤ 5·10^7: 32 bit taşmaz.
 */
static long Coil_EtkinDutyBinde(float duty, float freq, uint8_t tek_bacak) {
  float f = freq;
  if (f < FREQ_MIN) {
    f = FREQ_MIN;
  }
  if (f > FREQ_MAX) {
    f = FREQ_MAX;
  }
  const uint32_t tpp = (uint32_t)(DDS_ISR_HZ / f);
  if (tpp == 0U) {
    return 0L;
  }
  float d = duty;
  if (d < DUTY_MIN) {
    d = DUTY_MIN;
  }
  int32_t hedef = (int32_t)(d * (float)tpp);
  if (hedef <= 0) {
    return 0L;
  }
  int32_t tavan = tek_bacak ? ((int32_t)tpp - 1) : ((int32_t)(tpp / 2U) - DDS_BIPOLAR_GAP_TICKS);
  if (tavan < 1) {
    tavan = 1;
  }
  if (hedef > tavan) {
    hedef = tavan;
  }
  return (long)(((uint32_t)hedef * 1000U + tpp / 2U) / tpp);
}

static void Coil_SendNack(const char *reason) {
  /* D1.106: bloklayan HAL_UART_Transmit TX IT ile meşgulken HAL_BUSY dönüp NACK'i SESSİZCE düşürüyordu → yuva. */
  int len = snprintf(g_tx_nack, sizeof(g_tx_nack), "-> STM_NACK: %s\r\n", reason);
  if (len < 0) {
    return;
  }
  if (len >= (int)sizeof(g_tx_nack)) {
    len = (int)sizeof(g_tx_nack) - 1;
  }
  Tx_Kuyrukla(TX_NACK, len);
  Tx_Pompala();
}

static long Coil_FloatMilliForLog(float value) {
  if (!isfinite(value)) {
    return 0L;
  }
  if (value > 2147483.0f) {
    return 2147483000L;
  }
  if (value < -2147483.0f) {
    return -2147483000L;
  }
  return (long)(value * 1000.0f);
}

static uint8_t Coil_DecodeAndValidatePacket(const BinaryCmdPacket_t *pkt,
                                            CoilParamSet_t *out,
                                            char *nack_reason,
                                            size_t nack_reason_sz) {
  if (pkt == NULL || out == NULL || nack_reason == NULL ||
      nack_reason_sz == 0U) {
    return 0U;
  }

  if (pkt->header[0] != 0xAAU || pkt->header[1] != 0x55U) {
    snprintf(nack_reason, nack_reason_sz,
             "RANGE header expected=AA55 got=%02X%02X", pkt->header[0],
             pkt->header[1]);
    return 0U;
  }

  if (pkt->ref_ms > REF_MS_MAX) {
    snprintf(nack_reason, nack_reason_sz, "RANGE ref_ms value=%u min=0 max=%u",
             (unsigned)pkt->ref_ms, (unsigned)REF_MS_MAX);
    return 0U;
  }

  memset(out, 0, sizeof(*out));
  out->ref_ms_valid = 1U;
  out->ref_ms = pkt->ref_ms;

  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    float duty = pkt->duty[i];
    float phase = pkt->phase[i];
    float freq = pkt->freq[i];
    uint32_t duration = pkt->duration[i];

    if (!isfinite(duty)) {
      snprintf(nack_reason, nack_reason_sz,
               "RANGE coil=%lu field=duty value=nonfinite",
               (unsigned long)(i + 1U));
      return 0U;
    }
    if (!isfinite(phase)) {
      snprintf(nack_reason, nack_reason_sz,
               "RANGE coil=%lu field=phase value=nonfinite",
               (unsigned long)(i + 1U));
      return 0U;
    }
    if (!isfinite(freq)) {
      snprintf(nack_reason, nack_reason_sz,
               "RANGE coil=%lu field=freq value=nonfinite",
               (unsigned long)(i + 1U));
      return 0U;
    }

    if (duty < DUTY_MIN) {
      snprintf(nack_reason, nack_reason_sz,
               "RANGE coil=%lu field=duty value_milli=%ld min_milli=%ld",
               (unsigned long)(i + 1U), Coil_FloatMilliForLog(duty),
               Coil_FloatMilliForLog(DUTY_MIN));
      return 0U;
    }
    if (phase < PHASE_DEG_MIN || phase > PHASE_DEG_MAX) {
      snprintf(nack_reason, nack_reason_sz,
               "RANGE coil=%lu field=phase value_milli=%ld min_milli=%ld "
               "max_milli=%ld",
               (unsigned long)(i + 1U), Coil_FloatMilliForLog(phase),
               Coil_FloatMilliForLog(PHASE_DEG_MIN),
               Coil_FloatMilliForLog(PHASE_DEG_MAX));
      return 0U;
    }
    if (freq < FREQ_MIN || freq > FREQ_MAX) {
      snprintf(nack_reason, nack_reason_sz,
               "RANGE coil=%lu field=freq value_milli=%ld min_milli=%ld "
               "max_milli=%ld",
               (unsigned long)(i + 1U), Coil_FloatMilliForLog(freq),
               Coil_FloatMilliForLog(FREQ_MIN),
               Coil_FloatMilliForLog(FREQ_MAX));
      return 0U;
    }
    if (duration > DURATION_MAX_MINUTES) {
      snprintf(nack_reason, nack_reason_sz,
               "RANGE coil=%lu field=duration value=%lu min=0 max=%lu",
               (unsigned long)(i + 1U), (unsigned long)duration,
               (unsigned long)DURATION_MAX_MINUTES);
      return 0U;
    }

    /* ⚠️ D1.101 · B-8.13 · Y20 (sahip): duty ÜST sınırı da NACK'lenir — tek sınır firmware NACK'idir.
     * İKİ YÖNLÜ (bipolar) sürüşte A ve B darbeleri periyodu paylaşır: her biri en çok YARIM periyot → duty > 0,5
     * FİZİKSEL olarak uygulanamaz. Eskiden ISR klempi SESSİZCE ~%50'ye kırpıyor, ACK ise istenen değeri yankılıyordu
     * (ölçüldü: 0,8 istenince ACK D=80, GPIO'da etkin 0,4996, arayüz 80 — gösterilen ≠ uygulanan). Tek-bacak (unipolar)
     * bobinin tavanı tam periyottur (> 1,0 da aynı biçimde sessiz kırpılıyordu). Artık kart REDDEDER; backend ve arayüze
     * duty sınırı EKLENMEZ (Ö.4-Y9) — backend NACK gerekçesini (`kip=`) operatöre eylem metnine çevirir.
     * ⚠️ KİP KURALI `Coil_KipUygula` ile AYNI: etkin unipolar = yetenek (g_yalniz_unipolar) YA DA bu paketin isteği.
     * ⚠️ ÖLÇÜT ORANDIR, tick DEĞİL: tick ölçütü (duty·tpp > tpp/2) yüksek frekansta kuantizasyonla delinir (25 kHz,
     * tpp=2: 0,99·2 → 1 tick = yarım → "kabul", etkin %50). Tavana EŞİT istek kabul edilir; ISR klempinin yapısal
     * boşluğu (DDS_BIPOLAR_GAP_TICKS) ölü-zamandır ve klempte KALIR (AI Pro'nun 0,50 normalize tavanı bu yüzden
     * reddedilmez). Sistematik NACK seansı durdurur (sahip Y20). ⚠️ TEZGÂH (Oturum 13). */
    {
      const uint8_t tek_bacak =
          (uint8_t)(g_yalniz_unipolar[i] || (((pkt->unipolar_maskesi >> i) & 1U) != 0U));
      const float tavan = tek_bacak ? DUTY_MAX_UNIPOLAR : DUTY_MAX_BIPOLAR;
      if (duty > tavan) {
        snprintf(nack_reason, nack_reason_sz,
                 "RANGE coil=%lu field=duty value_milli=%ld max_milli=%ld kip=%s",
                 (unsigned long)(i + 1U), Coil_FloatMilliForLog(duty), Coil_FloatMilliForLog(tavan),
                 tek_bacak ? "unipolar" : "bipolar");
        return 0U;
      }
    }

    out->coil[i].duty = duty;
    out->coil[i].phase = phase;
    out->coil[i].freq = freq;
    out->coil[i].dur_min = duration;
  }

  return 1U;
}

/* ============================================================================
 * HG-1: BOBİN NTC TERMAL KESME — DERLEME-KAPILI (2026-08-19)
 * ----------------------------------------------------------------------------
 * Donanım-uyum denetimi HG-1: bobin 1-5'in HİÇBİR katmanda termal koruması yoktu.
 * ⚠️ BAYAT YORUM DÜZELTMESİ 2026-09-11: burada "ESP bobinleri 6-8 kendi 48/45
 * kesmesine sahip" yazıyordu. Bobin 6-7 artık ESP'de DEĞİL, BU KARTTA (2026-09-10)
 * ve onlarda da CİHAZ-TARAFLI termal kesme YOK (sahip kararı). Yani BUGÜN yedi
 * bobinin HİÇBİRİNDE cihaz-yerel termal koruma yoktur.
 * ⚠️ A-47 (sahip, 2026-09-29 — L1-7.2): arayüzdeki 48 °C istemci interlock'u da KALDIRILDI; HİÇBİR katmanda
 * (firmware / backend / istemci) otomatik termal engelleme ya da kesme YOK. Sıcaklık ölçülür, gösterilir, kaydedilir;
 * 48 °C üstü yalnız GÖRSEL uyarıdır ve o da `T=` telemetrisinin ULAŞMASINA bağlıdır (bkz. printf-float notu,
 * dosya başı). Backend 48 °C limiti de kaldırıldı ve GERİ EKLENMEYECEK.
 *
 * Bu blok TAM bir NTC termal kesme uygular ama ⚠️ DONANIM HENÜZ BAĞLI DEĞİL:
 * PEMF_NTC_TERMAL_ENABLED=0 iken hiçbir kod derlenmez (davranış birebir eski).
 * ⛔ A-47: NTC termal kesme YAPILMAYACAK — bayrak 0 kalır (1 yapılırsa `pemf_akim.c` `#error` ile derleme DURUR,
 * D5.06). Aşağıdaki blok TARİHÇEDİR; "NTC'ler bağlanınca bayrağı aç" önerisi geçersiz.
 *
 * Devre (bobin başına): 3V3 ── NTC(10k, B=3950) ──●── R(10k) ── GND, ● → ADC pini.
 * Pinler (bobin 1..5): PA0=IN0, PA3=IN3, PA4=IN4, PC0=IN10, PC3=IN13 (ADC1).
 * ⚠️ Pin seçimi ÇAKIŞMASIZ dorulandı (bobin GPIO/PB1/USART3 dışı) ama fiziksel
 * kablolamaya göre g_ntc_kanal tablosu + MODER satırları güncellenmelidir.
 *
 * Davranış: 500 ms'de bir oku; T ≥ 48°C → o bobinin duty'si süre-bitimi kalıbıyla
 * (g_shadow + pending, IRQ-korumalı) SIFIRLANIR ve kilit konur; kilitliyken gelen
 * paketler bobini YENİDEN ENERJİLENDİREMEZ; T ≤ 45°C → kilit açılır ama bobin
 * otomatik BAŞLAMAZ (host komutu gerekir). Kopuk/kısa NTC (uç ADC değeri) karar
 * ÜRETMEZ — yanlış-pozitif kesme yerine mevcut durumu korur (bkz. tezgah listesi).
 * Registre-seviyesi ADC (HAL_ADC_MODULE kapalı kalır → kapalıyken ikili birebir).
 * ============================================================================
 */
/* PEMF_NTC_TERMAL_ENABLED (varsayılan 0) `pemf_akim.h`'te TANIMLI — D5.06: pemf_akim.c'nin NTC↔ACS712 ADC çakışma korkuluğu
 * (#error) aynı tanımı görsün diye ortak başlıkta. ⚠️ NTC'ler fiziksel bağlanmadan 1 YAPMAYIN. */

#if PEMF_NTC_TERMAL_ENABLED
#define NTC_KESME_C 48.0f  /* kesme eşiği — ESP firmware'iyle aynı (TERMAL_KESME_C) */
#define NTC_DONUS_C 45.0f  /* histerezis dönüş — ESP ile aynı */
#define NTC_BETA 3950.0f   /* 10k NTC tipik Beta; NTC veri sayfasına göre güncelle */
#define NTC_R25_OHM 10000.0f
#define NTC_RDIV_OHM 10000.0f
#define NTC_POLL_MS 500U

/* Bobin i → ADC1 kanalı (PA0,PA3,PA4,PC0,PC3) — kablolamaya göre güncelle */
/* Bobin 1-5 ADC1 kanallari (PA0 PA3 PA4 PC0 PC3). ⚠️ Bobin 6-7'de NTC YOK — sahip karari
 * 2026-09-10: bobin 6-7 icin termal kesme YAPILMAYACAK. NTC_KANAL_YOK sentinel'i poll dongusunde
 * atlanir. Bu liste kablolamaya ozgu oldugu icin ELLE kalmak zorunda → uzunlugu bir DERLEME-ZAMANI
 * iddiasiyla NUM_COILS'e baglandi (eksik eleman sessizce 0 olur ve YANLIS ADC kanali okunurdu). */
#define NTC_KANAL_YOK 0xFFU
static const uint8_t g_ntc_kanal[NUM_COILS] = {0U,            3U, 4U, 10U, 13U,
                                               NTC_KANAL_YOK, NTC_KANAL_YOK};
_Static_assert(sizeof(g_ntc_kanal) / sizeof(g_ntc_kanal[0]) == NUM_COILS,
               "g_ntc_kanal uzunlugu NUM_COILS ile ayrismis");
static volatile uint8_t g_ntc_kilit[NUM_COILS] = {0};

static void Coil_NtcAdcInit(void) {
  /* GPIO analog mod: PA0/PA3/PA4 + PC0/PC3 (GPIOA/GPIOC saatleri Coil_GpioInit'te açık) */
  GPIOA->MODER |= (3U << (0U * 2U)) | (3U << (3U * 2U)) | (3U << (4U * 2U));
  GPIOC->MODER |= (3U << (0U * 2U)) | (3U << (3U * 2U));
  RCC->APB2ENR |= RCC_APB2ENR_ADC1EN;
  ADC->CCR = (ADC->CCR & ~ADC_CCR_ADCPRE) | ADC_CCR_ADCPRE_0; /* PCLK2/4 ≤ 36 MHz */
  ADC1->CR1 = 0U;           /* 12-bit, tek dönüşüm */
  ADC1->SMPR1 = 0x07FFFFFFU; /* tüm kanallara en yavaş örnekleme (480 çevrim) */
  ADC1->SMPR2 = 0x3FFFFFFFU;
  ADC1->CR2 = ADC_CR2_ADON;
}

/** Tek NTC oku → °C. Zaman aşımı / kopuk / kısa devre → -273 (karar üretme sinyali). */
static float Coil_NtcOku(uint8_t kanal) {
  ADC1->SQR3 = kanal;
  ADC1->CR2 |= ADC_CR2_SWSTART;
  uint32_t bekle = 100000U;
  while (((ADC1->SR & ADC_SR_EOC) == 0U) && (bekle > 0U)) {
    bekle--;
  }
  if (bekle == 0U) {
    return -273.0f;
  }
  float ham = (float)(ADC1->DR & 0x0FFFU);
  if ((ham < 8.0f) || (ham > 4088.0f)) {
    return -273.0f; /* uç değer = NTC kopuk/kısa — güvenilmez */
  }
  float rntc = NTC_RDIV_OHM * (4095.0f - ham) / ham;
  float invT = (1.0f / 298.15f) + (logf(rntc / NTC_R25_OHM) / NTC_BETA);
  return (1.0f / invT) - 273.15f;
}

static void Coil_NtcTermalPoll(uint32_t simdi_ms) {
  static uint32_t sonraki_ms = 0U;
  /* Kilit UYGULAMASI her döngüde: kilitliyken yeni paket bobini yeniden enerjilendiremez
   * (paket g_active'e ISR'da düşer; burada görülüp süre-bitimi kalıbıyla geri sıfırlanır). */
  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    if ((g_ntc_kilit[i] != 0U) && (g_active.coil[i].duty > 0.0f)) {
      __disable_irq();
      g_shadow.coil[i].duty = 0.0f;
      g_shadow.pending = 1;
      __enable_irq();
    }
  }
  if (simdi_ms < sonraki_ms) {
    return;
  }
  sonraki_ms = simdi_ms + NTC_POLL_MS;
  uint8_t tetik = 0U;
  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    if (g_ntc_kanal[i] == NTC_KANAL_YOK) {
      continue; /* bobin 6-7: NTC yok → o bobinde termal kesme UYGULANMAZ (sahip karari) */
    }
    float t = Coil_NtcOku(g_ntc_kanal[i]);
    if (t <= -200.0f) {
      continue; /* sensör güvenilmez → karar verme */
    }
    if ((g_ntc_kilit[i] == 0U) && (t >= NTC_KESME_C)) {
      g_ntc_kilit[i] = 1U;
      tetik = 1U;
      __disable_irq();
      g_shadow.coil[i].duty = 0.0f;
      g_shadow.pending = 1;
      __enable_irq();
    } else if ((g_ntc_kilit[i] != 0U) && (t <= NTC_DONUS_C)) {
      g_ntc_kilit[i] = 0U; /* kilit açık ama otomatik yeniden BAŞLATMA yok */
    }
  }
  if (tetik != 0U) {
    /* ⚠️ ESIK SAYISI MESAJA ELLE YAZILMAZ: eskiden "(>=48C)" sabitti ve NTC_KESME_C
     * degisince mesaj YALAN olurdu (ayni sinif hata 8266'da olculdu, 2026-09-10). */
    static char termal_msg[120];
    int tlen = snprintf(termal_msg, sizeof(termal_msg),
                        "-> STM_EVT: TERMAL kesme (>=%.0fC) - bobin(ler) durduruldu, "
                        "sogumada kilitli.\r\n",
                        (double)NTC_KESME_C);
    if (tlen > 0 && tlen < (int)sizeof(termal_msg)) {
      (void)HAL_UART_Transmit_IT(&huart3, (uint8_t *)termal_msg, (uint16_t)tlen);
    }
  }
}
#endif /* PEMF_NTC_TERMAL_ENABLED */

/* ============================================================================
 * MAIN
 * ============================================================================
 */
int main(void) {
  Tx_Kur(); /* D1.106: UART TX yuvaları */

  /* HAL ve Sistem Saati */
  HAL_Init();
  SystemClock_Config();

  /* GPIO → UART → Timer sırası önemli */
  Coil_GpioInit();
  Coil_UartInit();

  /* ⚠️ SIRA: bobin durumu ISR baslamadan ve g_active kopyasi alinmadan ONCE kurulmali. */
  Coil_StateInit();

  /* Bobin 6-7 I2C sensorleri. ⚠️ ISR baslamadan ONCE: kurulum tarama yapar (adres bulma) ve
   * bu, Poll'dan farkli olarak birkac ms surebilir. Sensor yoksa sessizce basarisiz olur;
   * SURUS YOLU ETKILENMEZ (fail-safe: alan/sicaklik bildirilmez, bobin normal surulur). */
  PEMF_Sensor_Init();

  /* Bobin 1-5 ACS712 akim olcumu. ⚠️ BOBINLER KAPALIYKEN cagrilmali: kurulum OFFSET
   * KALIBRASYONU yapar (0 A cikisi). Akim varken kalibre edilirse o bobinin TUM olcumleri
   * kalici olarak kayar. Bu yuzden `Coil_TimInit()`ten (50 kHz ISR) ONCE, PWM hic
   * baslamamisken. Kanal okunamazsa o bobin icin akim BILDIRILMEZ (sahte 0.0 A yok). */
  PEMF_Akim_Init();

  /* Aktif parametreleri gölge başlangıç değerleriyle başlat */
  memcpy((void *)&g_active, (const void *)&g_shadow, sizeof(CoilParamSet_t));
  g_active.pending = 0;

  /* ---- DDS Timer'ı kur ve başlat ---- */
  Coil_TimInit();

  /* UART alımı başlat */
  Coil_UartStartReceive();

#if PEMF_NTC_TERMAL_ENABLED
  Coil_NtcAdcInit(); /* HG-1: NTC termal kesme (yalnız donanım bağlıyken derlenir) */
#endif

  /* Başlangıçta terminale hazır olduğumuzu basalım.
   * static: HAL_UART_Transmit_IT non-blocking olduğu için lokal buffer race
   * condition'ını önler. Blocking Transmit kullanılarak gönderimin tamamlandığı
   * garanti edilir. */
  /* ⚠️ KANAL SAYISI DIZEYE ELLE YAZILMAZ: eskiden "5-ch" sabitti ve NUM_COILS degisince
   * READY satiri YALAN soyluyordu (ACK format dizesiyle ayni surukleme sinifi). */
  /* ⚠️ Y68 (TD1): banner sürüm dizesinden SONRA `proto=<revizyon> pkt=<paket boyu>` basar → 120 / 121 baytlık kartlar
   * artık AYIRT EDİLİR. SÜRÜM İLK SIRADA KALIR (O-1.3: backend `firmware_surumu` ilk noktalı sayıyı seçer; proto/pkt noktasız).
   * Paket boyu sizeof'tan; revizyon PEMF_PROTOKOL_REV'den — ikisi de ELLE YAZILMAZ. Kimlik yanıtı (STM_ID) bu satırın
   * GÖVDESİNİ yankılar (aşağıda, ana döngü) → sürüm dizesi tek yerde. */
  /* Y80 (YH D7, 2026-10-22): sürüm dizesi 2026-09'dan beri `DDS v2.3`tü ve HİÇ artırılmadı — 120 ve 121 baytlık imajlar aynı
   * sürümü bastı (tezgâh 2026-10-14). Yayın adayı → `DDS v2.4`. Simülatör (tools/dev/stm32_simulator.py) ve firmware README'si
   * AYNI sürümü yazar (kapı: firmware/tests/test_YH_D7_firmware_surum_dizesi_Y80.py). Bir sonraki firmware yayınında YİNE artırın.
   * Y285 (sahip 2026-11-13): `DDS v2.6` — kayıp MLX90393 çalışırken 2 sn'de bir yeniden aranır (`pemf_sensor.c`); protokol / paket AYNI.
   * T2D-3 (Tezgâh-2, 2026-10-23): `DDS v2.5` — açılışta I2C hat kurtarması (yazılım reset'inden sonra MLX90393 kaybolmasın);
   * protokol / paket AYNI (proto=3 pkt=121).
   * OF1b (istem 64, sahip Y341-3, 2026-11-28): `DDS v2.7` — banner (ve ondan türeyen kimlik yanıtı STM_ID) kartın 96 bit
   * BENZERSİZ KİMLİĞİNİ basar: ` uid=<w0><w1><w2>` (F429 UID_BASE 0x1FFF7A10, HAL_GetUIDw0..2; her sözcük 8 BÜYÜK onaltılık
   * hane). Kabin kimliği artık ST-Link aparatından bağımsız (aparat değişse de kabin aynı — `utils/kabin_kimligi.py`).
   * YER: `pkt=`'den SONRA, " Waiting"den ÖNCE → kimlik gövdesi UID'i taşır; sürüm İLK sırada kalır ve uid NOKTASIZ (O-1.3)
   * → yayındaki 1.9.53'ün ayrıştırıcısı sürüm / kanal / kip / proto / pkt'yi AYNI okur (kanıt: OF1b a, `5509697f`).
   * Uzunluk: en uzun kip ("UNIPOLAR tek-bacak") ile ~142 bayt < 160 (init_msg · g_tx_ready · g_tx_kimlik). Protokol / paket AYNI. */
  static char init_msg[160];
  (void)snprintf(init_msg, sizeof(init_msg),
                 "-> STM_READY: DDS v2.7 (%u-ch %s uni=0x%02X + HW_SYNC@PB1) proto=%u pkt=%u uid=%08lX%08lX%08lX Waiting for commands...\r\n",
                 (unsigned)NUM_COILS,
                 /* ⚠️ KIP DIZESI DE MASKEDEN TURER: elle yazilan etiket 2026-09-11 karma
                  * yapilandirmasinda YALAN soylerdi. Banner, flash sonrasi TEK dogrulama
                  * noktasidir (tools/dev/stm_firmware_kimligi.py bu satiri okur) — maske de
                  * basilir ki hangi bobinin hangi kiple surulecegi UART'tan GORUNSUN. */
                 (PEMF_BOBIN_UNIPOLAR_MASKESI == 0x00U) ? "SYM-BIPOLAR"
                 : (PEMF_BOBIN_UNIPOLAR_MASKESI == ((1U << NUM_COILS) - 1U))
                     ? "UNIPOLAR tek-bacak"
                     : "KARMA",
                 (unsigned)PEMF_BOBIN_UNIPOLAR_MASKESI, (unsigned)PEMF_PROTOKOL_REV, (unsigned)BINARY_PKT_SIZE,
                 (unsigned long)HAL_GetUIDw0(), (unsigned long)HAL_GetUIDw1(), (unsigned long)HAL_GetUIDw2());
  /* Y68: kimlik yanıtı gövdesi = banner'ın "-> STM_READY:" ile " Waiting" ARASI (sürüm · kanal · kip · maske · proto · pkt). */
  static const char k_banner_onek[] = "-> STM_READY:";
  const char *const kimlik_govde = init_msg + (sizeof(k_banner_onek) - 1U);
  const char *const kimlik_son = strstr(init_msg, " Waiting");
  const int kimlik_govde_n = (kimlik_son != NULL) ? (int)(kimlik_son - kimlik_govde) : 0;
  /* ⚠️ Banner YETENEK maskesini bildirir (acilista istek yoktur). Calisma-zamani ETKIN kip
   * her ACK satirinda `K=0xNN` olarak gider — arayuz dugmesinin GERCEKTEN uygulandigi
   * ancak oradan dogrulanir. */
  HAL_UART_Transmit(&huart3, (uint8_t *)init_msg, strlen(init_msg), 200U);

  /* ── BULUNAN SENSORLER (kablolama dogrulamasi) ────────────────────────────────────
   * ⚠️ NEDEN: bir I2C hattina YALNIZ BIR sensor takilabilir ve "okumuyor" ile "hic
   * bulunamadi" farki telemetriden GORUNMEZ — ikisinde de o alan satira yazilmaz.
   * Bu satir olmadan tezgahta "kablo mu yanlis, sensor mu bozuk" sorusu saatler yiyor.
   * Adres 0 = o hatta o cihaz YOK (kod onu atlar, hata saymaz). */
  for (uint32_t sr = 0U; sr < PEMF_SENSOR_BOBIN_SAYISI; sr++) {
    uint8_t s_adr = 0U;
    uint8_t a_adr = 0U;
    PEMF_Sensor_Rapor(sr, &s_adr, &a_adr);
    /* TD2 (tezgâh MLX ölçeği ~5×): alan sensörü varsa GERİ OKUNAN kazanç / çözünürlük ve ayar durumu da basılır —
     * "ayar=DOGRULANAMADI" ise firmware alanı HİÇ basmaz (backend / arayüz "alan sensörü doğrulanamadı" der). */
    PEMF_SensorVerisi_t sv0;
    PEMF_Sensor_Oku(sr, &sv0);
    static char alan_ek[64];
    alan_ek[0] = '\0';
    if (a_adr != 0U) {
      (void)snprintf(alan_ek, sizeof(alan_ek), " kazanc=%u res=%u ayar=%s", (unsigned)sv0.alan_kazanc,
                     (unsigned)sv0.alan_cozunurluk, sv0.alan_ayar_dogrulandi ? "DOGRULANDI" : "DOGRULANAMADI");
    }
    static char sens_msg[160];
    int sl = snprintf(sens_msg, sizeof(sens_msg),
                      "-> STM_SENS: C=%lu I2C%lu sicaklik=0x%02X alan=0x%02X%s%s\r\n",
                      (unsigned long)PEMF_Sensor_BobinId(sr),
                      (unsigned long)(sr + 1U), (unsigned)s_adr, (unsigned)a_adr, alan_ek,
                      ((s_adr == 0U) && (a_adr == 0U)) ? " (SENSOR YOK)" : "");
    if ((sl > 0) && (sl < (int)sizeof(sens_msg))) {
      HAL_UART_Transmit(&huart3, (uint8_t *)sens_msg, (uint16_t)sl, 200U);
    }
  }

  /* Bobin 1-5 akim kanallarinin kalibrasyon SONUCU. ⚠️ TD5: eskiden `av.ok` okunuyordu — o bayrak ilk Poll'dan ONCE hep
   * false oldugu icin rapor HER ZAMAN "YOK" diyordu (tezgah). Neden + ortalama + tepeden-tepeye: teshis (yuzen giris). */
  for (uint32_t sr = 0U; sr < PEMF_AKIM_BOBIN_SAYISI; sr++) {
    static const char *const k_akim_neden[4] = {"", "okunamadi", "pencere", "degisken"};
    float kal_ofs = 0.0f;
    float kal_pp = 0.0f;
    const PEMF_AkimKalibrasyon_t kd = PEMF_Akim_KalibrasyonDurumu(sr, &kal_ofs, &kal_pp);
    static char akal_msg[128];
    int kl = snprintf(akal_msg, sizeof(akal_msg), "-> STM_SENS: C=%lu ACS712=%s%s ofset=%.2fV pp=%.3fV\r\n",
                      (unsigned long)(sr + 1U), (kd == PEMF_AKIM_KALIBRE) ? "hazir" : "YOK/kalibre-EDILEMEDI neden=",
                      k_akim_neden[((unsigned)kd < 4U) ? (unsigned)kd : 1U], (double)kal_ofs, (double)kal_pp);
    if ((kl > 0) && (kl < (int)sizeof(akal_msg))) {
      HAL_UART_Transmit(&huart3, (uint8_t *)akal_msg, (uint16_t)kl, 200U);
    }
  }

  uint32_t last_communication_ms = HAL_GetTick();
  uint32_t last_ping_ms = HAL_GetTick();

  /* ===================================================================
   * ANA DÖNGÜ
   * -------------------------------------------------------------------
   * Bu döngü sadece UART paketlerini işler.
   * Tüm gerçek zamanlı DDS güncellemeleri TIM1 Update ISR'ındadır.
   * =================================================================== */
  uint32_t son_akim_tele_ms = HAL_GetTick() - AKIM_TELE_PERIYOT_MS; /* D1.106: ilk akım turu hemen basılır */

  while (1) {
    uint32_t current_time = HAL_GetTick();
    Tx_Pompala(); /* D1.106: TX boşaldıysa sıradaki satır */

    /* ── BOBIN 6-7 SENSOR TELEMETRISI (STM_TELE) ────────────────────────────────────
     * ⚠️ Bu satir, bobin 6-7'nin sicakligini arayuze tasiyan TEK yoldur ve arayuzdeki
     * 48 °C GORSEL uyarisi (CoilParameterPanel.tsx SICAKLIK_UYARI_ESIGI_C) buna bagimlidir — A-47: hicbir
     * katmanda otomatik termal kesme / engelleme YOK (istemci interlock'u da kaldirildi). Yani bu satir
     * kesilirse o iki bobinin sicakligi ne gosterilir ne kaydedilir. Sessizce kaldirilmamali.
     *
     * ⚠️ AKIM ALANI YOK (sahip karari 3: ACS712 tasinmiyor). 0.0 gondermek 'olculdu' gibi
     * kaydedilir; gecmiste ayni desen PDF'e '0.0 °C olculdu' yazdirmisti. Olculmeyen alan
     * HIC GONDERILMEZ; sicaklik/alan da yalniz `*_ok` iken yazilir.
     *
     * ⚠️ `B=` ANLIK DEGIL, SON 1 SANIYENIN **ZIRVESI** (sahip karari 2026-09-11).
     * Bobinler birlikte anahtarlaniyor; anlik ornek darbenin neresine dustugune gore
     * 0 ile tam alan arasi rastgele bir sayi verirdi. `N=` o zirvenin kac ornekten
     * turedigi (~400 beklenir; dusmesi I2C hattinin yavasladigini soyler),
     * `S=1` ise ham eksenin tam olcege DAYANDIGI = |B| GUVENILMEZ.
     *
     * ⚠️ `XN/XP/YN/YP/ZN/ZP` = EKSEN BASINA ISARETLI UCLAR (mT), son 1 sn penceresi.
     * Tepeden-tepeye = XP-XN (asagi akista turetilir). Sahip amaci maks dB/dt;
     * `B=` tepe BUYUKLUKTUR ve isaretsiz oldugu icin unipolar (0->+B) ile bipolari
     * (-B->+B) AYNI gosterir. Kazanci ancak bu alanlar gosterir. min VE max birlikte
     * ayrica DC OFSETI soyler (unipolar min~0, bipolar min~-max). Dik eksenler AYRI:
     * faz deneyinde alan buyuklukte degil DOGRULTUDA degisir.
     *
     * Bicim (docs/stm32-sensor-protokolu.md):
     *   -> STM_TELE: C=6,T=34.20,A=27.10,B=1.842,N=412,XN=-1.203,XP=1.198,...
     * Backend ayristiricisi eksik alani TOLERE eder (headless_core._parse_stm_tele). */
    if (PEMF_Sensor_Poll(HAL_GetTick())) {
      for (uint32_t si = 0U; si < PEMF_SENSOR_BOBIN_SAYISI; si++) {
        PEMF_SensorVerisi_t sv;
        PEMF_Sensor_Oku(si, &sv);
        if (!sv.sicaklik_ok && !sv.alan_ok) {
          continue; /* olcum YOK → satir hic basilmaz (sahte 0.0 uretilmez) */
        }
        /* ⚠️ D1.106: burada `gState != READY → break` vardı — I2C1'in satırı TX'i meşgul edince I2C2'nin B=
         * satırı (sahadaki TEK manyetik sensör) HER pencerede düşüyordu (ölçüldü). Satır hat başına YUVAYA
         * yazılır; TX boşaldıkça gider.
         * ⚠️ 192: `B=`/`N=` yaninda uc eksenin ISARETLI UCLARI da tasiniyor
         * (6 alan). Tasarsa snprintf keser ve satir SESSIZCE eksik gider (asagidaki
         * uzunluk kontrolleri kirpilmis satiri de gecerli sayar).
         * Olculen en uzun satir ~130 bayt; pay bilerek genis. */
        char *const tele_msg = g_tx_tele[si];
        const size_t tele_kap = sizeof(g_tx_tele[si]);
        /* ⚠️ Bobin kimligi TABLODAN gelir, `ILK_BOBIN_ID + si` DEGIL: sahadaki tek
         * manyetik sensor I2C2'de ama arayuzde bobin 6'da gorunmeli (sahip karari). */
        int tl = snprintf(tele_msg, tele_kap, "-> STM_TELE: C=%lu",
                          (unsigned long)PEMF_Sensor_BobinId(si));
        if (sv.sicaklik_ok && (tl > 0) && (tl < (int)tele_kap)) {
          tl += snprintf(tele_msg + tl, tele_kap - (size_t)tl, ",T=%.2f,A=%.2f",
                         (double)sv.nesne_c, (double)sv.ortam_c);
        }
        if (sv.alan_ok && (tl > 0) && (tl < (int)tele_kap)) {
          tl += snprintf(tele_msg + tl, tele_kap - (size_t)tl,
                         ",B=%.3f,N=%u,XN=%.3f,XP=%.3f,YN=%.3f,YP=%.3f,ZN=%.3f,ZP=%.3f",
                         (double)sv.alan_mt, (unsigned)sv.alan_ornek,
                         (double)sv.uc_x_min, (double)sv.uc_x_max,
                         (double)sv.uc_y_min, (double)sv.uc_y_max,
                         (double)sv.uc_z_min, (double)sv.uc_z_max);
          if (sv.alan_doygun && (tl > 0) && (tl < (int)tele_kap)) {
            tl += snprintf(tele_msg + tl, tele_kap - (size_t)tl, ",S=1");
          }
          /* TD2: DOĞRULAMA İŞARETİ — geri okunan kazanç / çözünürlük (`alan_ok` yalnız doğrulanmış ayarla true). Backend
           * işaretsiz `B=`'yi (eski firmware: ayar doğrulanmamış, ~5× olabilir) GÖSTERMEZ / KAYDETMEZ. */
          if ((tl > 0) && (tl < (int)tele_kap)) {
            tl += snprintf(tele_msg + tl, tele_kap - (size_t)tl, ",GS=%u,RS=%u", (unsigned)sv.alan_kazanc,
                           (unsigned)sv.alan_cozunurluk);
          }
        }
        if ((tl > 0) && (tl < (int)tele_kap - 3)) {
          tl += snprintf(tele_msg + tl, tele_kap - (size_t)tl, "\r\n");
          Tx_Kuyrukla(TX_TELE_0 + si, tl);
        }

        /* ── BOSTA REFERANS OLCUMU (bir kez, ilk gecerli pencerede) ───────────────────
         * SAHIP SORUSU 2026-09-11: "manyetik sensor dogru okuyor mu, bostayken ne
         * okumali?" Cevabi sahada okunabilir kilmak icin kart, HENUZ HIC BOBIN
         * SURULMEMISKEN gordugu alani bir kez bildirir ve YORUMUNU da yazar.
         *
         * BEKLENEN: DUNYANIN MANYETIK ALANI. Turkiye'de toplam siddet ~47 µT
         * (0,047 mT; yatay ~27, dusey ~38 µT). Yani bosta |B| ~0,02-0,08 mT OKUMALI —
         * SIFIR DEGIL. Tam 0,000 okumak "sensor var ama olcmuyor" demektir ve bu,
         * "sensor yok" ile telemetriden AYIRT EDILEMEZDI.
         *
         * ⚠️ DUNYA ALANI BIR DC OFSETTIR: `B=` (buyukluk) ona BINER, ama eksen
         * uclarindan turetilen TEPEDEN-TEPEYE (`pp_x/pp_y/pp_z`) ofsetten ETKILENMEZ
         * (farkta sadelesir). Bu yuzden surus kipi / faz karsilastirmalari `pp_*`
         * uzerinden yapilmalidir — CSV'ye o sutunlarin konmasinin sebebi de budur.
         *
         * ⚠️ Bu satir yalniz ACILISTAKI ilk penceredir; "bosta" olmasi kullanicinin
         * o an bobin baslatmamis olmasina baglidir. Kart, karar veremeyecegi bir sey
         * hakkinda kesin konusmaz: etiket "ILK PENCERE", "garantili bosta" degil. */
        /* D1.106: koşul eskiden `gState == READY` idi — hemen yukarıdaki TELE satırı TX'i meşgul ettiği için
         * MAGCHK HİÇ basılamıyordu (ölçüldü). Yuva boşsa kuyruklanır; doluysa (öteki hattın MAGCHK'ı bekliyor)
         * bit kurulmaz → bir sonraki pencerede. */
        if (sv.alan_ok && ((g_magchk_basildi & (1U << si)) == 0U) && (g_tx[TX_MAGCHK].uzunluk == 0U)) {
          g_magchk_basildi |= (uint8_t)(1U << si);
          const float bosta_ut = sv.alan_mt * 1000.0f;
          const char *yorum;
          if (bosta_ut < MAGCHK_SUPHELI_DUSUK_UT) {
            yorum = "SUPHELI: ~0 -> sensor ACK veriyor ama eksenler OLCMUYOR olabilir";
          } else if (bosta_ut <= MAGCHK_DUNYA_UST_UT) {
            yorum = "NORMAL (dunya alani ~47uT)";
          } else {
            yorum = "YUKSEK DC OFSET (yakinda demir/miknatis) -> B= sapar, pp_* SAPMAZ";
          }
          int cl = snprintf(g_tx_magchk, sizeof(g_tx_magchk),
                            "-> STM_MAGCHK: C=%lu ilk-pencere |B|=%.3fmT N=%u -> %s\r\n",
                            (unsigned long)PEMF_Sensor_BobinId(si),
                            (double)sv.alan_mt, (unsigned)sv.alan_ornek, yorum);
          Tx_Kuyrukla(TX_MAGCHK, cl);
        }
      }
    }

    /* ── BOBIN 1-5 AKIM TELEMETRISI (ACS712-30A) ────────────────────────────────────
     * Sahip karari 2026-09-10: bobin 1-5'e ACS712 (30 A) baglanacak, 5 ADC kanali acildi.
     * Bobin 6-7'de ACS712 YOK → onlarin satirinda `I=` alani HIC olmaz.
     *
     * ⚠️ SICAKLIK/ALAN ALANI YOK: bobin 1-5'te o sensorler YOK. Alan gondermek
     * (ozellikle 0.0) asagi akista "olculdu" olarak kaydedilir ve gecmiste PDF'e
     * "0.0 °C olculdu" yazdirmisti. Olculmeyen alan HIC GONDERILMEZ; arayuz onlari
     * kisa cizgi (—) gosterir.
     *
     * ⚠️ `X=1` = ADC TAVANINA DAYANDI (bolucusuz ~12 A ustu, bkz. pemf_akim.h).
     * Deger yine gonderilir ama GUVENILMEZ isaretlidir; sessizce yanlis sayi gondermek
     * yasak. Backend bunu bildirime cevirir.
     *
     * ⚠️ D1.106: akım turu (~1,2 ms) eskiden HER turda basılıyor ve `gState != READY → break` ile yalnız C1
     * gidiyordu: TX neredeyse hep meşguldü (ACK/READY/NACK/Watchdog düşüyordu), C2..C5 HİÇ gitmiyordu (ölçüldü).
     * Artık en çok AKIM_TELE_PERIYOT_MS'de bir, bobin başına YUVAYA yazılır; Poll her turda koşmaya devam eder. */
    if (PEMF_Akim_Poll() && ((current_time - son_akim_tele_ms) >= AKIM_TELE_PERIYOT_MS)) {
      son_akim_tele_ms = current_time;
      for (uint32_t ai = 0U; ai < PEMF_AKIM_BOBIN_SAYISI; ai++) {
        PEMF_AkimVerisi_t av;
        PEMF_Akim_Oku(ai, &av);
        if (!av.ok) {
          continue; /* kalibrasyon/kanal arizasi → alan HIC gonderilmez */
        }
        char *const akim_msg = g_tx_akim[ai];
        const size_t akim_kap = sizeof(g_tx_akim[ai]);
        int al = snprintf(akim_msg, akim_kap, "-> STM_TELE: C=%lu,I=%.3f", (unsigned long)(ai + 1U),
                          (double)av.amper);
        if (av.doygun && (al > 0) && (al < (int)akim_kap)) {
          al += snprintf(akim_msg + al, akim_kap - (size_t)al, ",X=1");
        }
        if ((al > 0) && (al < (int)akim_kap - 3)) {
          al += snprintf(akim_msg + al, akim_kap - (size_t)al, "\r\n");
          Tx_Kuyrukla(TX_AKIM_0 + ai, al);
        }
      }
    }

#if PEMF_NTC_TERMAL_ENABLED
    Coil_NtcTermalPoll(current_time); /* HG-1: 48/45 histerezisli bobin termal kesme */
#endif

    /* Python (GUI/Backend) henüz bağlantı kurmadıysa veya
     * paket gelmediyse her 2 saniyede bir ping at (Handshake Time-out önlemi)
     */
    if (g_pwm_started == 0 && (current_time - last_ping_ms >= 2000U)) {
      Tx_Metin(TX_READY, init_msg); /* D1.106: TX meşgulken HAL_BUSY'de DÜŞÜYORDU (20 sn'de 4/10) */
      last_ping_ms = current_time;
    }

    /* Y68 (TD1): KİMLİK SORGUSU → "-> STM_ID: <banner gövdesi>". Her durumda yanıtlanır (PWM başlamış olsa da — kart
     * RESETLENMEDEN bağlanan backend kimliği buradan okur). PWM'e, watchdog'a, kipe DOKUNMAZ; yalnız satır kuyruklanır. */
    if (g_kimlik_istendi) {
      g_kimlik_istendi = 0U;
      if (kimlik_govde_n > 0) {
        int il = snprintf(g_tx_kimlik, sizeof(g_tx_kimlik), "-> STM_ID:%.*s\r\n", kimlik_govde_n, kimlik_govde);
        Tx_Kuyrukla(TX_KIMLIK, il);
      }
    }

    if (g_pktReady) {
      uint8_t pkt_copy[BINARY_PKT_SIZE];
      __disable_irq();
      memcpy(pkt_copy, (const void *)g_pktBuf, BINARY_PKT_SIZE);
      g_pktReady =
          0; /* Local copy alindiktan sonra yeni paket kabul edilebilir */
      __enable_irq();

      BinaryCmdPacket_t pkt_local;
      memcpy(&pkt_local, pkt_copy, sizeof(pkt_local));

      // CRC Kontrolu
      uint32_t calc_crc =
          calculate_crc32((const uint8_t *)pkt_copy, BINARY_PKT_SIZE - 4);
      /* DENETIM 2026-08-04: burada `continue` vardi. Dongunun basina donmek, AYNI TURDAKI
       * sure-bitimi kontrolunu (asagida) ve 1500 ms olu-adam watchdog'unu ATLIYORDU. Guvenlik
       * kontrolleri hicbir kosulda atlanmamalidir — bozuk paket yalnizca PWM state'ine
       * dokunmamali, watchdog'u askiya ALMAMALIDIR. Artik bayrakla ilerliyoruz. */
      uint8_t pkt_ok = 1U;
      if (calc_crc != pkt_local.crc32) {
        Coil_SendNack("CRC");
        pkt_ok = 0U;
      }

      CoilParamSet_t parsed = {0};
      char nack_reason[128];
      if (pkt_ok && !Coil_DecodeAndValidatePacket(&pkt_local, &parsed, nack_reason,
                                                  sizeof(nack_reason))) {
        Coil_SendNack(nack_reason);
        pkt_ok = 0U; // bozuk/range disi paket PWM state'ine dokunamaz
      }

      if (pkt_ok) {
        last_communication_ms = current_time;

        /* SÜRÜŞ KİPİ — arayüz düğmesinden gelen istek (sahip kararı 2026-09-11).
         * ⚠️ YETENEK TABANIYLA uygulanır: `etkin = yalniz_unipolar[i] || istenen[i]`.
         * Bobin 6-7'nin sürücüsü tek yönlü; onlara "bipolar sür" denemez.
         * ⚠️ PWM BAŞLATMADAN ÖNCE uygulanır ki ilk periyot doğru kiple sürülsün;
         * duty klempi de aynı diziyi okuduğundan tavan kendiliğinden düzelir. */
        Coil_KipUygula(pkt_local.unipolar_maskesi);

        /* [FIX-1b] ref_ms faz hizalaması ARTIK BURADA DEĞİL — TIM1 ISR'ında, `g_tpp`
         * ile AYNI kritik bölgede uygulanıyor (bkz. HAL_TIM_PeriodElapsedCallback, #65).
         * Burada yapıldığında tick YENİ frekansa, tpp ise hâlâ ESKİ frekansa göre oluyordu.
         * `ref_ms` / `ref_ms_valid` zaten `parsed` ile gölgeye taşınıyor. */

        /* İlk komut geldiğinde PWM çıkışlarını başlat */
        if (g_pwm_started == 0) {
          Coil_StartPwmOutputs();
          g_pwm_started = 1;
        }

        /* [M7] (denetim 2026-09-03) Keep-alive faz-sicramasi onleme.
         * Backend her 2 Hz keep-alive'de TAZE ref_ms tasir; firmware her gecerli pakette
         * ref_ms_valid=1 gorup g_dds_tick'i yeniden konumlandiriyordu -> calisan bobinlerde
         * 2 Hz'lik periyodik FAZ SICRAMASI (dalga-formu surekliligi kaybi; cok-bobin faz
         * senkronu bu cihazin temel islevi). Cozum: gelen parametreler mevcut AKTIF setle
         * BIREBIR ayni ise (yeni tedavi/ayar DEGIL, yalniz keep-alive tekrari) yeniden-
         * hizalamayi ATLA. Yalniz faz hizalamasini etkiler: watchdog tazelemesi (yukarida
         * last_communication_ms) ve sure takibi (g_start_ms, ISR) DEGISMEZ. Sabit-boy paket
         * formati DEGISMEZ -> geriye uyumlu (backend/simulator degismez). Parametre GERCEKTEN
         * degisince ka_ayni=0 kalir, hizalama normal yapilir. g_active volatile: yaris olsa
         * bile en kotu ihtimal fazladan bir hizalama (mevcut davranis) -> guvenli.
         * ⚠️ FIRMWARE: etki icin REFLASH + osiloskopla dogrulama gerekir (ozellikle 1 Hz ve
         * 1000'e tam bolunmeyen frekanslar). Reflash oncesi saha davranisi AYNEN korunur. */
        if (parsed.ref_ms_valid) {
          uint8_t ka_ayni = 1U;
          for (uint32_t i = 0U; i < NUM_COILS; i++) {
            if (parsed.coil[i].duty != g_active.coil[i].duty ||
                parsed.coil[i].phase != g_active.coil[i].phase ||
                parsed.coil[i].freq != g_active.coil[i].freq ||
                parsed.coil[i].dur_min != g_active.coil[i].dur_min) {
              ka_ayni = 0U;
              break;
            }
          }
          if (ka_ayni) {
            parsed.ref_ms_valid = 0U; /* keep-alive tekrari -> yeniden hizalama yok */
          }
        }

        /* Atomik bölge: Gölge değişkenleri güncelle */
        __disable_irq();
        memcpy((void *)&g_shadow, &parsed, sizeof(CoilParamSet_t));
        g_shadow.pending = 1;
        __enable_irq();

        /* Debug/ACK Gönderimi
         * DENETIM 2026-08-04: `static ack_msg` HAL_UART_Transmit_IT ile KESME-tabanli
         * gonderiliyor; fonksiyon donduğunde baytlar HALA tampondan okunuyordur. Bir sonraki
         * paket islenirken snprintf AYNI tamponu YENIDEN yaziyordu → ucusan ACK bozuluyordu.
         * ⚠️ D1.106: o düzeltme "TX meşgulse ACK'i ATLA" oldu — telemetri TX'i hep meşgul tuttuğu için 40 paketin
         * yalnız 17'sine STM_OK gidiyordu (ölçüldü; backend ACK'siz paketi teyitsiz sayar). Artık ACK yuvaya
         * yazılır; TX'e `Tx_Pompala` AYRI uçuş tamponundan verir → uçan bayt yine ezilmez, ACK de atlanmaz. */
        {
        /* ⚠️ ALAN SAYISI FORMAT DIZESINE ELLE YAZILMAZ. Eskiden dize bobin basina bir
         * "%d" tasiyordu (bes tane, elle) — NUM_COILS degisince ACK sessizce EKSIK basar,
         * backend ayristiricisi da uzunluk kontrolu yaptigi icin satiri komple REDDEDERDI
         * (canli durum bayat kalir). Deponun tekrar eden 'sihirli sayi ikinci bir yere
         * kopyalanmis' sinifi; artik NUM_COILS'ten TUREYEN dongu ile kurulur.
         * Tampon (en kötü): 4 grup x 7 bobin x 11 ("-2147483648") + 24 virgul + etiketler 22 = 354;
         * + ` K=` (maske ≤ 127) 6 + ` E=` (Y69, binde ≤ 1000) 37 + CRLF 2 = 399 < 420. */
        static const char *const ack_etiket[4] = {"-> STM_OK: D=", " P=", " F=", " T="};
        int len = 0;
        for (uint32_t g = 0U; g < 4U; g++) {
          len = Coil_AckMetin(ack_msg, sizeof(ack_msg), len, ack_etiket[g]);
          for (uint32_t ai = 0U; ai < NUM_COILS; ai++) {
            long v;
            switch (g) {
            case 0U:
              v = (long)(parsed.coil[ai].duty * 100.0f);
              break;
            case 1U:
              v = (long)parsed.coil[ai].phase;
              break;
            case 2U:
              v = (long)parsed.coil[ai].freq;
              break;
            default:
              v = (long)parsed.coil[ai].dur_min;
              break;
            }
            if (ai > 0U) {
              len = Coil_AckMetin(ack_msg, sizeof(ack_msg), len, ",");
            }
            len = Coil_AckSayi(ack_msg, sizeof(ack_msg), len, v);
          }
        }
        /* ETKİN SÜRÜŞ KİPİ — `K=<maske>` (bit i set = bobin i+1 UNIPOLAR sürülüyor).
         * ⚠️ İSTENEN değil ETKİN maske: `yetenek || istek`. Arayüz "hepsi bipolar" dese
         * bile bobin 6-7 burada 1 görünür — düğmenin GERÇEKTEN ne yaptığını gösteren
         * TEK yer budur. İstek yutulsaydı operatör bipolar sürdüğünü sanardı. */
        {
          uint32_t etkin = 0U;
          for (uint32_t ki = 0U; ki < NUM_COILS; ki++) {
            if (g_unipolar[ki]) {
              etkin |= (1UL << ki);
            }
          }
          len = Coil_AckMetin(ack_msg, sizeof(ack_msg), len, " K=");
          len = Coil_AckSayi(ack_msg, sizeof(ack_msg), len, (long)etkin);
        }
        /* Y69 (sahip, S-G4): ETKİN DUTY — `E=<binde>` (bobin başına; 496 = %49,6). `D=` İSTENENİ yankılar; yüksek
         * frekansta ölü-zaman tavanı ve tick nicelemesi uygulananı düşürür → arayüz İKİSİNİ de gösterir. Kip ETKİN
         * maskeden (`g_unipolar`, K= ile aynı kaynak); sürüş DEĞİŞMEZ (bkz. Coil_EtkinDutyBinde). Eski backend alanı
         * tanımaz, yok sayar; yeni backend alan yoksa (eski firmware) "—" gösterir. */
        len = Coil_AckMetin(ack_msg, sizeof(ack_msg), len, " E=");
        for (uint32_t ei = 0U; ei < NUM_COILS; ei++) {
          if (ei > 0U) {
            len = Coil_AckMetin(ack_msg, sizeof(ack_msg), len, ",");
          }
          len = Coil_AckSayi(ack_msg, sizeof(ack_msg), len,
                             Coil_EtkinDutyBinde(parsed.coil[ei].duty, parsed.coil[ei].freq, g_unipolar[ei]));
        }
        len = Coil_AckMetin(ack_msg, sizeof(ack_msg), len, "\r\n");
        /* DENETIM 2026-08-04: snprintf donus degeri kontrol EDILMIYORDU. Negatif donus
         * (uint16_t)(-1) = 65535 olur ve 256 baytlik .bss tamponunun ~64 KB otesi hattan
         * disari yazilirdi; kesilme (len >= sizeof) durumunda da tampon-disi okuma olurdu.
         * Coil_SendNack bu iki durumu zaten dogru koruyor — ayni koruma buraya da. */
        if (len < 0) {
          len = 0;
        }
        if (len >= (int)sizeof(ack_msg)) {
          len = (int)sizeof(ack_msg) - 1;
        }
        Tx_Kuyrukla(TX_ACK, len);
        Tx_Pompala();
        }

        HAL_GPIO_TogglePin(GPIOB, GPIO_PIN_0);
      }
    }

    /* Süre (Duration) Kontrolü */
    if (g_pwm_started) {
      uint8_t duration_stopped = 0;

      for (uint32_t i = 0U; i < NUM_COILS; i++) {
        uint32_t dur_min = g_active.coil[i].dur_min;
        uint32_t start_ms = g_start_ms[i];

        if (dur_min > 0 && start_ms > 0 && g_active.coil[i].duty > 0.0f) {
          /* ⚠️ 1-G YENİ BULGU (ana döngü koşum takımıyla ölçüldü): `current_time` tur BAŞINDA alınır; aynı turda işlenen
           * paket bobini başlatınca TIM1 ISR'ı `g_start_ms[i] = HAL_GetTick()`'i TAZE yazar. Arada SysTick ilerlediyse
           * `start_ms = current_time + 1` olur ve İŞARETSİZ fark 4 294 967 295 → "süre doldu": bobin başlar başlamaz
           * DURDURULUYOR, `STM_STOPPED` basılıyordu (30 başlatmanın 13'ünde, bobin 0,18 ms açık; sonraki keep-alive
           * yeniden başlatıyordu). İŞARETLİ fark: başlangıç bu turun "geleceğindeyse" geçen süre negatiftir = dolmadı.
           * HAL_GetTick 49,7 günde sarar — işaretli fark sarmada da doğrudur (hedef < 2^31, bkz. _Static_assert). */
          const int32_t elapsed_ms = (int32_t)(current_time - start_ms);
          const int32_t target_ms = (int32_t)(dur_min * 60000U); // dakika to milisaniye

          if (elapsed_ms >= target_ms) {
            /* Süre doldu, bu bobini durdur */
            __disable_irq();
            g_shadow.coil[i].duty = 0.0f;
            g_shadow.pending = 1;
            g_start_ms[i] = 0;
            __enable_irq();
            duration_stopped = 1;
          }
        }
      }

      if (duration_stopped) {
        /* D1.106: TX meşgulken HAL_BUSY'de sessizce DÜŞÜYORDU → yuva (öncelikli). */
        Tx_Metin(TX_DURDU, "-> STM_STOPPED: Sure(ler) doldu, bobinler kapatildi.\r\n");
        Tx_Pompala();
      }
    }

    /* Watchdog Koruması (Ölü Adam Devresi) - Sadece en az bir bobin aktifse
     * kontrol et */
    uint8_t any_coil_active = 0;
    for (uint32_t i = 0U; i < NUM_COILS; i++) {
      if (g_active.coil[i].duty > 0.0f) {
        any_coil_active = 1;
        break;
      }
    }
    if (any_coil_active && (current_time - last_communication_ms > 1500)) {
      __disable_irq();
      for (uint32_t i = 0U; i < NUM_COILS; i++) {
        g_shadow.coil[i].duty = 0.0f;
      }
      g_shadow.pending = 1;
      __enable_irq();

      last_communication_ms = current_time;

      /* D1.106: TX meşgulken HAL_BUSY'de sessizce DÜŞÜYORDU (ölçüldü) → EN öncelikli yuva. Bobinler yukarıda
       * zaten 0'landı; satır yalnız bildirimdir (backend onu kritik olaya çevirir). */
      Tx_Metin(TX_WDT, "-> STM_ERR: Watchdog Timeout! Baglanti koptu, bobinler 0'landi.\r\n");
      Tx_Pompala();
    }
  }
}

/* ============================================================================
 * DDS TIMER BAŞLATMA — TIM1 yalnızca 50 kHz kesme kaynağı
 * ----------------------------------------------------------------------------
 * Önceki mimaride (v1.x) TIM1 ve TIM8 PWM kanalları kullanılıyordu.
 * TIM1'in tüm kanalları aynı CNT sayacını paylaştığı için bağımsız faz
 * kaydırması MÜMKÜN DEĞİLDİ.
 *
 * Yeni mimaride (v2.0 DDS):
 *   - TIM1 yalnızca 50kHz kesme üretir (PWM kanalı KULLANILMAZ)
 *   - TIM8 tamamen kaldırıldı
 *   - Her bobin için bağımsız yazılımsal DDS sayacı kullanılır
 *   - GPIO pinleri doğrudan BSRR ile sürülür
 *   - Dead time: yapısal boşluk (DDS_BIPOLAR_GAP_TICKS) + NOP break-before-make
 *
 * Timer hesabı:
 *   168 MHz / (167+1) / (19+1) = 50 kHz (20 µs periyot)
 * ============================================================================
 */
static void Coil_TimInit(void) {
  __HAL_RCC_TIM1_CLK_ENABLE();

  /* TIM1: Base timer olarak yapılandır (PWM kanalı YOK) */
  htim1.Instance = TIM1;
  htim1.Init.Prescaler = DDS_TIMER_PSC;
  htim1.Init.CounterMode = TIM_COUNTERMODE_UP;
  htim1.Init.Period = DDS_TIMER_ARR;
  htim1.Init.ClockDivision = TIM_CLOCKDIVISION_DIV1;
  htim1.Init.RepetitionCounter = 0U;
  htim1.Init.AutoReloadPreload = TIM_AUTORELOAD_PRELOAD_ENABLE;
  if (HAL_TIM_Base_Init(&htim1) != HAL_OK) {
    Error_Handler();
  }

  /* NVIC: En yüksek öncelik — 50kHz ISR jitter'ı minimize et */
  HAL_NVIC_SetPriority(TIM1_UP_TIM10_IRQn, 0, 0);
  HAL_NVIC_EnableIRQ(TIM1_UP_TIM10_IRQn);

  /* Timer'ı hemen başlat.
   * g_pwm_started=0 iken ISR sadece DDS sayacını artırır,
   * GPIO çıkışı üretmez. Bu sayede ilk UART paketi geldiğinde
   * faz sayacı zaten çalışıyor olur ve geçiş sorunsuz olur. */
  HAL_TIM_Base_Start_IT(&htim1);
}

/* ============================================================================
 * PWM ÇIKIŞLARINI BAŞLAT
 * ============================================================================
 * İlk UART paketi geldiğinde çağrılır. Tüm bobin GPIO'larını güvenli
 * LOW durumuna alır. g_pwm_started bayrağı main() içinde set edilir.
 * ============================================================================
 */
static void Coil_StartPwmOutputs(void) {
  /* Tüm çıkışları güvenli LOW durumuna al */
  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    coil_gpio[i].portA->BSRR = (uint32_t)coil_gpio[i].pinA << 16U;
    coil_gpio[i].portB->BSRR = (uint32_t)coil_gpio[i].pinB << 16U;
  }
  /* g_pwm_started = 1 → main() tarafından bu fonksiyondan hemen sonra yapılır
   */
}

/* ============================================================================
 * DDS 50 kHz KESME CALLBACK'İ  ←  TIM1 Update ISR
 * ============================================================================
 *
 * HAL tarafından TIM1_UP_TIM10_IRQHandler → HAL_TIM_IRQHandler → bu callback
 * şeklinde çağrılır. Her 20 µs'de bir çalışır (50 kHz).
 *
 * İşlem akışı:
 *   1. g_dds_tick sayacını artır (0 … 499, 100 Hz → 500 tick/periyot)
 *   2. Periyot başında (tick reset to 0):
 *      a. Shadow → Active parametre transferi
 *      b. Float → int32 tick dönüşümü (faz + duty)
 *      c. Duty slew rate limiter uygula
 *   3. Her tick'te (50 kHz):
 *      a. NUM_COILS bobinin faz-ofsetli bipolar dalga durumunu hesapla
 *      b. GPIO BSRR ile çıkışı atomik güncelle
 *
 * Simetrik bipolar dalga formu (HG-2, 2026-08-19), geçişlerde NOP gecikmesi ile:
 *
 *   adj = (tick - phase_offset) mod TICKS_PER_PERIOD
 *
 *   [0, duty)               → A=HIGH, B=LOW   (pozitif darbe)
 *   [yarım, yarım+duty)     → A=LOW,  B=HIGH  (negatif darbe — ayna)
 *   diğer tüm tick'ler      → A=LOW,  B=LOW   (GAP; net DC = 0)
 *
 * Not: dead-time iki katman — yapısal GAP (DDS_BIPOLAR_GAP_TICKS klempi) + açılış
 * geçişlerinde NOP break-before-make (süre ÖLÇÜLMEMİŞ).
 *
 * CPU yükü: ~120 cycle / 3360 available = ~%3.6
 *   ⚠️ Bu rakam KARARLI-DURUM (her tick koşan) yolu içindir: tick/slew/BSRR bloğu.
 *   `g_shadow.pending` uygulanan blok (tpp + duty-tick + faz-tick + ref_ms hizalaması, bobin
 *   başına float bölme) BUNA DAHİL DEĞİLDİR ve belirgin biçimde daha ağırdır — ama YALNIZCA
 *   yeni bir parametre seti geldiğinde (host 2 Hz keep-alive) koşar, 50 kHz'de değil.
 *   Ölçülmemiştir; DDS zamanlaması şüpheli olursa önce burası ölçülmeli.
 * ============================================================================
 */
void HAL_TIM_PeriodElapsedCallback(TIM_HandleTypeDef *htim) {
  /* Yalnızca TIM1 için işlem yap */
  if (htim->Instance != TIM1) {
    return;
  }

  /* ---- Ortak Shadow → Active Transfer ---- */
  if (g_shadow.pending) {
    memcpy((void *)&g_active, (const void *)&g_shadow, sizeof(CoilParamSet_t));
    g_active.pending = 0;
    ((volatile CoilParamSet_t *)&g_shadow)->pending = 0;

    /* Float'tan tick'e dönüşüm */
    for (uint32_t i = 0U; i < NUM_COILS; i++) {
      float f = g_active.coil[i].freq;
      if (f < FREQ_MIN)
        f = FREQ_MIN;
      if (f > FREQ_MAX)
        f = FREQ_MAX;
      /* [FIX-1c] ⚠️ DENETİM 2026-08-17 — BAYAT DUTY TICK'İ (frekans ARTIŞI).
       *
       * `g_duty_ticks[i]` bir TICK SAYISIdır ve yalnız `g_tpp[i]`ye göre anlam taşır. Eskiden
       * `g_tpp[i]` burada güncellenirken fiili duty tick'i ESKİ periyodun ölçeğinde bırakılıyor,
       * `tpp-1` güvenlik klempi ise YALNIZ aşağıdaki `if (period_reset)` bloğunda uygulanıyordu.
       * Frekans ARTTIĞINDA (tpp küçülür) iki sonuç doğuyordu:
       *   (a) bayat `g_duty_ticks >= yeni tpp` → `state = (adj < duty)` her tick'te 1 → IN_A
       *       sürekli HIGH: 1 Hz %50 → 2 Hz geçişinde ~1000 ms KESİNTİSİZ tek-polarite sürüş
       *       (meşru zarf 250-500 ms). ESP'lere giden `ref_ms` hizalaması tick'i periyot
       *       ORTASINDAN başlattığı için klemp bir sonraki periyot başına kadar devreye girmiyordu.
       *   (b) ilk `period_reset`'te klemp duty'yi `tpp-1` (=%99,8) yapıyor → bobin, operatörün
       *       İSTEMEDİĞİ bir duty ile sürülüyor ve aşağı-slew ile 15-19 periyotta iniyor.
       * Yani hekimin girdiği parametreye SADAKAT kayboluyordu.
       *
       * Düzeltme, bu dosyanın [FIX-1b] notundaki ilkeyle aynı: tpp, duty-tick, faz-tick ve
       * dds-tick'in HEPSİ aynı parametre setinden, TEK kritik bölgede türetilir — ayrışma
       * imkânsız. `g_duty_ticks` o ailenin yeniden ölçeklenmeyen tek üyesiydi.
       *
       * ⚠️ Enerjiyi ARTIRAN yönün slew ile sınırlanması (inrush/EMI) DEĞİŞMEDİ: burada yalnız
       * mevcut ORAN korunur, hedefe yaklaşma yine `period_reset` içindeki slew ile olur.
       * ⚠️ TEZGÂHTA DOĞRULANMADI (denetim ortamında donanım yok). Kilit:
       * `firmware/tests/test_firmware_frekans_artisi_duty.py` (ISR modeli + yapısal kapı). */
      const uint32_t eski_tpp = g_tpp[i];
      g_tpp[i] = (uint32_t)(50000.0f / f);
      if ((eski_tpp > 0U) && (g_tpp[i] != eski_tpp) && (g_duty_ticks[i] > 0)) {
        /* Oranı koru: duty_ticks / tpp sabit kalsın. */
        g_duty_ticks[i] =
            (int32_t)(((float)g_duty_ticks[i] / (float)eski_tpp) * (float)g_tpp[i]);
      }
      /* Güvenlik klempini ANINDA uygula — `period_reset`'i BEKLEMEDEN (etki (a) tam buradaydı).
       * HG-2: tavan artık YARIM-periyot − boşluk (simetrik bipolar: A ve B pencereleri yarıma
       * sığmalı, aralarında DDS_BIPOLAR_GAP_TICKS LOW kalmalı). Eski tavan (tpp−1) tam-periyoda
       * izin veriyordu — o sözleşme kalktı. */
      {
        /* ⚠️ KİP BOBİN BAŞINA: tek-bacakta tavan tam-periyot − 1 (B hiç HIGH olmaz →
         * çakışma yok); bipolarda YARIM-periyot − boşluk (A ve B pencereleri çakışmasın).
         * Bu satır çıkış aşamasıyla AYNI `g_unipolar[i]`yi okumalı — bkz. dizinin notu. */
        int32_t max_d_now = g_unipolar[i] ? ((int32_t)g_tpp[i] - 1)
                                          : ((int32_t)(g_tpp[i] / 2U) - DDS_BIPOLAR_GAP_TICKS);
        if (max_d_now < 1)
          max_d_now = 1; /* uç frekans (tpp<6): boşluk NOP dead-time'a düşer, bkz. sabitin notu */
        if (g_duty_ticks[i] > max_d_now)
          g_duty_ticks[i] = max_d_now;
        if (g_duty_ticks[i] < 0)
          g_duty_ticks[i] = 0;
      }

      float tpp_f = (float)g_tpp[i];

      /* Duty → tick */
      float d = g_active.coil[i].duty;
      if (d < DUTY_MIN)
        d = DUTY_MIN;
      g_target_duty_ticks[i] = (int32_t)(d * tpp_f);

      /* Slew adımını periyoda ölçekle → ramp SÜRESİ frekanstan bağımsız (bkz. g_slew_ticks). */
      {
        float slew_f = tpp_f / (f * DDS_SLEW_FULLSCALE_S);
        int32_t slew_i = (int32_t)slew_f;
        if (slew_i < 1)
          slew_i = 1; /* en az 1 tick/periyot (çok yüksek frekansta tpp küçülür) */
        g_slew_ticks[i] = slew_i;
      }

      /* Faz → tick */
      float p = g_active.coil[i].phase;
      if (p < PHASE_DEG_MIN)
        p = PHASE_DEG_MIN;
      if (p > PHASE_DEG_MAX)
        p = PHASE_DEG_MAX;
      g_phase_ticks[i] = (int32_t)((p / 360.0f) * tpp_f);

      /* [FIX-1b] HW_SYNC faz hizalaması — ⚠️ DENETİM 2026-08-04 (#65): BURAYA TAŞINDI.
       * Eskiden main() döngüsünde, paket ayrıştırılır ayrıştırılmaz `g_dds_tick[i]`
       * yazılıyordu; ama `g_tpp[i]` YALNIZCA burada (pending uygulanınca) güncelleniyor.
       * Arada 50 kHz'lik ISR çalışırsa tick YENİ frekansa göre, tpp ise HÂLÂ ESKİ frekansa
       * göredir. Örnek: bobin 25 kHz'de (tpp=2) iken 1 Hz komutu gelir (yeni tpp=50000);
       * main new_tick=30000 yazar, ISR `30001 >= 2` görüp tick'i 0'lar → HİZALAMA KAYBOLUR
       * ve üstelik `period_reset` tetiklenip ESP slave'lerine SAHTE bir PB1 sync darbesi gider.
       * Artık tpp, duty-tick, faz-tick ve dds-tick'in HEPSİ aynı parametre setinden, tek
       * kritik bölgede türetiliyor — ayrışma imkânsız. (Formül main'de kopyalanmış olduğu için
       * daha önce zaten bir kez sürüklenmişti: main tamsayı, ISR float bölme yapıyordu.) */
      if (g_active.ref_ms_valid) {
        uint32_t period_ms = (uint32_t)(1000.0f / f);
        if (period_ms == 0U)
          period_ms = 1U; /* >1 kHz: ms çözünürlüklü senkron etkisiz — protokolün doğal sınırı */
        uint32_t tpp_u = g_tpp[i];
        if (tpp_u == 0U)
          tpp_u = 1U;
        uint32_t new_tick =
            (((uint32_t)g_active.ref_ms % period_ms) * tpp_u) / period_ms;
        if (new_tick >= tpp_u)
          new_tick = tpp_u - 1U;
        g_dds_tick[i] = new_tick;
      }

      /* Süre takibi resetlemesi (yeni komut geldiğinde)
       *
       * ⚠️ DENETİM 2026-08-04 (#69) — BU SAYAÇ TEK BAŞINA BİR GÜVENLİK SINIRI DEĞİLDİR.
       *
       * DİKKAT (aynı denetimde düzeltilen yanlış anlatım): keep-alive sayacı HER SEFERİNDE
       * sıfırlamaz. Bobin çalışırken `g_start_ms[i]` sıfır DEĞİLDİR, dolayısıyla gelen keep-alive
       * paketleri sayaca DOKUNMAZ — süre normal işler ve dolduğunda auto-stop bobini kapatır.
       * Sorun ONDAN SONRA başlar: auto-stop `g_start_ms[i]`'yi 0'lar; host ise ÖLÜ-ADAM
       * watchdog'u (1500 ms) yüzünden AYNI paketi (duty>0) 2 Hz göndermeye DEVAM ETMEK
       * zorundadır → bir sonraki paket "kapalıyken açıldı" sayılıp süreyi BAŞTAN başlatır.
       * Net sonuç: sınır tedaviyi SONLANDIRMAZ, süre-dolar/yeniden-başlar DÖNGÜSÜNE sokar.
       *
       * Enerjilemeyi gerçekten sınırlayan TEK mekanizma host tarafındadır:
       * controllers/hardware_controller.py → `_coil_deadline` (bobin-başı monotonic deadline).
       * ORASI SİLİNİRSE bobin SÜRESİZ enerjili kalır — firmware "süre sınırı var" görüntüsü
       * verdiği için bu sessizce fark edilmez. Koruma: backend/server/tests/test_stm32_source_parity.py
       * (`test_host_tarafi_sure_deadlineI_hala_uygulaniyor`).
       *
       * Neden burada düzeltilmedi: firmware'in keep-alive tazelemesini "yeni tedavi"den ayırt
       * edebilmesi için sabit-boy pakete sıra-numarası/başlat-bayrağı eklemek gerekir
       * (firmware + backend + simülatör üçünü birden değiştiren protokol değişikliği).
       * "Süre doldu" mandalı alternatifi ise hekimin aynı parametrelerle YENİDEN başlat
       * demesini sessizce etkisiz kılabilirdi — klinik bir cihazda kötü bir başarısızlık biçimi.
       */
      if (g_active.coil[i].duty > 0.0f) {
        if (g_start_ms[i] == 0) {
          g_start_ms[i] =
              HAL_GetTick(); // Eğer kapalıyken yeni açıldıysa süreyi başlat
        }
      } else {
        g_start_ms[i] = 0;
      }
    }

    /* ⚠️ ref_ms hizalaması TEK ATIŞLIKTIR — `pending` gibi TÜKETİLİR.
     *
     * DENETİM 2026-08-04 (#65 REGRESYON DÜZELTMESİ): hizalama main() döngüsünden buraya
     * taşınınca `ref_ms_valid` hiçbir yerde temizlenmiyordu. Ama `pending=1` yalnız yeni bir
     * PAKET geldiğinde değil, ŞU İKİ YERDE DAHA yazılıyor:
     *   • süre auto-stop  (bobinin dur_min'i doldu → duty=0)
     *   • ölü-adam watchdog (1500 ms sessizlik → tüm duty=0)
     * Bu yollar `ref_ms_valid`'e DOKUNMAZ; bayrak son gerçek paketten 1 olarak kalırdı. Sonuç:
     * bir bobinin süresi dolduğu anda ISR, BAYAT bir `ref_ms` ile HÂLÂ ÇALIŞAN tüm bobinlerin
     * `g_dds_tick`'ini yeniden konumlandırır → tedavi ortasında FAZ SIÇRAMASI ve olası sahte/
     * kayıp PB1 sync darbesi. Çok-bobinli faz senkronu bu cihazın temel işlevi olduğundan bu
     * gerçek bir kusurdur. (Eski kodda yoktu: hizalama yalnız paket ayrıştırıldıktan hemen
     * sonra, main() içinde çalışıyordu.)
     * Bayrağı `pending` ile AYNI şekilde hem gölgede hem aktifte sıfırlıyoruz → hizalama
     * yalnızca onu taşıyan paketin uygulandığı anda, TAM BİR KEZ olur. */
    g_active.ref_ms_valid = 0U;
    ((volatile CoilParamSet_t *)&g_shadow)->ref_ms_valid = 0U;
  }

  /* ---- Bobin bazlı tick, period ve slew rate limiter ---- */
  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    uint32_t tick = g_dds_tick[i] + 1U;
    uint8_t period_reset = 0;
    uint32_t tpp = g_tpp[i];

    if (tick >= tpp) {
      tick = 0U;
      period_reset = 1;
    }
    g_dds_tick[i] = tick;

    if (period_reset) {
      /* Master Sync Pulse sadece Bobin 1 (Referans) için üretilir.
       * DENETIM 2026-08-04: PB1'i HIGH yapan bu blok `g_pwm_started`'dan BAGIMSIZ calisiyordu,
       * ama darbeyi LOW'a cekecek geri sayim asagidaki `if (!g_pwm_started) return;`in
       * ARDINDA yer aliyor. Sonuc: acilistan ILK UART komutuna kadar PB1 KALICI HIGH kaliyor
       * (ESP slave'leri RISING kenar goremez) ve ilk paket geldiginde bayat sayac rastgele bir
       * tick'te esi olmayan bir DUSEN kenar uretiyordu. PWM baslamadan darbe URETME. */
      /* HG-3 tamamlayıcısı (2026-08-19): PB1 yalnız Bobin 1 GERÇEKTEN sürülürken darbelenir.
       * Eskiden g_pwm_started yeterliydi → boştaki referans bobin (duty=0, varsayılan 100 Hz)
       * ESP'lere ANLAMSIZ 100 Hz senkron darbesi basıyordu; düşük frekanslı bir ESP bobini bu
       * darbelere kilitlenip DC-yapışma rejimine (S3 latch'i tetiklenene dek ~8 darbe DC) girebilirdi.
       * duty=0'da darbe YOK → S3 serbest koşar (toleranslı kilit zaten darbesizliği tolere eder).
       * Kapı HEDEF değeri okur (review düzeltmesi): g_duty_ticks slew'li/bayat olabilir —
       * hedefle kapılamak ilk-darbe gecikmesini, stop'taki kuyruk darbesini ve rescale-sıfır
       * köşesini birden kapatır (STOP-anında-kes yolu da aynı kaynağa güvenir). */
      if (i == 0 && g_pwm_started && (g_target_duty_ticks[0] > 0)) {
        GPIOB->BSRR = (uint32_t)GPIO_PIN_1; /* PB1 = HIGH */
        g_sync_pulse_countdown = DDS_SYNC_PULSE_TICKS;
      }

      /* Slew rate limiter.
       *
       * DENETİM P0 — DURDURMA RAMPAYA TABİ DEĞİLDİR: hedef 0 ise (acil durdurma, süre-bitişi,
       * ölü-adam watchdog'u, STM_NACK sonrası sıfır-duty paketi) çıkışı ANINDA kes. Eskiden
       * bu yol da rampadan geçiyordu ve 1 Hz'de bobin ~16.7 dk enerjili kalıyordu. Enerjiyi
       * ARTIRAN yön hâlâ sınırlıdır (inrush/EMI koruması) ama artık frekanstan bağımsız süreyle.
       */
      if (g_target_duty_ticks[i] <= 0) {
        g_duty_ticks[i] = 0;
      } else {
        const int32_t slew = g_slew_ticks[i];
        int32_t err = g_target_duty_ticks[i] - g_duty_ticks[i];
        if (err > slew)
          err = slew;
        if (err < -slew)
          err = -slew;
        g_duty_ticks[i] += err;
        if (g_duty_ticks[i] < 0)
          g_duty_ticks[i] = 0;
      }

      /* Duty güvenlik klempi — HG-2: tavan = yarım-periyot − boşluk (simetrik bipolar) */
      /* ⚠️ Klemp #1 ile AYNI kural, AYNI kaynak (`g_unipolar[i]`). */
      int32_t max_d = g_unipolar[i] ? ((int32_t)tpp - 1)
                                    : ((int32_t)(tpp / 2U) - DDS_BIPOLAR_GAP_TICKS);
      if (max_d < 1)
        max_d = 1; /* uç frekans: NOP dead-time devrede (bkz. DDS_BIPOLAR_GAP_TICKS notu) */
      if (g_duty_ticks[i] > max_d)
        g_duty_ticks[i] = max_d;
    }
  }

  /* ---- PWM başlatılmadıysa GPIO'ya dokunma ---- */
  if (!g_pwm_started) {
    return;
  }

  /* ---- SYNC PULSE Geri Sayım: PB1'i zamanında LOW yap ---- */
  if (g_sync_pulse_countdown > 0U) {
    g_sync_pulse_countdown--;
    if (g_sync_pulse_countdown == 0U) {
      GPIOB->BSRR = (uint32_t)GPIO_PIN_1 << 16U; /* PB1 = LOW (atomik) */
    }
  }

  /* ---- NUM_COILS bobin için SİMETRİK BİPOLAR GPIO çıkışı üret (HG-2, 2026-08-19) ----
   * A darbesi [0,duty) · B darbesi [yarım, yarım+duty) · aralarda İKİSİ DE LOW.
   * Dead-time iki katman: yapısal boşluk (DDS_BIPOLAR_GAP_TICKS klempi) + her
   * açılış geçişinde NOP break-before-make (DDS_DEADTIME_NOP_ITERS). */

  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    /* DENETİM P0 — STOP PERİYOT SONUNU BEKLEMEZ: g_duty_ticks yalnızca periyot başında
     * (period_reset) güncellenir. Düşük frekansta periyot uzundur (1 Hz → 1 s), dolayısıyla
     * yalnız slew'e bakmak durdurmayı bir periyot kadar geciktirirdi. Hedef sıfırlanmışsa
     * (acil durdurma / süre-bitişi / ölü-adam watchdog'u) çıkışı BU tick'te kes: gecikme
     * periyottan bağımsız olarak en fazla bir ISR tick'i = 20 µs. */
    const int32_t duty = (g_target_duty_ticks[i] <= 0) ? 0 : g_duty_ticks[i];
    const int32_t tpp = (int32_t)g_tpp[i];
    const int32_t itick = (int32_t)g_dds_tick[i];

    /* Duty sıfırsa her iki çıkışı da LOW yap ve boşa al */
    if (duty <= 0) {
      if (g_prev_state[i] != 2U) {
        coil_gpio[i].portA->BSRR = (uint32_t)coil_gpio[i].pinA << 16U;
        coil_gpio[i].portB->BSRR = (uint32_t)coil_gpio[i].pinB << 16U;
        g_prev_state[i] = 2U; // 2 = IDLE (Kapalı)
      }
      if (g_kapali_tick[i] < 255U) {
        g_kapali_tick[i]++; /* İG-8.28: IDLE de kapalı süredir (boşluk sayılır) */
      }
      continue;
    }

    /* Faz ofsetli tick hesapla */
    int32_t adj = itick - g_phase_ticks[i];
    if (adj < 0)
      adj += tpp;

    /* ⚠️ HG-2 DALGA SÖZLEŞMESİ (2026-08-19): SİMETRİK BİPOLAR — ESP S3/8266 ile AYNI anlam.
     * ESKİ sözleşme `state = (adj < duty) ? A : B` idi: bir bacak HEP enerjili → net ortalama
     * V·(2·duty−1); duty≠%50'de bobinden sürekli tek yönlü DC akıyordu (denetim HG-2: aynı duty
     * üç bobin ailesinde FARKLI dalga + STM'de sınırsız DC ısınması, termal kesme de yok).
     * YENİ sözleşme: A=[0,duty) · B=[yarım, yarım+duty) · diğer tüm tick'lerde İKİSİ DE LOW
     * → her duty'de net DC = 0; duty artık S3/8266'daki gibi yarım-periyot doluluk oranıdır.
     * duty ≤ yarım − DDS_BIPOLAR_GAP_TICKS klempi yukarıda → pencereler yapısal olarak çakışmaz.
     * ⚠️ TEZGÂH ZORUNLU: aynı sayısal duty'de teslim edilen enerji/alan ESKİ dalgadan FARKLIDIR
     * (doz yeniden kalibre edilmeli — skop + alan probu; bkz. DONANIM-UYUM-ANALIZI-2026-08-19). */
    uint8_t state;
    if (g_unipolar[i]) {
      /* TEK-BACAK DÜZ SÜRÜŞ: yalnız bir bacak darbelenir [0,duty), kalan periyot LOW;
       * öteki bacak hiç HIGH olmaz. Varsayılan bacak IN_A (durum 1); polarite maskesi
       * (aşağıda, iki kipte ortak) onu IN_B'ye çevirebilir — ama maske 0x00 (sahip kararı
       * 2026-09-10), darbe DAİMA IN_A'dan çıkar.
       * ⚠️ Bobin 6-7 sürücüsü TEK YÖNLÜ → bu bobinler bipolar SÜRÜLEMEZ. */
      state = (adj < duty) ? 1U : 3U;
    } else {
      /* SİMETRİK BİPOLAR: A=[0,duty) · B=[yarım, yarım+duty) · kalan tick'lerde İKİSİ DE LOW
       * → net DC = 0. Alan `−B → +B` salınır: kenar başına ΔB iki katı, periyot başına 4 kenar.
       * ⚠️ dB/dt AMACININ ASIL KAZANCI BURADA (sahip 2026-09-11). */
      const int32_t yarim = tpp / 2;
      if (adj < duty) {
        state = 1U; /* A darbesi (pozitif yarım) */
      } else if ((adj >= yarim) && (adj < (yarim + duty))) {
        state = 0U; /* B darbesi (negatif yarım — ayna) */
      } else {
        state = 3U; /* boşluk: İKİSİ DE LOW (3 = GAP; 2 = IDLE ile karışmasın) */
      }
    }

    /* POLARİTE TERSLEME — İKİ KİPTE ORTAK (pemf_surus.h PEMF_BOBIN_TERS_MASKESI, tezgâh ölçümü
     * 2026-09-08: bobin 1 ve 2 sargısı diğerlerine ters). Seçili bobinde A↔B rolleri yer değiştirir:
     * bipolarda dalga aynalanır (faz 180° eşdeğeri, dead-time aynen korunur), unipolarda darbe
     * IN_B'den çıkar ve IN_A kalıcı LOW kalır. Boşluk (3) ve IDLE (2) etkilenmez. */
    if ((state < 2U) && (((PEMF_BOBIN_TERS_MASKESI >> i) & 1U) != 0U)) {
      state ^= 1U;
    }

    /* ⚠️ İG-8.28 (1-G) — KÖPRÜ BOŞLUĞU SÜREKSİZLİKTE DE KORUNUR. Kararlı durumda A ve B pencereleri arasında yapısal
     * boşluk (klemp: duty ≤ yarım − DDS_BIPOLAR_GAP_TICKS) vardır; ama gölge parametre seti periyot ORTASINDA uygulanınca
     * (faz → `g_phase_ticks`, `ref_ms` hizalaması → `g_dds_tick`, frekans → `g_tpp`) `adj` sıçrar ve durum A→B (ya da
     * B→A) TEK tick'te geçebiliyordu: aşağıdaki "önce karşı bacağı kapat + NOP" çakışmayı önler ama karşı bacağın DÜŞÜŞÜ
     * ile bu bacağın YÜKSELİŞİ aynı tick'e iniyordu (ölçüldü, ana makine takımı: 2000 rastgele denemede 817 ihlal,
     * boşluk 0). Kural: bir bacak, KARŞI bacak en az DDS_BIPOLAR_GAP_TICKS tick kapalı kalmadan AÇILMAZ — o tick'ler
     * İKİSİ DE LOW (3) beklenir. YALNIZ AÇILIŞI geciktirir (en çok GAP tick = 40 µs, yalnız süreksizlikte); kapatmayı ve
     * STOP'u ASLA geciktirmez (IDLE yolu yukarıda döner). Kararlı-durum dalgası değişmez (boşluk = kararlı dalganınki).
     * Tek-bacak bobinde hep aynı bacak açılır → etkisiz. Karşı bacak bir önceki tick'te hâlâ açıksa sayaç 0'dır (aynı
     * tick'te A↔B de bu kuralla kapanır; `PEMF_ForceAllCoilOutputsLow` sayaca dokunmaz → onun ardından da boşluk
     * beklenir). ⚠️ TEZGÂH: gerçek kenar aralığı osiloskopla (Oturum 13).
     * ⚠️ 1G-YB2 (1-G): istenen boşluk = min(GAP, yarım − 1) — kararlı dalganın KENDİ boşluğu. tpp < 6'da (f > 8,33 kHz)
     * klemp `max_d < 1 → 1` olduğundan o boşluk GAP'ten küçüktür (orada tek katman NOP dead-time'dır, bkz.
     * DDS_BIPOLAR_GAP_TICKS notu); kural her tpp'de GAP isteyince B bacağı HİÇ açılmıyordu (ölçüldü: 10 kHz %50'de B
     * darbesi 3000 → 0; sürüş tek bacağa düşüyor, ACK `K=` bipolar diyordu). tpp ≥ 6'da istenen = GAP (değişmedi). */
    if (state < 2U) {
      const uint8_t bacak = (state == 1U) ? 1U : 2U; /* 1 = IN_A, 2 = IN_B (fiziksel, terslemeden SONRA) */
      const int32_t yarim_tick = tpp / 2;
      const int32_t istenen_bosluk = (yarim_tick > (int32_t)DDS_BIPOLAR_GAP_TICKS)
                                         ? (int32_t)DDS_BIPOLAR_GAP_TICKS
                                         : ((yarim_tick > 0) ? (yarim_tick - 1) : 0);
      if ((g_son_acik_bacak[i] != 0U) && (g_son_acik_bacak[i] != bacak) &&
          ((int32_t)g_kapali_tick[i] < istenen_bosluk)) {
        state = 3U;
      }
    }

    if (state != g_prev_state[i]) {
      if (state == 1U) {
        /* A açılıyor: ÖNCE B'yi kapat (savunma), dead-time bekle, SONRA A'yı aç */
        coil_gpio[i].portB->BSRR = (uint32_t)coil_gpio[i].pinB << 16U;
        for (volatile uint32_t d = 0; d < DDS_DEADTIME_NOP_ITERS; d++) {
          __asm volatile("nop");
        } /* süre ÖLÇÜLMEMİŞ — bkz. DDS_DEADTIME_NOP_ITERS */
        coil_gpio[i].portA->BSRR = (uint32_t)coil_gpio[i].pinA;
      } else if (state == 0U) {
        /* B açılıyor: ÖNCE A'yı kapat (savunma), dead-time bekle, SONRA B'yi aç */
        coil_gpio[i].portA->BSRR = (uint32_t)coil_gpio[i].pinA << 16U;
        for (volatile uint32_t d = 0; d < DDS_DEADTIME_NOP_ITERS; d++) {
          __asm volatile("nop");
        } /* süre ÖLÇÜLMEMİŞ — bkz. DDS_DEADTIME_NOP_ITERS */
        coil_gpio[i].portB->BSRR = (uint32_t)coil_gpio[i].pinB;
      } else {
        /* Boşluğa geçiş: iki bacağı da kapat — kapatma yönü, dead-time gerektirmez */
        coil_gpio[i].portA->BSRR = (uint32_t)coil_gpio[i].pinA << 16U;
        coil_gpio[i].portB->BSRR = (uint32_t)coil_gpio[i].pinB << 16U;
      }
      g_prev_state[i] = state;
    }
    /* İG-8.28: açık bacağı ve kapalı geçen tick'i izle (yukarıdaki açılış kuralının girdisi). */
    if (state < 2U) {
      g_son_acik_bacak[i] = (state == 1U) ? 1U : 2U;
      g_kapali_tick[i] = 0U;
    } else if (g_kapali_tick[i] < 255U) {
      g_kapali_tick[i]++;
    }
  }
}

/* ============================================================================
 * UART BAŞLATMA
 * ----------------------------------------------------------------------------
 * USART3 @ 115200 baud, 8N1, TX=PD8, RX=PD9 (STM32F429ZI Nucleo-144 ST-Link
 * VCP)
 *
 * ÖNEMLİ: Nucleo-F429ZI üzerindeki ST-Link VCP (USB-UART köprüsü) varsayılan
 * olarak USART3 (PD8/PD9) üzerine yönlendirilir. LattePanda USB kablo ile
 * doğrudan COM10 (ST-Link VCP) üzerinden haberleşmek için USART3
 * kullanılmalıdır. Harici USB-UART adaptörü GEREKMİYOR.
 * ============================================================================
 */
static void Coil_UartInit(void) {
  __HAL_RCC_USART3_CLK_ENABLE();

  huart3.Instance = USART3;
  huart3.Init.BaudRate = 115200U;
  huart3.Init.WordLength = UART_WORDLENGTH_8B;
  huart3.Init.StopBits = UART_STOPBITS_1;
  huart3.Init.Parity = UART_PARITY_NONE;
  huart3.Init.Mode = UART_MODE_TX_RX;
  huart3.Init.HwFlowCtl = UART_HWCONTROL_NONE;
  huart3.Init.OverSampling = UART_OVERSAMPLING_16;

  if (HAL_UART_Init(&huart3) != HAL_OK) {
    Error_Handler();
  }

  /* ✅ NVIC AYARLARI:
   * Kesmeler aktif edilmeden UART Rx kesmesi düşmez. */
  HAL_NVIC_SetPriority(USART3_IRQn, 1, 0);
  HAL_NVIC_EnableIRQ(USART3_IRQn);
}

/* ============================================================================
 * UART ALIM BAŞLAT
 * ============================================================================
 */
static void Coil_UartStartReceive(void) {
  HAL_UART_Receive_IT(&huart3, (uint8_t *)&g_rxByte, 1U);
}

/* ============================================================================
 * UART RX TAMAMLANDI CALLBACK (ISR)
 * ----------------------------------------------------------------------------
 * Byte-by-byte interrupt tabanlı alım + durum makinesi.
 * Her byte geldiğinde HAL bu callback'i çağırır.
 *
 * Binary Protokol State Machine (BinaryCmdPacket_t — 121 byte, 7 bobin):
 *
 *  IDLE            ──[0xAA]──► RX_WAIT_HEADER2
 *  RX_WAIT_HEADER2 ──[0x55]──► RX_DATA        (paket başladı, rxLen=2)
 *  RX_WAIT_HEADER2 ──[0xAA]──► RX_WAIT_HEADER2 (yeniden hizalanma)
 *  RX_WAIT_HEADER2 ──[diğer]──► IDLE
 *  RX_DATA         ──[veri]──► RX_DATA         (BINARY_PKT_SIZE dolana kadar topla)
 *  RX_DATA         ──[121. byte]──► IDLE + g_pktReady=1
 *  IDLE ──[0xA5]──► RX_KIMLIK_1 ──[0x5A]──► _2 ──['I']──► _3 ──['D']──► IDLE + g_kimlik_istendi=1   (Y68)
 *  RX_KIMLIK_* ──[0xAA]──► RX_WAIT_HEADER2 (paket önceliği) · ──[diğer]──► IDLE
 *
 * Paket: [0xAA][0x55][5×float duty][5×float phase][5×float freq]
 *        [7×uint32 duration][uint16 ref_ms][uint8 kip][uint32 crc32] = 121 byte
 *
 * Overrun koruması:
 *   g_pktReady == 1 iken yeni paket gelirse atlanır (drop edilir).
 *   main() paketi işleyip bayrağı temizleyince bir sonraki kabul edilir.
 * ============================================================================
 */
void HAL_UART_RxCpltCallback(UART_HandleTypeDef *huart) {
  if (huart->Instance != USART3) {
    goto rearm;
  }

  uint8_t b = (uint8_t)g_rxByte;

  /* Bayt-arasi bosluk: yarim kalmis cerceveyi BIR SONRAKI pakete karistirma (bkz. RX_FRAME_GAP_MS).
   * (uint32 cikarma HAL_GetTick wrap'inde de dogru calisir.) */
  uint32_t now_ms = HAL_GetTick();
  if (g_rxState != RX_IDLE && (now_ms - g_rxLastByteMs) > RX_FRAME_GAP_MS) {
    g_rxState = RX_IDLE;
    g_rxLen = 0;
  }
  g_rxLastByteMs = now_ms;

  switch (g_rxState) {
  case RX_IDLE:
    if (b == 0xAA) {
      g_rxBuf[0] = b;
      g_rxLen = 1;
      g_rxState = RX_WAIT_HEADER2;
    } else if (b == KIMLIK_SORGU_B0) {
      g_rxState = RX_KIMLIK_1; /* Y68: kimlik sorgusu çerçevesi başlıyor olabilir */
    }
    break;

  /* Y68 (TD1): kimlik sorgusu 0xA5 0x5A 'I' 'D'. Eşleşmeyen bayt çerçeveyi bırakır; o bayt 0xAA ise paket başlangıcı
   * KAÇIRILMAZ (komut paketi önceliklidir). Bayt-arası boşluk kuralı (RX_FRAME_GAP_MS) bu durumlara da uygulanır. */
  case RX_KIMLIK_1:
  case RX_KIMLIK_2:
  case RX_KIMLIK_3: {
    const uint8_t beklenen = (g_rxState == RX_KIMLIK_1)   ? KIMLIK_SORGU_B1
                             : (g_rxState == RX_KIMLIK_2) ? KIMLIK_SORGU_B2
                                                          : KIMLIK_SORGU_B3;
    if (b == beklenen) {
      if (g_rxState == RX_KIMLIK_3) {
        g_kimlik_istendi = 1U;
        g_rxState = RX_IDLE;
      } else {
        g_rxState = (g_rxState == RX_KIMLIK_1) ? RX_KIMLIK_2 : RX_KIMLIK_3;
      }
    } else if (b == 0xAA) {
      g_rxBuf[0] = b;
      g_rxLen = 1;
      g_rxState = RX_WAIT_HEADER2;
    } else if (b == KIMLIK_SORGU_B0) {
      g_rxState = RX_KIMLIK_1;
    } else {
      g_rxState = RX_IDLE;
    }
    break;
  }

  case RX_WAIT_HEADER2:
    if (b == 0x55) {
      g_rxBuf[1] = b;
      g_rxLen = 2;
      g_rxState = RX_DATA;
    } else if (b == 0xAA) {
      // still wait for header 2
    } else {
      g_rxState = RX_IDLE;
    }
    break;

  case RX_DATA:
    g_rxBuf[g_rxLen++] = b;
    if (g_rxLen >= BINARY_PKT_SIZE) {
      if (!g_pktReady) {
        memcpy((void *)g_pktBuf, (const void *)g_rxBuf, BINARY_PKT_SIZE);
        g_pktReady = 1U;
      }
      g_rxState = RX_IDLE;
    }
    break;

  default:
    g_rxState = RX_IDLE;
    break;
  }

rearm:
  HAL_UART_Receive_IT(&huart3, (uint8_t *)&g_rxByte, 1U);
}

void HAL_UART_ErrorCallback(UART_HandleTypeDef *huart) {
  if (huart->Instance == USART3) {
    /* Eger framing, overrun vs gibi bir hata olursa kesmeyi sifirla ve tekrar
     * ac */
    __HAL_UART_CLEAR_OREFLAG(huart);
    __HAL_UART_CLEAR_NEFLAG(huart);
    __HAL_UART_CLEAR_FEFLAG(huart);
    HAL_UART_AbortReceive(huart);
    g_rxState = RX_IDLE;
    HAL_UART_Receive_IT(&huart3, (uint8_t *)&g_rxByte, 1U);
  }
}

/* custom_atof ve Coil_ParsePacket eski ASCII string parser kalıntılarıdır.
 * Aktif protokol binary BinaryCmdPacket_t (0xAA/0x55 header) kullanır.
 * Bu fonksiyonlar kaldırıldı — artık çağrılmıyor. */

/* ============================================================================
 * GPIO BAŞLATMA
 * ----------------------------------------------------------------------------
 * Yapılandırılan pinler (Software DDS — GPIO Output Mode):
 *
 *   PB0             → LED (çıkış, durum göstergesi)
 *   PD8, PD9        → USART3 TX/RX (AF7) — ST-Link VCP (COM10)
 *
 *   Bobin GPIO çıkışları (Push-Pull, başlangıçta LOW):
 *   PC7   → Bobin 4 IN_B    PC8  → Bobin 1 IN_A
 *   PC9   → Bobin 2 IN_A    PD10 → Bobin 3 IN_A
 *   PD11  → Bobin 3 IN_B
 *   PC6   → Bobin 4 IN_A
 *   PD12  → Bobin 1 IN_B    PE10 → Bobin 2 IN_B
 *
 *   14 pinin HEPSİ her zaman çıkış olarak kurulur; hangisinin DARBELENECEĞİ kipe bağlıdır:
 *     · BİPOLAR sürülen bobinde  → IN_A ve IN_B dönüşümlü
 *     · UNİPOLAR sürülen bobinde → yalnız IN_A; IN_B çıkış olarak kurulu ama kalıcı LOW
 *       (yarım-köprü girişi için güvenli durum)
 *   IN_A pinleri sırayla: PC8 PC9 PD10 PC6 PA8 PE13 PE15
 *   IN_B pinleri sırayla: PD12 PE10 PD11 PC7 PA9 PE12 PD13
 *
 *   ⚠️ DÜZELTME 2026-09-11: burada "bobin 1-5 … kablo YOK" yazıyordu — YANLIŞTI.
 *   Sahip bildirimi: bobin 1-5'te İKİ PWM DE BAĞLIDIR (tam köprü). Yalnız bobin 6-7'nin
 *   sürücüsünde ikinci yarım köprü yoktur; onların IN_B'si (PE12/PD13) kullanılmaz.
 *   Bu yanlış iddia bir süre "bipolar sürüş etkisiz" sanılmasına yol açtı.
 *
 *   Polarite maskesi PEMF_BOBIN_TERS_MASKESI ⚠️ 0x00 — sahip kararı 2026-09-10, KULLANILMIYOR.
 *
 * NOT: Önceki mimaride (v1.x) bu pinler AF modunda Timer OC kanallarına
 * bağlıydı. DDS mimarisinde (v2.0) tümü GPIO_OUTPUT_PP olarak yapılandırılır.
 * ============================================================================
 */
static void Coil_GpioInit(void) {
  /* ---- Saat Etkinleştirme ---- */
  __HAL_RCC_GPIOA_CLK_ENABLE();
  __HAL_RCC_GPIOB_CLK_ENABLE();
  __HAL_RCC_GPIOC_CLK_ENABLE();
  __HAL_RCC_GPIOD_CLK_ENABLE();
  __HAL_RCC_GPIOE_CLK_ENABLE();

  GPIO_InitTypeDef GPIO_InitStruct = {0};

  /* ---- LED: PB0 + SYNC_OUT: PB1 -- Push-Pull Çıkış ---- */
  /* PB0 = Durum LED'i (düşük hız yeterli)                                  */
  /* PB1 = MASTER SYNC PULSE ÇIKIŞI — harici slave'lere periyot senkronu.
   * ⚠️ 2026-09-10'dan beri bobin 6-7 BU KARTTA; PB1'i dinleyen bir ESP bobini
   * KALMADI. Hat yine de sürülür: slot 8 (ESP) takılabilir ve tezgahta
   * osiloskop tetiği olarak kullanılıyor. Kaldırmadan önce ikisini de doğrulayın. */
  /*        RISING kenar: her PWM döngüsünün başını işaret eder (100Hz)      */
  /*        Sinyal: 100µs (5×20µs) HIGH, geri kalan periyot LOW             */
  GPIO_InitStruct.Pin = GPIO_PIN_0 | GPIO_PIN_1;
  GPIO_InitStruct.Mode = GPIO_MODE_OUTPUT_PP;
  GPIO_InitStruct.Pull = GPIO_NOPULL;
  GPIO_InitStruct.Speed = GPIO_SPEED_FREQ_HIGH; /* PB1 timing kritik → HIGH */
  HAL_GPIO_Init(GPIOB, &GPIO_InitStruct);
  HAL_GPIO_WritePin(GPIOB, GPIO_PIN_0 | GPIO_PIN_1, GPIO_PIN_RESET);

  /* ---- USART3: PD8 (TX), PD9 (RX) -- AF7 ---- */
  /* Nucleo-F429ZI ST-Link VCP bu pinler üzerinden USART3'e bağlıdır. */
  GPIO_InitStruct.Pin = GPIO_PIN_8 | GPIO_PIN_9;
  GPIO_InitStruct.Mode = GPIO_MODE_AF_PP;
  GPIO_InitStruct.Pull = GPIO_NOPULL;
  GPIO_InitStruct.Speed = GPIO_SPEED_FREQ_VERY_HIGH;
  GPIO_InitStruct.Alternate = GPIO_AF7_USART3;
  HAL_GPIO_Init(GPIOD, &GPIO_InitStruct);

  /* ---- Bobin GPIO Çıkışları (Push-Pull, başlangıçta LOW) ----
   * Tüm bobin pinleri GPIO_OUTPUT_PP olarak yapılandırılır.
   * Timer AF modu KULLANILMAZ — DDS yazılımsal olarak GPIO sürrer. */
  GPIO_InitStruct.Mode = GPIO_MODE_OUTPUT_PP;
  GPIO_InitStruct.Pull = GPIO_NOPULL;
  GPIO_InitStruct.Speed = GPIO_SPEED_FREQ_HIGH;

  /* PC6 (Bobin 4 A), PC7 (Bobin 4 B), PC8 (Bobin 1 A), PC9 (Bobin 2 A) */
  GPIO_InitStruct.Pin = GPIO_PIN_6 | GPIO_PIN_7 | GPIO_PIN_8 | GPIO_PIN_9;
  HAL_GPIO_Init(GPIOC, &GPIO_InitStruct);

  /* PD10 (Bobin 3 A), PD11 (Bobin 3 B), PD12 (Bobin 1 B), PD13 (Bobin 7 B) */
  GPIO_InitStruct.Pin = GPIO_PIN_10 | GPIO_PIN_11 | GPIO_PIN_12 | GPIO_PIN_13;
  HAL_GPIO_Init(GPIOD, &GPIO_InitStruct);

  /* PE10 (Bobin 2 B) + PE12/PE13 (Bobin 6 B/A) + PE15 (Bobin 7 A) */
  GPIO_InitStruct.Pin = GPIO_PIN_10 | GPIO_PIN_12 | GPIO_PIN_13 | GPIO_PIN_15;
  HAL_GPIO_Init(GPIOE, &GPIO_InitStruct);

  /* PA8 (Bobin 5 A), PA9 (Bobin 5 B) */
  GPIO_InitStruct.Pin = GPIO_PIN_8 | GPIO_PIN_9;
  HAL_GPIO_Init(GPIOA, &GPIO_InitStruct);

  /* Tüm bobin çıkışlarını güvenli LOW durumuna al */
  HAL_GPIO_WritePin(GPIOC, GPIO_PIN_6 | GPIO_PIN_7 | GPIO_PIN_8 | GPIO_PIN_9,
                    GPIO_PIN_RESET);
  HAL_GPIO_WritePin(GPIOD, GPIO_PIN_10 | GPIO_PIN_11 | GPIO_PIN_12 | GPIO_PIN_13,
                    GPIO_PIN_RESET);
  HAL_GPIO_WritePin(GPIOE, GPIO_PIN_10 | GPIO_PIN_12 | GPIO_PIN_13 | GPIO_PIN_15,
                    GPIO_PIN_RESET);
  HAL_GPIO_WritePin(GPIOA, GPIO_PIN_8 | GPIO_PIN_9, GPIO_PIN_RESET);
}

/* ============================================================================
 * SİSTEM SAAT KONFİGÜRASYONU
 * ----------------------------------------------------------------------------
 * HSE (8 MHz bypass) + PLL → SYSCLK = 168 MHz
 *   HCLK  = 168 MHz
 *   APB1  = 42  MHz (TIM2-5 saati: 84 MHz)
 *   APB2  = 84  MHz (TIM1  saati: 168 MHz)
 * ============================================================================
 */
void SystemClock_Config(void) {
  RCC_OscInitTypeDef RCC_OscInitStruct = {0};
  RCC_ClkInitTypeDef RCC_ClkInitStruct = {0};

  __HAL_RCC_PWR_CLK_ENABLE();
  __HAL_PWR_VOLTAGESCALING_CONFIG(PWR_REGULATOR_VOLTAGE_SCALE1);

  RCC_OscInitStruct.OscillatorType = RCC_OSCILLATORTYPE_HSE;
  RCC_OscInitStruct.HSEState = RCC_HSE_BYPASS;
  RCC_OscInitStruct.PLL.PLLState = RCC_PLL_ON;
  RCC_OscInitStruct.PLL.PLLSource = RCC_PLLSOURCE_HSE;
  RCC_OscInitStruct.PLL.PLLM = 4U;
  RCC_OscInitStruct.PLL.PLLN = 168U;
  RCC_OscInitStruct.PLL.PLLP = RCC_PLLP_DIV2;
  RCC_OscInitStruct.PLL.PLLQ = 7U;
  if (HAL_RCC_OscConfig(&RCC_OscInitStruct) != HAL_OK) {
    Error_Handler();
  }

  RCC_ClkInitStruct.ClockType = RCC_CLOCKTYPE_HCLK | RCC_CLOCKTYPE_SYSCLK |
                                RCC_CLOCKTYPE_PCLK1 | RCC_CLOCKTYPE_PCLK2;
  RCC_ClkInitStruct.SYSCLKSource = RCC_SYSCLKSOURCE_PLLCLK;
  RCC_ClkInitStruct.AHBCLKDivider = RCC_SYSCLK_DIV1;
  RCC_ClkInitStruct.APB1CLKDivider = RCC_HCLK_DIV4;
  RCC_ClkInitStruct.APB2CLKDivider = RCC_HCLK_DIV2;
  if (HAL_RCC_ClockConfig(&RCC_ClkInitStruct, FLASH_LATENCY_5) != HAL_OK) {
    Error_Handler();
  }
}

/* ============================================================================
 * HATA İŞLEYİCİ
 * ============================================================================
 */
/**
 * @brief  TÜM bobin çıkışlarını doğrudan BSRR ile LOW'a çeker.
 *
 * DENETİM P1: hata/fault yollarında bobin pinlerine DOKUNULMUYORDU. Bir HardFault'ta
 * Cortex-M varsayılan işleyicisi sonsuz döngüye girer → main() durur → 1500 ms'lik ölü-adam
 * kontrolü BİR DAHA ÇALIŞMAZ. TIM1 ISR'ı hâlâ koşuyorsa son duty sonsuza dek sürülür; ISR de
 * durursa GPIO'lar periyot ortasında DONAR ve IN_A o an HIGH ise tam-köprü tek yönde DC olarak
 * enerjili kalır. Backend'in gönderdiği sıfır-duty paketleri işlenmez, _emergency_stop_all STM
 * tarafında etkisizdir. Bu fonksiyon donanıma en yakın, kesme gerektirmeyen kesme yoludur.
 * ISR-güvenli ve yeniden-girişli: BSRR'ye yazar ve `g_prev_state[i]`'yi IDLE'a (2) çeker.
 * (DENETİM 2026-08-04: eskiden "yalnız BSRR yazar" yazıyordu; g_prev_state sıfırlaması bu
 * denetimde eklendi — bkz. gövdedeki not. Yazılan değer sabit (2U) olduğu için ISR ile
 * araya girse bile sonuç aynıdır, yani yeniden-girişlilik korunur.)
 */
void PEMF_ForceAllCoilOutputsLow(void) {
  for (uint32_t i = 0U; i < NUM_COILS; i++) {
    coil_gpio[i].portA->BSRR = (uint32_t)coil_gpio[i].pinA << 16U;
    coil_gpio[i].portB->BSRR = (uint32_t)coil_gpio[i].pinB << 16U;
    /* DENETIM 2026-08-04: g_prev_state SIFIRLANMIYORDU. ISR "yalniz durum degistiyse GPIO yaz"
     * optimizasyonu yapar (bkz. `if (state != g_prev_state[i])`); pinleri burada zorla LOW'a
     * cekip prev_state'i ESKI degerde birakmak, ISR'in "cikis zaten dogru" sanmasina ve
     * pinleri BIR DAHA surmemesine yol acar. Bugun tek cagiran yol fault-handler/Error_Handler
     * (ikisi de reset ya da sonsuz dongu) oldugu icin canli regresyon yok — ama bu, hasta
     * guvenligi kritik bir fonksiyonun "cagrildiktan sonra donulmez" varsayimina dayanmaktir
     * ve o varsayim kodda hicbir yerde zorlanmiyor. IDLE (2) = "her iki cikis LOW". */
    g_prev_state[i] = 2U;
  }
}

void Error_Handler(void) {
  /* Bobinleri ÖNCE kes, sonra kesmeleri kapat (hasta güvenliği > hata göstergesi). */
  PEMF_ForceAllCoilOutputsLow();
  __disable_irq();
  /* Hata LED'ini yak (PB0) */
  GPIOB->BSRR = (uint32_t)GPIO_PIN_0;
  while (1) { /* Sonsuz bekle */
  }
}

/* ============================================================================
 * FAULT İŞLEYİCİLERİ — bu dosyada TANIMLANMAZ (bilinçli)
 * ----------------------------------------------------------------------------
 * DENETİM P1: HardFault/MemManage/BusFault/UsageFault işleyicileri bobinleri KESMİYOR.
 * Bir HardFault'ta Cortex-M işleyicisi sonsuz döngüye girer → main() durur → 1500 ms'lik
 * ölü-adam kontrolü BİR DAHA ÇALIŞMAZ. TIM1 ISR'ı hâlâ koşuyorsa son duty sonsuza dek
 * sürülür; ISR de durursa GPIO'lar periyot ortasında DONAR ve IN_A o an HIGH ise tam-köprü
 * tek yönde DC olarak enerjili kalır.
 *
 * Bu dört işleyici CubeMX projesinde `Core/Src/stm32f4xx_it.c` içinde ZATEN TANIMLIDIR
 * (arm-none-eabi-ld ile doğrulandı: burada da tanımlanırsa
 * "multiple definition of `HardFault_Handler'" link hatası olur). Bu depo yalnız `main.c`
 * tuttuğundan düzeltme oraya taşındı: aşağıdaki `PEMF_ForceAllCoilOutputsLow()` DIŞA AÇIK
 * bırakılmıştır; `stm32f4xx_it.c` içindeki USER CODE bloklarından çağrılır.
 * Uygulanacak yama: bkz. `firmware/README.md` → "Fault işleyici yaması".
 *
 * NOT (bilinçli olarak YAPILMADI): bağımsız donanım watchdog'u (IWDG) EKLENMEDİ. IWDG,
 * main() döngüsünün her turda süre sınırına uymasını gerektirir; yanlış bir timeout seçimi
 * tedavi ortasında MCU resetine yol açar — tezgâh ölçümü isteyen ayrı bir iştir
 * (denetim raporu P1 fw-no-iwdg-no-fault-safe).
 * ============================================================================
 */

/* ============================================================================
 * IRQ HANDLER'LAR
 * ============================================================================
 */

void TIM1_UP_TIM10_IRQHandler(void) { HAL_TIM_IRQHandler(&htim1); }

#ifdef USE_FULL_ASSERT
void assert_failed(uint8_t *file, uint32_t line) {
  (void)file;
  (void)line;
}
#endif /* USE_FULL_ASSERT */

/*
 * ============================================================================
 * DDS MİMARİ NOTLARI
 * ============================================================================
 *
 * NEDEN YAZILIMSAL DDS?
 * ---------------------
 * STM32 TIM1'in CH1, CH2, CH3 kanalları aynı CNT sayacını paylaşır.
 * Bu yüzden donanımsal olarak farklı kanallara farklı faz vermek
 * İMKANSIZDIR. Yazılımsal DDS ile her bobin için bağımsız faz sayacı
 * kullanılarak bu kısıt aşılır.
 *
 * ESP32-S3 İLE ORTAK KÖKEN
 * ------------------------
 * Bu DDS uygulaması, ESP32-S3 CoilController.cpp'deki pwm_timer_isr()
 * fonksiyonunun STM32 versiyonu olarak doğdu: aynı bipolar dalga formu, aynı
 * dead-time mantığı.
 * ⚠️ 2026-09-11: ARTIK BİREBİR AYNI DEĞİL. Bu kartta kip bobin başına ve ÇALIŞMA
 * ZAMANINDA seçilir (yetenek maskesi || paket isteği); S3'te böyle bir katman yok.
 * "S3'e bak, aynısı" diye okumayın — dalga formu aynı, kip seçimi DEĞİL.
 *
 * PERFORMANS
 * ----------
 * ISR süresi: ~140 CPU cycle (168 MHz'de ~0.8 µs) — ⚠️ 5 bobinle ÖLÇÜLDÜ (2026-08).
 * Bugün NUM_COILS=7; ISR döngüsü bobin başına çalıştığı için süre yaklaşık
 * 7/5 ≈ 1,4 katıdır (~200 cycle, ~1,2 µs) → CPU yükü ~%6. YENİDEN ÖLÇÜLMEDİ;
 * bu bir TAHMİN, ölçüm değil. Bütçe 3360 cycle olduğundan pay hâlâ geniş.
 * Kullanılabilir süre: 3360 cycle (20 µs @ 168 MHz)
 *
 * PWM FREKANSI DEĞİŞTİRME
 * ------------------------
 * DDS_PWM_FREQ_HZ değerini değiştirin. Timer interrupt frekansı (50 kHz)
 * sabit kalır, sadece DDS_TICKS_PER_PERIOD değişir:
 *
 *   Frekans  | TICKS_PER_PERIOD | Duty Çözünürlüğü | Faz Çözünürlüğü
 *   ---------|------------------|------------------|----------------
 *    50 Hz   | 1000             | 0.1%             | 0.36°
 *   100 Hz   | 500              | 0.2%             | 0.72°
 *   200 Hz   | 250              | 0.4%             | 1.44°
 *   500 Hz   | 100              | 1.0%             | 3.6°
 *  1000 Hz   | 50               | 2.0%             | 7.2°
 *
 * ============================================================================
 */

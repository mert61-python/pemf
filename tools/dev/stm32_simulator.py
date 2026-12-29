#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""
STM32 Binary Protocol Simulator
================================

Bu script, backend'in binary paket protokolünü (main.c ile identik, PKT_SIZE = 121 bayt,
7 bobin) anlayan ve yanıt veren bir Python STM32 emülatörüdür.

KULLANıM:
  1. Bu scripti çalıştırın:
       python tools/dev/stm32_simulator.py

  2. Backend'i simülatöre bağlayın: ortamda PEMF_STM_PORT=socket://127.0.0.1:5100
     (backend/server/src/pemf_backend/device/stm32_transport.py socket:// portu serial_for_url ile açar;
     PEMF_STM_PORT verilmezse backend sabit COM10'u dener).

  Örnek:
       python tools/dev/stm32_simulator.py --port 5100

PAKET FORMATI (PKT_SIZE = 121 bayt, NUM_COILS = 7, main.c ile identik):
  0xAA 0x55             ( 2 bayt)
  float[7]   duty       (28 bayt)
  float[7]   phase      (28 bayt)
  float[7]   freq       (28 bayt)
  uint32[7]  duration   (28 bayt)
  uint16     ref_ms     ( 2 bayt)
  uint8      kip        ( 1 bayt — unipolar maskesi)
  uint32     crc32      ( 4 bayt)
  ─────────────────────────────
  Toplam: 121 bayt

NOT (2026-08-19): Firmware v2.3'e gecti — dalga sozlesmesi SIMETRIK BIPOLAR
(A=[0,duty), B=[yarim,yarim+duty), arada LOW; net DC=0; duty tavani ~%50) ve
derleme-kapili NTC termal kesme eklendi. BU SIM PROTOKOL-SEVIYESIDIR: paket
cozme/CRC/ACK/watchdog'u taklit eder, DALGA BICIMINI MODELLEMEZ — dalga fizigi
kilitleri firmware/tests/test_stm_wave_contract.py'dedir. READY dizesi firmware ile
hizali tutulur (backend 'STM_READY' alt-dizesini esler; surum eki serbesttir).

YANIT FORMATI (ASCII, \r\n ile biten) — firmware ile HİZALI (D0Ö.13):
  -> STM_READY: DDS v2.7 (7-ch KARMA uni=0x60 SIM) Waiting for commands...\r\n   (kip/maske pemf_drive.h'den)
  ⚠️ OF1b: gerçek kart 2.7'den beri `pkt=`'den sonra ` uid=<24 onaltılık>` (96 bit UID) basar; simülatör BASMAZ → kabin
  kimliği simülatörde "bilinmiyor" kalır (KK1 kararı — simülatör bir kabin değildir; sahte UID kalibrasyonu bağlamasın).
  -> STM_OK: D=<NUM_COILS alan> P=<...> F=<...> T=<...> K=<etkin maske = yetenek | istek> E=<etkin duty, binde>\r\n
  -> STM_NACK: <sebep>\r\n
  -> STM_ERR: Watchdog Timeout! Baglanti koptu, bobinler 0'landi.\r\n
  -> STM_STOPPED: Sure(ler) doldu, bobinler kapatildi.\r\n
"""

import argparse
import logging
import math
import re
import socket
import struct
import threading
import time
import zlib
from pathlib import Path

# ─── Logging ─────────────────────────────────────────────────────────────────
# NOT (audit B-5.3): basicConfig MODÜL-DÜZEYİNDE değil — import edildiğinde merkezî
# logging yapılandırmasını (backend_service._configure_logging) ezmesin. Yalnız standalone
# çalıştırıldığında (__main__) yapılandırılır. Modül kendi logger'ını kullanır (aşağıda).
log = logging.getLogger("STM32Sim")

# ─── Sabitler ─────────────────────────────────────────────────────────────────
SIM_HOST = "127.0.0.1"
SIM_PORT = 5100
READY_DELAY_S = 2.0  # kart açılış gecikmesi simülasyonu (2 s; gerçek kart ST-Link VCP → USART3)

# Binary paket yapısı: <BB Nf Nf Nf NI H B I  (N = NUM_COILS)
#   B  B         → header[2]         = 0xAA, 0x55
#   Nf Nf Nf     → duty[N], phase[N], freq[N]
#   NI           → duration[N]
#   H            → ref_ms
#   B            → kip (unipolar maskesi)
#   I            → crc32
# ⚠️ SAYIYI ELLE YAZMA: bicim NUM_COILS'ten turer. 2026-09-10'da 5 -> 7 (bobin 6-7 ESP'den
# STM'e tasindi) ve paket 88 -> 120 bayt oldu. Simulator, firmware ve backend UCU birden
# ayni genislikte olmak ZORUNDA; kapi: backend/server/tests/test_stm32_source_parity.py.
NUM_COILS = 7
#: ⚠️ `B` = unipolar_maskesi (2026-09-11, arayuz kip dugmesi). Paket 120 → 121 bayt.
PKT_FMT = "<BB {n}f {n}f {n}f {n}I H B I".format(n=NUM_COILS)
PKT_SIZE = struct.calcsize(PKT_FMT)
assert PKT_SIZE == 121, f"Paket boyutu {PKT_SIZE} != 121!"
#: Y68 (TD1): protokol revizyonu ve kimlik sorgusu — firmware `main.c` PEMF_PROTOKOL_REV / KIMLIK_SORGU_B0..B3 ile AYNI
#: (backend `device/stm32_transport.STM_PROTOKOL_REV` / `STM_KIMLIK_SORGUSU`; kapı: backend/server/tests/test_stm32_source_parity.py).
PROTOKOL_REV = 3
KIMLIK_SORGUSU = bytes((0xA5, 0x5A, 0x49, 0x44))

DUTY_MIN = 0.0
#: D1.101 · Y20: duty ÜST sınırı firmware'de NACK'lenir (`main.c` DUTY_MAX_BIPOLAR / DUTY_MAX_UNIPOLAR) — tavan kipe
#: bağlı: bipolar A ve B periyodu paylaşır (yarım periyot), tek-bacak tam periyot. Değerler `main.c` metnine pinli
#: (`backend/server/tests/test_stm32_simulator_firmware_align.py`).
DUTY_MAX_BIPOLAR = 0.5
DUTY_MAX_UNIPOLAR = 1.0
PHASE_MIN = 0.0
PHASE_MAX = 360.0
FREQ_MIN = 1.0
# ⚠️ DENETİM 2026-08-04: burada 10000.0 yazıyordu. Firmware'in GERÇEK sınırı
# FREQ_MAX = DDS_ISR_HZ / DDS_MIN_TICKS_PER_PERIOD = 50000/2 = 25000 Hz (main.c:158-160) ve
# backend/server/src/pemf_backend/device/stm32_protocol_limits.FREQ_MAX_HZ de 25000. Simülatör 10 kHz üstünü NACK'lediği için
# E2E güvenlik testleri SEVKEDİLENDEN FARKLI bir cihazı doğruluyordu (10–25 kHz aralığı hiç
# test edilmiyordu). Değer artık firmware ile AYNI formülden türetiliyor.
DDS_ISR_HZ = 50000.0
DDS_MIN_TICKS_PER_PERIOD = 2.0
FREQ_MAX = DDS_ISR_HZ / DDS_MIN_TICKS_PER_PERIOD  # = 25000.0
#: Y69: bipolar A ve B darbeleri arası yapısal boşluk (tick) — `main.c` DDS_BIPOLAR_GAP_TICKS. Etkin duty raporu
#: (`firmware_etkin_binde`) firmware işleviyle IZGARADA birebir: firmware/tests/test_fw_active_duty_ACK_Y69.py.
DDS_BIPOLAR_GAP_TICKS = 2
DUR_MAX = 9999
REF_MS_MAX = 999
WATCHDOG_MS = 1500  # ms — main.c ile aynı

# ⚠️ D0Ö.13 (B-10.268): SÜRÜŞ KİPİ YETENEK MASKESİ firmware'in DERLENEN değerinden TÜRER — elle yazılan
# "SYM-BIPOLAR" 2026-09-11 karma yapılandırmasında YALAN söylüyordu (firmware "KARMA uni=0x60" basar).
_SURUS_BASLIGI = Path(__file__).resolve().parents[2] / "firmware" / "stm32_pemf" / "Core" / "Inc" / "pemf_drive.h"


def _c_yorumsuz(metin: str) -> str:
    """C yorumlarını boşlukla değiştirir, string literallerini korur.

    ⚠️ D0Ö.13 ek: yorumdaki eski bir `#define PEMF_BOBIN_UNIPOLAR_MASKESI 0x00U` satırı (ör. belge
    bloğunda tarihçe) naif aramayı KANDIRIRDI — simülatör ve kapısı birlikte yanlış maskeyi okurdu.
    """
    return re.sub(
        r'"(?:\\.|[^"\\\n])*"|/\*.*?\*/|//[^\n]*',
        lambda m: m.group(0) if m.group(0).startswith('"') else " ",
        metin,
        flags=re.S,
    )


def maske_tanimi(baslik_metni: str) -> int:
    """Başlık metnindeki TEK, yorum DIŞI `#define PEMF_BOBIN_UNIPOLAR_MASKESI` değeri (yoksa/birden çoksa hata).

    ⚠️ Önişlemciyi GÖRMEZ — yalnız metinde ÇİFT tanım (ör. `#if/#else`in iki dalında birer tanım) gürültülü
    HATA verir (hangi dalın derlendiğini bilemez). TEK tanımlı `#if`/`#ifndef` varsayılan dalı (kardeş
    `PEMF_BOBIN_TERS_MASKESI`nin deseni) ise SESSİZCE başlıktaki değeri okur; `-D` ile birleşince (`#ifndef` + `-D`)
    derlenen değer başlıktakinden sapar — simülatör ve hizalama kapısı birlikte YEŞİL kalır (D0Ö.13 ek-3, tur 6).
    D0Ö.13 ek-4 (tur 7) kesinlik: `-D` tek başına bugünkü DÜZ tanımı ezemez (GCC önce `-D`'yi işler, başlıktaki
    sonraki `#define` "redefined" uyarısıyla onu değiştirir — başlık kazanır). Bugün (2026-09-30) başlıkta tek düz
    tanım var (`pemf_drive.h`; tanımı saran koşullu blok yalnız include koruması, :148-150'de ayrı bir `#ifndef`
    bloğu var) ve `.cproject`'te PEMF_* için `-D` yok (yalnız DEBUG, USE_HAL_DRIVER, STM32F429xx); desen
    değişirse bu okuyucu da güncellenmeli.
    """
    bulunan = re.findall(
        r"^[ \t]*#[ \t]*define[ \t]+PEMF_BOBIN_UNIPOLAR_MASKESI[ \t]+(0x[0-9A-Fa-f]+|\d+)[uU]?\b",
        _c_yorumsuz(baslik_metni),
        flags=re.M,
    )
    if len(bulunan) != 1:
        raise RuntimeError(
            f"PEMF_BOBIN_UNIPOLAR_MASKESI tanim sayisi {len(bulunan)} (1 bekleniyordu) — simulator firmware ile hizalanamaz"
        )
    return int(bulunan[0], 0)


def _firmware_unipolar_maskesi() -> int:
    """`pemf_drive.h` → `PEMF_BOBIN_UNIPOLAR_MASKESI` (bit i = bobin i+1 YALNIZ unipolar sürülebilir)."""
    try:
        metin = _SURUS_BASLIGI.read_text(encoding="utf-8", errors="replace")
    except OSError as e:
        raise RuntimeError(
            f"firmware basligi okunamadi: {_SURUS_BASLIGI} ({e}) — simulator firmware agaci olmadan hizalanamaz"
        ) from e
    return maske_tanimi(metin)


UNIPOLAR_YETENEK_MASKESI = _firmware_unipolar_maskesi()


def firmware_ack_yuzdesi(duty: float) -> int:
    """`main.c` ACK: `(long)(parsed.coil[i].duty * 100.0f)` — float32 çarpım, sıfıra doğru kırpma.

    ⚠️ D0Ö.13 ek: eskiden double ile `int(duty * 100)` idi — ürünün paketiyle 1-100 arası tamsayı
    yüzdelerin 48'inde firmware'den 1 EKSİK basıyordu (0.35f → 34, firmware 35; 0.01f → 0 → süre 0
    iken ürün bobini "durdu" gösterir). `duty` paketten gelen float32 değerdir; çarpım double'da TAM
    olduğundan float32'ye tek yuvarlama IEEE float32 çarpımının aynısıdır. Taşma/NaN: ARM `VCVT`
    32-bit doyurur, NaN → 0 (sonsuz/NaN duty zaten `decode_packet`te NACK'lenir). ⚠️ D0Ö.13 ek-4 (tur 7): doyurma bir
    VARSAYIMDIR — C'de `(long)` taşması tanımsız davranış; hard-float Cortex-M4 + -Os'ta `vcvt.s32.f32` beklenir ama
    objdump/tezgâhla ÖLÇÜLMEDİ (yayın öncesi / tezgâh listesinde).
    """
    try:
        carpim = struct.unpack("<f", struct.pack("<f", duty * 100.0))[0]
    except OverflowError:  # float32 aralığını aşan sonlu değer → +/-inf
        carpim = math.copysign(math.inf, duty)
    if math.isnan(carpim):
        return 0
    if math.isinf(carpim):
        return 2**31 - 1 if carpim > 0 else -(2**31)
    return max(-(2**31), min(2**31 - 1, int(carpim)))


def firmware_milli(deger: float) -> int:
    """`main.c` `Coil_FloatMilliForLog`: sonlu değilse 0, ±2147483 dışı doyar, aksi `(long)(value * 1000.0f)` —
    float32 çarpım, sıfıra doğru kırpma (çarpım double'da tam; float32'ye tek yuvarlama = IEEE float32 çarpımı)."""
    if not math.isfinite(deger):
        return 0
    if deger > 2147483.0:
        return 2147483000
    if deger < -2147483.0:
        return -2147483000
    return int(struct.unpack("<f", struct.pack("<f", deger * 1000.0))[0])


def _f32(x: float) -> float:
    return struct.unpack("<f", struct.pack("<f", x))[0]


def firmware_etkin_binde(duty: float, freq: float, tek_bacak: int) -> int:
    """Y69: `main.c` `Coil_EtkinDutyBinde` — ISR'ın kararlı durumda bir bacağı süreceği oran, BİNDE (ACK `E=`).

    Adımlar firmware'in AYNISI (float32): f FREQ_MIN..FREQ_MAX'a kıstırılır · tpp = (uint32)(50000/f) · hedef =
    (int32)(max(duty, DUTY_MIN)·tpp) · tavan = tek-bacak ? tpp−1 : tpp/2 − GAP (en az 1) · hedef ≤ 0 → 0 ·
    binde = (min(hedef, tavan)·1000 + tpp/2) // tpp. Bölme double'da yapılıp float32'ye yuvarlanır: 53 ≥ 2·24+2 olduğundan
    çift yuvarlama IEEE float32 bölmesiyle AYNI sonucu verir; çarpım double'da tamdır. `duty`/`freq` paketten gelen
    float32 değerlerdir."""
    f = min(max(freq, FREQ_MIN), FREQ_MAX)
    tpp = int(_f32(DDS_ISR_HZ / f))
    if tpp <= 0:
        return 0
    hedef = int(_f32(max(duty, DUTY_MIN) * float(tpp)))
    if hedef <= 0:
        return 0
    tavan = max(1, (tpp - 1) if tek_bacak else (tpp // 2 - DDS_BIPOLAR_GAP_TICKS))
    return (min(hedef, tavan) * 1000 + tpp // 2) // tpp


def _banner_kipi(maske: int) -> str:
    """`main.c` banner üçlüsünün AYNISI: 0 → SYM-BIPOLAR, tüm bobinler → UNIPOLAR tek-bacak, aksi → KARMA."""
    if maske == 0:
        return "SYM-BIPOLAR"
    if maske == (1 << NUM_COILS) - 1:
        return "UNIPOLAR tek-bacak"
    return "KARMA"


def crc32_of(data: bytes) -> int:
    """IEEE 802.3 / zlib CRC32 — main.c calculate_crc32 ile identik."""
    return zlib.crc32(data) & 0xFFFFFFFF


def decode_packet(raw: bytes):
    """
    `PKT_SIZE` baytlık binary paketi çözer (7 bobin + kip baytı → 121 bayt).
    Başarıda ((duty, phase, freq, duration, ref_ms, unipolar_maskesi), None) döner — ⚠️ 6'LI.
    Hata durumunda (None, sebep_str) döner.
    (D0Ö.12: bu satır "5'li dönüş, 120 bayt" diyordu; `run()` 5'e açıp ilk pakette ölüyordu.)

    ⚠️ ALAN DİLİMLERİ `NUM_COILS`TEN TÜRER — ELLE YAZILMAZ (2026-09-11 düzeltmesi).
    2026-09-10'da `NUM_COILS` 5→7 ve `PKT_SIZE` 88→120 yapıldı ama BU FONKSİYONDAKİ
    dilimler `fields[2:7]`, `fields[7:12]`… diye 5 bobine SABİT kalmıştı. Sonuç:
    `ref_ms = fields[22]` aslında `freq[6]`yı okuyordu → simülatör her geçerli paketi
    yanlış çözüp reddediyordu. Yani simülatör SEVK EDİLENDEN FARKLI bir cihazı
    doğruluyordu ve `headless_core`daki "sanal-STM ile smoke-test edildi" notu geçersizdi.
    ⚠️ Parite kapısı (`backend/server/tests/test_stm32_source_parity.py`) bunu GÖREMEDİ: yalnız SABİTLERİ
    (`NUM_COILS`, `PKT_SIZE`) eşliyordu, ÇÖZÜMLEME DAVRANIŞINI değil. Davranış kapısı:
    `backend/server/tests/test_stm32_simulator_parsing.py`.
    """
    if len(raw) != PKT_SIZE:
        return None, f"boyut={len(raw)} != {PKT_SIZE}"

    # CRC doğrulama (son 4 byte hariç)
    calc_crc = crc32_of(raw[:-4])
    pkt_crc = struct.unpack_from("<I", raw, PKT_SIZE - 4)[0]
    if calc_crc != pkt_crc:
        return None, f"CRC calc={calc_crc:08X} pkt={pkt_crc:08X}"

    fields = struct.unpack(PKT_FMT, raw)
    hdr0, hdr1 = fields[0], fields[1]
    if hdr0 != 0xAA or hdr1 != 0x55:
        return None, f"header={hdr0:02X}{hdr1:02X}"

    # Yerleşim: [0,1]=header · duty[N] · phase[N] · freq[N] · duration[N] · ref_ms · crc32
    n = NUM_COILS
    duty = list(fields[2 : 2 + n])
    phase = list(fields[2 + n : 2 + 2 * n])
    freq = list(fields[2 + 2 * n : 2 + 3 * n])
    duration = list(fields[2 + 3 * n : 2 + 4 * n])
    ref_ms = fields[2 + 4 * n]
    unipolar_maskesi = fields[3 + 4 * n]
    # fields[4 + 4*n] = crc32 (zaten doğrulandı)

    # Değer kontrolleri
    if ref_ms > REF_MS_MAX:
        return None, f"ref_ms={ref_ms} > {REF_MS_MAX}"

    for i in range(NUM_COILS):
        # ⚠️ D0Ö.13 ek: firmware (`main.c` Coil_DecodeAndValidatePacket) sonlu-olmayan değeri ÖNCE ve bu
        # metinle NACK'ler. Eskiden NaN/+inf duty `< DUTY_MIN`'den geçiyor, `_send_ack` çöküyor ve
        # bağlantı KAPANIYORDU (firmware NACK'leyip sürer).
        for alan, dizi in (("duty", duty), ("phase", phase), ("freq", freq)):
            if not math.isfinite(dizi[i]):
                return None, f"RANGE coil={i + 1} field={alan} value=nonfinite"
        if duty[i] < DUTY_MIN:
            return None, f"coil={i + 1} duty={duty[i]:.3f} < {DUTY_MIN}"
        if not (PHASE_MIN <= phase[i] <= PHASE_MAX):
            return None, f"coil={i + 1} phase={phase[i]:.1f} out of [0,360]"
        if not (FREQ_MIN <= freq[i] <= FREQ_MAX):
            return None, f"coil={i + 1} freq={freq[i]:.1f} out of [{FREQ_MIN},{FREQ_MAX}]"
        if duration[i] > DUR_MAX:
            return None, f"coil={i + 1} duration={duration[i]} > {DUR_MAX}"
        # ⚠️ D1.101 · Y20: firmware duty ÜST sınırını kipe göre NACK'ler — metin firmware'in AYNISI (backend bu satırı
        # operatörün eylem metnine çevirir). Kip kuralı `Coil_KipUygula` ile aynı: yetenek || bu paketin isteği.
        # Ölçüt ORAN (float32 değer, tick değil).
        tek_bacak = ((UNIPOLAR_YETENEK_MASKESI | unipolar_maskesi) >> i) & 1
        tavan = DUTY_MAX_UNIPOLAR if tek_bacak else DUTY_MAX_BIPOLAR
        if duty[i] > tavan:
            return None, (
                f"RANGE coil={i + 1} field=duty value_milli={firmware_milli(duty[i])} "
                f"max_milli={firmware_milli(tavan)} kip={'unipolar' if tek_bacak else 'bipolar'}"
            )

    return (duty, phase, freq, duration, ref_ms, unipolar_maskesi), None


class Stm32SimClient:
    """Tek bir GUI bağlantısını yöneten sınıf."""

    def __init__(self, conn: socket.socket, addr):
        self.conn = conn
        self.addr = addr
        self._lock = threading.Lock()
        self._coil_duty = [0.0] * NUM_COILS
        self._coil_start_ms = [None] * NUM_COILS  # datetime.now() veya None
        self._last_pkt_time = time.monotonic()
        self._any_active = False
        # D0Ö.12 ek: bağlantı bitince bekçi/süre işçileri DURUR (eskiden `while True` idi — her
        # bağlantı iki kalıcı thread sızdırıyordu). `run()`'ın `finally`'si kurar.
        self._dur = threading.Event()

    def _send(self, msg: str):
        try:
            with self._lock:
                self.conn.sendall(msg.encode("utf-8"))
        except Exception as e:
            log.warning("Gönderim hatası: %s", e)

    @staticmethod
    def _kimlik_govdesi() -> str:
        """Banner ve kimlik yanıtının ORTAK gövdesi (firmware'de STM_ID banner gövdesinden türer — main.c kimlik_govde)."""
        return (
            f"DDS v2.7 ({NUM_COILS}-ch {_banner_kipi(UNIPOLAR_YETENEK_MASKESI)} "
            f"uni=0x{UNIPOLAR_YETENEK_MASKESI:02X} SIM) proto={PROTOKOL_REV} pkt={PKT_SIZE}"
        )

    def _send_ready(self):
        time.sleep(READY_DELAY_S)  # USB enumerate simülasyonu
        # ⚠️ KANAL SAYISI TÜRETİLİR: elle yazılan "5-ch" 2026-09-10 geçişinde BAYATLADI ve
        # banner okuyan araçlar (tools/dev/stm_firmware_id.py) simülatörü ESKİ firmware
        # sanardı. Tek kaynak `NUM_COILS`. ⚠️ D0Ö.13: kip ve maske de firmware'in derlenen maskesinden
        # (main.c banner'ı: "%u-ch %s uni=0x%02X"); "SIM" eki gerçek karttan ayırt ettirir. Y68: proto / pkt eki.
        msg = f"-> STM_READY: {self._kimlik_govdesi()} Waiting for commands...\r\n"
        self._send(msg)
        log.info("✅ STM_READY gönderildi → %s", self.addr)

    def _send_kimlik(self):
        """Y68: kimlik sorgusunun yanıtı (`-> STM_ID: <gövde>`)."""
        self._send(f"-> STM_ID: {self._kimlik_govdesi()}\r\n")

    def _send_ack(self, duty, phase, freq, duration, kip_istegi: int = 0):
        # ⚠️ D0Ö.13 (B-10.267): firmware ACK'i NUM_COILS alan + ` K=<ETKİN maske>` basar (main.c ACK döngüsü;
        # etkin = yetenek | istek). Eskiden 5 alan ve K= yoktu → simülatörle koşan ürün bobin 6-7 için
        # coil_update almaz (onaysız/bayat görünür), kip göstergesi beslenmezdi.
        n = NUM_COILS
        # Firmware etkin kipi yalnız NUM_COILS bit üzerinden kurar (yetenek de kırpılır — main.c:640-641).
        etkin = (UNIPOLAR_YETENEK_MASKESI | int(kip_istegi)) & ((1 << n) - 1)
        msg = (
            "-> STM_OK: "
            f"D={','.join(str(firmware_ack_yuzdesi(duty[i])) for i in range(n))} "
            f"P={','.join(str(int(phase[i])) for i in range(n))} "
            f"F={','.join(str(int(freq[i])) for i in range(n))} "
            f"T={','.join(str(duration[i]) for i in range(n))} "
            f"K={etkin} "
            # Y69: ETKİN duty (binde) — firmware'in `E=` alanı; kip ETKİN maskeden (K= ile aynı kaynak).
            f"E={','.join(str(firmware_etkin_binde(duty[i], freq[i], (etkin >> i) & 1)) for i in range(n))}"
            "\r\n"
        )
        self._send(msg)
        active = [i + 1 for i in range(NUM_COILS) if duty[i] > 0]
        log.info(
            "📨 STM_OK | Aktif bobinler: %s | Duty: %s | Freq: %s Hz",
            active or "yok",
            [f"{d:.2f}" for d in duty],
            [f"{f:.0f}" for f in freq],
        )

    def _watchdog_worker(self):
        """1.5 s iletişim yoksa bobinleri sıfırla — main.c ile aynı davranış."""
        while not self._dur.wait(0.2):
            if self._any_active:
                elapsed_ms = (time.monotonic() - self._last_pkt_time) * 1000
                if elapsed_ms > WATCHDOG_MS:
                    self._any_active = False
                    self._coil_duty = [0.0] * NUM_COILS
                    msg = "-> STM_ERR: Watchdog Timeout! Baglanti koptu, bobinler 0'landi.\r\n"
                    self._send(msg)
                    log.warning("⏱️  Watchdog tetiklendi (%d ms iletişim yok)", int(elapsed_ms))

    def _duration_worker(self):
        """Süre dolduğunda bobinleri kapat — main.c ile aynı davranış."""
        while not self._dur.wait(0.5):
            stopped_any = False
            for i in range(NUM_COILS):
                if self._coil_start_ms[i] is not None and self._coil_duty[i] > 0:
                    # dur_min bilgisi burada yok; duration tracking için
                    # dışarıdan set edilen _coil_dur_min listesi kullanılıyor
                    dur_min = getattr(self, "_coil_dur_min", [0] * NUM_COILS)[i]
                    if dur_min > 0:
                        elapsed_s = time.monotonic() - self._coil_start_ms[i]
                        target_s = dur_min * 60.0
                        if elapsed_s >= target_s:
                            self._coil_duty[i] = 0.0
                            self._coil_start_ms[i] = None
                            stopped_any = True
                            log.info("⏹️  Bobin %d süresi doldu (%d dk)", i + 1, dur_min)
            if stopped_any:
                # main.c `any_coil_active`: çalışan bobin kalmadıysa bekçi işlemez.
                self._any_active = any(d > 0 for d in self._coil_duty)
                msg = "-> STM_STOPPED: Sure(ler) doldu, bobinler kapatildi.\r\n"
                self._send(msg)

    def run(self):
        log.info("🔌 Bağlantı: %s", self.addr)
        threading.Thread(target=self._send_ready, daemon=True).start()
        threading.Thread(target=self._watchdog_worker, daemon=True).start()
        threading.Thread(target=self._duration_worker, daemon=True).start()

        self._coil_dur_min = [0] * NUM_COILS

        buf = b""
        try:
            while True:
                chunk = self.conn.recv(256)
                if not chunk:
                    log.info("🔌 Bağlantı kapatıldı: %s", self.addr)
                    break
                buf += chunk

                # 121 baytlık paket ara (header 0xAA 0x55); Y68 kimlik sorgusu (0xAA'sız 4 bayt) paketten ÖNCEYSE yanıtla.
                while True:
                    aa_idx = buf.find(b"\xaa\x55")
                    k_idx = buf.find(KIMLIK_SORGUSU)
                    if k_idx >= 0 and (aa_idx < 0 or k_idx < aa_idx):
                        buf = buf[k_idx + len(KIMLIK_SORGUSU) :]
                        self._send_kimlik()
                        continue
                    if aa_idx < 0:
                        buf = b""
                        break
                    if aa_idx > 0:
                        log.debug("  %d byte atlandı (header bekleniyordu)", aa_idx)
                        buf = buf[aa_idx:]
                    if len(buf) < PKT_SIZE:
                        break  # daha fazla veri bekle
                    raw = buf[:PKT_SIZE]
                    buf = buf[PKT_SIZE:]

                    result, err = decode_packet(raw)
                    if err:
                        nack = f"-> STM_NACK: {err}\r\n"
                        self._send(nack)
                        log.warning("❌ NACK: %s", err)
                        continue

                    # ⚠️ D0Ö.12 (B-10.176): `decode_packet` 2026-09-11'den beri 6'lı döner (kip maskesi).
                    # Burada 5'e açılıyordu → ürünün İLK geçerli paketinde ValueError, genel `except`
                    # bağlantıyı KAPATIYORDU (sanal-STM ilk gerçek pakette ölüyordu). Kapı:
                    # backend/server/tests/test_stm32_simulator_run_path.py
                    duty, phase, freq, duration, ref_ms, kip_istegi = result
                    self._last_pkt_time = time.monotonic()
                    self._any_active = any(d > 0 for d in duty)
                    self._coil_duty = list(duty)
                    self._coil_dur_min = list(duration)

                    # Süre başlangıcı güncelle
                    for i in range(NUM_COILS):
                        if duty[i] > 0 and self._coil_start_ms[i] is None:
                            self._coil_start_ms[i] = time.monotonic()
                        elif duty[i] == 0:
                            self._coil_start_ms[i] = None

                    self._send_ack(duty, phase, freq, duration, kip_istegi)

        except ConnectionResetError:
            log.info("🔌 Bağlantı sıfırlandı: %s", self.addr)
        except Exception as e:
            log.error("Hata: %s", e)
        finally:
            self._dur.set()  # bekçi/süre işçileri bu bağlantıyla birlikte biter
            try:
                self.conn.close()
            except Exception:
                pass


def run_server(host: str = SIM_HOST, port: int = SIM_PORT):
    """TCP sunucusu — backend `PEMF_STM_PORT=socket://<host>:<port>` ile bağlanır (stm32_transport → serial_for_url)."""
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        srv.bind((host, port))
    except OSError as e:
        log.error("Sunucu başlatılamadı %s:%d — %s", host, port, e)
        return
    srv.listen(1)
    log.info("=" * 60)
    log.info("  STM32 Binary Simulator — TCP %s:%d", host, port)
    log.info("  Backend bağlantısı: PEMF_STM_PORT=socket://%s:%d", host, port)
    log.info("  Paket boyutu: %d bayt (%d bobin + kip baytı + CRC32)", PKT_SIZE, NUM_COILS)
    log.info("=" * 60)
    log.info("  Bağlantı bekleniyor...")

    while True:
        try:
            conn, addr = srv.accept()
            client = Stm32SimClient(conn, addr)
            t = threading.Thread(target=client.run, daemon=True, name=f"SimClient-{addr[1]}")
            t.start()
        except KeyboardInterrupt:
            log.info("Simulator kapatıldı.")
            break
        except Exception as e:
            log.error("Sunucu hatası: %s", e)


def set_gui_port(host: str = SIM_HOST, port: int = SIM_PORT):
    """
    Backend'i simülatöre bağlamanın yolunu YAZAR; ayarı kendisi uygulamaz (backend ortamını bu süreç değiştiremez).
    """
    print(
        f"Backend'i simülatöre bağlamak için ortamda PEMF_STM_PORT=socket://{host}:{port} verip backend'i yeniden başlatın."
    )
    print(
        "(backend/server/src/pemf_backend/device/stm32_transport.py socket:// portunu serial_for_url ile açar; bu araç ayarı UYGULAMAZ.)"
    )


def main():
    parser = argparse.ArgumentParser(
        description="STM32 Binary Protocol Simulator (GUI test aracı)",
        formatter_class=argparse.RawTextHelpFormatter,
    )
    parser.add_argument("--host", default=SIM_HOST, help=f"Sunucu adresi (varsayılan: {SIM_HOST})")
    parser.add_argument("--port", type=int, default=SIM_PORT, help=f"TCP port (varsayılan: {SIM_PORT})")
    parser.add_argument(
        "--set-port", action="store_true", help="Backend'i simülatöre bağlama talimatını yazar (ayar uygulamaz)"
    )
    args = parser.parse_args()

    if args.set_port:
        set_gui_port(args.host, args.port)
        return

    run_server(args.host, args.port)


if __name__ == "__main__":
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
        datefmt="%H:%M:%S",
    )
    main()

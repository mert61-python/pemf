# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DY-1 (R243 D:G2a · Y577, YÜKSEK) — karta giden canlılık paketinin BOŞLUK bekçisi (HWSender'ın yazım kararı) + paket aralığı ölçüsü.

ÖLÇÜLEN KUSUR (istem 135 DY1 + DY2, `DENETIM/DAYANIKLILIK.md`): backend sürecinde ağır iş varken (3 AI analizi, 16 eşzamanlı istemci,
bellek baskısı) karta giden paket akışı 1,56–5,7 sn kesildi → kart 1,5 sn ölü-adamla bobinleri durdurdu (güvenli yön). Ardından
gönderici uyanıp KUYRUKTAKİ GECİKMİŞ duty > 0 paketi yazdı → bobinler 0,03–0,92 sn YENİDEN sürüldü (7 olayın 6'sında; firmware
ölü-adam kolu yalnız duty'yi 0'lar, sonraki paket yeniden açar), ancak sonra `STM_ERR` işlenip ACİL DURDUR. Ürün kuralı: kart
durdurduktan sonra bobin operatör eylemi olmadan YENİDEN sürülmez.

KURAL (bu modül): porta son yazılan paket RUN iken (kart bobin sürüyor) bir sonraki yazıma dek `ESIK_S` (1,4 sn) geçtiyse kart
ölü-adama girmiş ya da girmek üzeredir → duty > 0 paket YAZILMAZ ("kes"): gönderici hemen STOP yazar ve kartın kendi watchdog
olayıyla AYNI zinciri (mandal + HC durdurma + seans ACİL DURDUR + bildirim) TEK KEZ tetikler. Kesik sürerken gelen her RUN
atlanır; kesik yalnız TETİKTEN SONRA kuyruğa girmiş bir STOP (yukarıdan gelen durdurma niyeti — `stop_all_coils`) yazılınca
kalkar; yeni sürüş mandal Sıfırla'sından sonradır. Kartın watchdog satırı önce gelirse de aynı kesik kurulur (gecikmiş RUN o
zaman da yazılmaz) ve olay İKİNCİ kez yayınlanmaz. Bağlantı değişince (yeniden bağlanma) boşluk sayılmaz — kopuşun kendi
mandal / durdurma yolu var; ilk sürüş yanlışlıkla kesilmesin.

Ölü-adam süresi (firmware 1 500 ms) ve ACİL DURDUR DEĞİŞMEZ. Eşik < 1,5 sn: yazım + iletim gecikmesi payı; > 2 × keep-alive
(0,5 sn) — olağan akışta tetiklenmez (DY2: 94 normal seansta boşluk > 1 sn 0; yükte en uzun olağan aralık 1,31 sn). Kapı: tests/test_DY1_*.py.
"""

from __future__ import annotations

import threading
import time

from utils import uyku_onleyici

#: INC-D-18 (Y597 SAHİP KARARI 22-12): 1,2 → 1,4 sn — yükte 1,31 sn olağan paket aralığı ölçüldü (gereksiz ACİL DURDUR olmasın);
#: kartın 1,5 sn ölü-adamına 100 ms pay kalır. Ölü-adam ve ACİL DURDUR DEĞİŞMEZ.
ESIK_S = 1.4
#: Firmware ölü-adam süresi (main.c `last_communication_ms > 1500`; `HardwareController._FIRMWARE_DEADMAN_MS` ile eşlik testi).
OLU_ADAM_S = 1.5
UYARI_S = 1.0
OZET_ARALIGI_S = 60.0
_OZET_AZAMI = 2000

YAZ, KES, ATLA = "yaz", "kes", "atla"


def _saat() -> float:
    return time.monotonic()


def run_paketi_mi(stm_msg) -> bool:
    """Kartı SÜREN paket mi: STM biçimli (`AA 55` başlık, bobin başına duty) ve en az bir duty > 0. Biçim tanınmayan (metin
    komutu vb.) paket RUN SAYILMAZ — bekçi yalnız bobini açabilecek paketi keser."""
    import struct

    from utils.stm32_transport import STM_PAKET_BOBIN_SAYISI

    n = STM_PAKET_BOBIN_SAYISI
    if not isinstance(stm_msg, (bytes, bytearray)) or len(stm_msg) < 2 + 4 * n:
        return False
    if stm_msg[0] != 0xAA or stm_msg[1] != 0x55:
        return False
    return any(d != 0.0 for d in struct.unpack_from(f"<{n}f", stm_msg, 2))


def _yuzdelik(sirali: list[float], q: float) -> float:
    return sirali[min(len(sirali) - 1, int(round(q / 100.0 * (len(sirali) - 1))))]


class CanlilikBekcisi:
    """HWSender'ın tek örneği (okuyucu iş parçacığı da `kart_watchdog` ile dokunur → kilitli)."""

    def __init__(self, esik_s: float = ESIK_S):
        self.esik_s = float(esik_s)
        self._kilit = threading.Lock()
        self._son_yazim: float | None = None
        self._son_run = False
        self._son_baglanti = None
        self._kesik = False
        self._kesik_sira = 0
        self._olay_yayinlandi = False
        self._son_bosluk_s = 0.0
        self._surus_bitti: float | None = None
        self._araliklar: list[float] = []
        self._son_ozet = _saat()

    def karar(self, run: bool, sira: int, baglanti) -> str:
        """Yazımdan HEMEN ÖNCE: YAZ · KES (ilk tetik — çağıran STOP yazar + olayı yayınlar) · ATLA (kesik sürüyor)."""
        if not run:
            return YAZ
        with self._kilit:
            if self._kesik:
                return ATLA
            simdi = _saat()
            if (
                self._son_run
                and self._son_yazim is not None
                and baglanti is self._son_baglanti
                and simdi - self._son_yazim > self.esik_s
            ):
                self._kesik = True
                self._kesik_sira = int(sira or 0)
                self._son_bosluk_s = simdi - self._son_yazim
                # DY-3: kart en geç son RUN + ölü-adam süresinde durdu (boşluk daha kısaysa ŞİMDİ — STOP şimdi yazılıyor).
                self._surus_bitti = min(simdi, self._son_yazim + OLU_ADAM_S)
                return KES
            return YAZ

    def yazildi(self, run: bool, sira: int, baglanti) -> float | None:
        """Porta BAŞARIYLA yazıldı. Dönen: RUN'dan sonraki aralık (sn; ölçü) ya da None."""
        with self._kilit:
            simdi = _saat()
            aralik = None
            if self._son_run and self._son_yazim is not None and baglanti is self._son_baglanti:
                aralik = simdi - self._son_yazim
                if len(self._araliklar) < _OZET_AZAMI:
                    self._araliklar.append(aralik)
            self._son_yazim, self._son_run, self._son_baglanti = simdi, bool(run), baglanti
            if not run and self._kesik and int(sira or 0) > self._kesik_sira:
                self._kesik = False
                self._olay_yayinlandi = False
                self._surus_bitti = None
        if run:  # SHP-21: bobin sürülüyor → uyku / ekran kapanması engeli (kilit dışında; fırlatmaz, beklemez)
            uyku_onleyici.surus_goruldu()
        return aralik

    def olay_yayinlanacak_mi(self) -> bool:
        """Bu kesik için watchdog olayı henüz yayınlanmadıysa True döner ve yayınlandı işaretler (tek yayın)."""
        with self._kilit:
            if self._olay_yayinlandi:
                return False
            self._olay_yayinlandi = True
            return True

    def kart_watchdog(self, son_sira: int) -> bool:
        """Okuyucu: kartın kendi `Watchdog Timeout` satırı. Kesik kurulur (gecikmiş RUN yazılmaz). Dönen: olay yayınlanmalı mı
        (gönderici bu kesik için zaten yayınladıysa False)."""
        with self._kilit:
            if not self._kesik:
                self._kesik = True
                self._kesik_sira = int(son_sira or 0)
                simdi = _saat()
                # DY-3: kartın ölü-adamı son yazımdan ölü-adam süresi sonra keser (satır donma / uykudan sonra işlenebilir).
                self._surus_bitti = simdi if self._son_yazim is None else min(simdi, self._son_yazim + OLU_ADAM_S)
                # SHP-21: satır uykudan / donmadan sonra işlenir → boşluk uyku ayrımı için olay yüküne gider.
                self._son_bosluk_s = 0.0 if self._son_yazim is None else simdi - self._son_yazim
            if self._olay_yayinlandi:
                return False
            self._olay_yayinlandi = True
            return True

    @property
    def kesik(self) -> bool:
        with self._kilit:
            return self._kesik

    @property
    def surus_bitti_mono(self) -> float | None:
        """DY-3: bu kesikte kartın bobin sürüşünün bittiği an (time.monotonic); kesik yoksa None."""
        with self._kilit:
            return self._surus_bitti

    @property
    def son_bosluk_s(self) -> float:
        with self._kilit:
            return self._son_bosluk_s

    def ozet_al(self, zorla: bool = False) -> dict | None:
        """`OZET_ARALIGI_S`'de bir (ya da zorla) son dönemin aralık özeti {n, p50, p99, azami} — aralık yoksa None."""
        with self._kilit:
            simdi = _saat()
            if not zorla and simdi - self._son_ozet < OZET_ARALIGI_S:
                return None
            self._son_ozet = simdi
            araliklar, self._araliklar = self._araliklar, []
        if not araliklar:
            return None
        s = sorted(araliklar)
        return {"n": len(s), "p50": _yuzdelik(s, 50), "p99": _yuzdelik(s, 99), "azami": s[-1]}

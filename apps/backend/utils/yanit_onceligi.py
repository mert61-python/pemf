"""R4-B.4 / TE-10 (istem 120 R2 · Y524): CPU-yoğun AI Pro döngüsü sürerken API (ACİL DURDUR / durum) yanıtı beklemesin.

KÖK (ölçüldü — bu PC, `DENETIM\\YAYIN-242.md` R2 R4-B.4): CPython'da GIL'i bekleyen iş parçacığı, GIL'i tutan CPU-yoğun iş
parçacığından devri ZAMANLI bekleme ile ister; Windows'un varsayılan zamanlayıcı çözünürlüğü 15,6 ms olduğundan HER devir ~15,6 ms
sürer (`sys.setswitchinterval` tek başına bunu değiştirmez). Bir HTTP isteği / ACİL DURDUR yolu onlarca devir içerir (iş parçacığı
açma, havuz, olay döngüsüne dönüş) → AI Pro'nun saf-Python CV işi sürerken ACİL DURDUR yanıtı ~8 ms → ~380 ms; LattePanda'da
(15-12 tezgâhı, önizleme açık) `/api/health` p50 512 ms.
ÇÖZÜM: CPU-yoğun AI döngüsü koşarken süreç zamanlayıcı çözünürlüğü 1 ms (`timeBeginPeriod(1)`; Windows 11 görünmez süreçte bu isteği
yok sayabildiği için güç kısıtlamasının "zamanlayıcı çözünürlüğünü yok say" ayarı kapatılır) + GIL devir aralığı 1 ms → devir ~1 ms.
Döngü bitince eski değerler geri gelir (sayaçlı: önizleme → seans geçişinde üst üste binebilir). Herhangi bir hata günlüğe yazılır,
döngü SÜRER (yalnız gecikme iyileştirmesi; ACİL DURDUR / STOP yolu buna BAĞLI DEĞİL — Ö.4-Y8).
"""

from __future__ import annotations

import functools
import logging
import sys
import threading

logger = logging.getLogger(__name__)

#: GIL devir aralığı (sn) — CPython varsayılanı 0,005.
ARALIK_S = 0.001
#: `timeBeginPeriod` isteği (ms).
DONEM_MS = 1
#: PROCESS_INFORMATION_CLASS.ProcessPowerThrottling · PROCESS_POWER_THROTTLING_CURRENT_VERSION · …_IGNORE_TIMER_RESOLUTION
_GUC_KISITLAMASI, _SURUM, _ZAMANLAYICIYI_YOK_SAY = 4, 1, 0x4

_WINDOWS = sys.platform == "win32"
_kilit = threading.Lock()
_sayac = 0
_eski_aralik: float = sys.getswitchinterval()  # ilk girişte o anki değer yazılır, son çıkışta geri konur
_donem_alindi = False


def _winmm():
    import ctypes

    return ctypes.WinDLL("winmm")


def _zamanlayici_cozunurlugunu_koru() -> bool:
    """Windows 11: görünmez / simge durumundaki süreçte `timeBeginPeriod` yok sayılabilir → bu süreç için kapat (her zaman uygula)."""
    import ctypes
    from ctypes import wintypes

    class _Kisit(ctypes.Structure):
        _fields_ = [("Version", wintypes.ULONG), ("ControlMask", wintypes.ULONG), ("StateMask", wintypes.ULONG)]

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.GetCurrentProcess.restype = wintypes.HANDLE
    k32.SetProcessInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    k32.SetProcessInformation.restype = wintypes.BOOL
    k = _Kisit(_SURUM, _ZAMANLAYICIYI_YOK_SAY, 0)
    return bool(k32.SetProcessInformation(k32.GetCurrentProcess(), _GUC_KISITLAMASI, ctypes.byref(k), ctypes.sizeof(k)))


def gir() -> None:
    """Önceliği AÇ (sayaçlı). İlk girişte GIL aralığı + Windows zamanlayıcı çözünürlüğü; hata döngüyü DURDURMAZ."""
    global _sayac, _eski_aralik, _donem_alindi
    with _kilit:
        _sayac += 1
        if _sayac > 1:
            return
        _eski_aralik = sys.getswitchinterval()
        sys.setswitchinterval(min(_eski_aralik, ARALIK_S))
        if not _WINDOWS:
            return
        try:
            if not _zamanlayici_cozunurlugunu_koru():
                logger.info(
                    "Yanıt önceliği: güç kısıtlaması ayarı uygulanamadı (eski Windows) — zamanlayıcı isteği yine yapılır."
                )
            _donem_alindi = _winmm().timeBeginPeriod(DONEM_MS) == 0
        except Exception as e:
            logger.warning("Yanıt önceliği: Windows zamanlayıcı çözünürlüğü ayarlanamadı (%s) — AI döngüsü sürer.", e)


def cik() -> None:
    """Önceliği KAPAT (sayaçlı). Son çıkışta eski GIL aralığı + `timeEndPeriod`. Fazladan çağrı etkisizdir."""
    global _sayac, _donem_alindi
    with _kilit:
        if _sayac == 0:
            return
        _sayac -= 1
        if _sayac:
            return
        sys.setswitchinterval(_eski_aralik)
        if _donem_alindi:
            _donem_alindi = False
            try:
                _winmm().timeEndPeriod(DONEM_MS)
            except Exception as e:
                logger.warning("Yanıt önceliği: timeEndPeriod başarısız (%s).", e)


def api_oncelikli(f):
    """CPU-yoğun döngü işlevini önceliğin içinde koştur (dönüş / istisna ne olursa olsun çıkışta geri alınır)."""

    @functools.wraps(f)
    def _sarili(*a, **k):
        gir()
        try:
            return f(*a, **k)
        finally:
            cik()

    return _sarili

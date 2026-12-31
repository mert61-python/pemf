# Author: mertaygn, cglrgrkn
"""BOŞTA KALAN AĞIR MODEL BELLEKTEN BIRAKILIR (INC-D-20, INC-B-36 · 2.4.5 YT-16).

Büyük deneme: bütün analizler bir kez çalışınca sunucu 8 GB'ı aşan bellek ayırıyor, boşta kalınca yalnız yara modelini bırakıyordu; 8 GB'lık
kabin bilgisayarında ekran ve seans yavaşlardı. Son kullanımdan `IDLE_S` sonra model bırakılır, sonraki analiz yeniden yükler. Analizler art
arda yapılıyorsa ve boş bellek azsa süre beklenmez: büyük bir model yüklenmeden önce kullanılmayan ötekiler bırakılır (`make_room`).

⚠️ Bırakma ağırdır (çöp toplama + GB'larca boşaltma, GIL altında): bobin sürülürken yapılmaz ve `lock` TUTULMADAN koşar; olay döngüsü aynı
kilidi `used`da alır, ACİL DURDUR ucu o döngüde koşar."""

from __future__ import annotations

import ctypes
import logging
import sys
import threading
import time
from collections.abc import Callable, Iterable

IDLE_S = 15 * 60
#: Bobin sürülüyorsa ya da model o an kullanılıyorsa bu kadar sonra yeniden denenir.
RETRY_S = 60.0
#: Modelin kendi boyunun üstüne, sunucu ve ekran için bırakılan pay.
MARGIN_B = 2**30


class IdleModel:
    """Bir modelin son kullanım saati ve tek boşta zamanlayıcısı. `size_gb`: yüklenip bir kez koşunca aldığı bellek (ölçülen)."""

    def __init__(
        self,
        name: str,
        size_gb: float,
        loaded: Callable[[], bool],
        release: Callable[[], bool],
        busy: Callable[[], bool],
    ):
        self.name, self.loaded, self.release, self.busy = name, loaded, release, busy
        self.room_b = int(size_gb * 2**30) + MARGIN_B
        self.last = 0.0
        self.timer: threading.Timer | None = None
        self.lock = threading.Lock()

    def used(self) -> None:
        """Her kullanımda: saat yenilenir, zamanlayıcı yoksa kurulur. Olay döngüsünden çağrılabilir."""
        with self.lock:
            self.last = time.monotonic()
            if self.timer is None:
                self._arm(IDLE_S)

    def _arm(self, seconds: float) -> None:
        self.timer = threading.Timer(seconds, self.check)
        self.timer.daemon = True
        self.timer.name = f"{self.name}-bosta-birak"
        self.timer.start()

    def check(self) -> None:
        """Zamanlayıcı: süre dolduysa bırakır; arada kullanıldıysa kalan süreye, bobin sürülüyor ya da model meşgulse sonraya kurulur."""
        with self.lock:
            self.timer = None
            left = IDLE_S - (time.monotonic() - self.last)
            if left > 0:
                self._arm(left)
                return
        if not self.loaded():
            return
        if self.busy() or not self.release():
            with self.lock:
                if self.timer is None:
                    self._arm(RETRY_S)


class _MemoryStatus(ctypes.Structure):
    """Windows `MEMORYSTATUSEX`."""

    _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong), ("total", ctypes.c_ulonglong)]
    _fields_ += [("free", ctypes.c_ulonglong), ("rest", ctypes.c_ulonglong * 5)]


def free_memory() -> int | None:
    """Boş fiziksel bellek (bayt); okunamıyorsa None. psutil ürün paketine girmez, Windows'un kendi çağrısı okunur."""
    if sys.platform != "win32":
        return None
    status = _MemoryStatus(length=ctypes.sizeof(_MemoryStatus))
    return status.free if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)) else None


def make_room(models: Iterable[IdleModel], loading: IdleModel) -> None:
    """`loading` yüklenmeden önce: boş bellek ona yetmiyorsa (`room_b`), yetene dek kullanılmayan öteki büyük modelleri bırakır; sığan küçük
    model ötekileri atmaz. Bobin sürülürken bırakmaz. Fırlatmaz: yer açılamasa da analiz koşar. İş parçacığından çağrılır (birkaç saniye
    sürebilir)."""
    for model in models:
        try:
            free = free_memory()
            if free is None or free >= loading.room_b:
                return
            if model is not loading and model.loaded() and not model.busy():
                model.release()
        except Exception:
            logging.getLogger(__name__).warning("büyük model bırakılamadı (%s)", model.name, exc_info=True)

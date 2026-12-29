# Author: mertaygn, cglrgrkn
"""BG59: canlı ekrandaki frekansın virgülden sonrası.

Kart yanıtında frekansı tam sayıya kırpar (`F=7`, sürdüğü 7,83). Gönderici yazdığı paketin frekanslarını burada bekletir; kart o paketi
onaylayınca bunlar "onaylanan" olur. Kartın bildirdiği sayı onaylananın tam kısmıysa ekrana onaylanan yazılır, değilse kartın
bildirdiği: başka bir şey sürüyorsa gizlenmez. Duran bobinde, bağlantı kopunca ve bilinen paket yokken de kartınki yazar.

Yalnız gösterim: hiçbir sürüş, durdurma ya da reddetme kararı bu değeri okumaz."""

from __future__ import annotations

import struct
import threading
import time
from collections import deque

from pemf_backend.device.stm32_transport import STM_PAKET_BOBIN_SAYISI

#: Kart bir paketi milisaniyeler içinde yanıtlar. Arkasında daha yeni paket varken bu süreyi (sn) aşanın yanıtı kaybolmuştur:
#: beklenirse sonraki yanıtlar bir önceki pakete yazılırdı.
ANSWER_WINDOW_S = 0.4


def packet_frequencies(packet) -> tuple[float, ...] | None:
    """Paketin bobin frekansları (`STM_PAKET_FMT`: 2 bayt başlık, duty, faz, frekans); komut paketi değilse None."""
    n = STM_PAKET_BOBIN_SAYISI
    if not isinstance(packet, (bytes, bytearray)) or len(packet) < 2 + 12 * n or packet[:2] != b"\xaa\x55":
        return None
    return struct.unpack_from(f"<{n}f", packet, 2 + 8 * n)


class DrivenFrequency:
    def __init__(self) -> None:
        self._lock = threading.Lock()  # gönderici yazar, okuyucu onaylar
        self._waiting: deque = deque(maxlen=16)
        self._confirmed: tuple[float, ...] | None = None

    def sent(self, packet) -> None:
        with self._lock:
            self._waiting.append((time.monotonic(), packet_frequencies(packet)))

    def answered(self, accepted: bool) -> None:
        with self._lock:
            while len(self._waiting) > 1 and time.monotonic() - self._waiting[0][0] > ANSWER_WINDOW_S:
                self._waiting.popleft()
            if self._waiting:
                _, frequencies = self._waiting.popleft()
                if accepted:
                    self._confirmed = frequencies

    def forget(self) -> None:
        with self._lock:
            self._waiting.clear()
            self._confirmed = None

    def shown(self, updates: list[dict]) -> list[dict]:
        """Kart yanıtından çözülen bobin satırları, frekansı ekranda yazacak değerle."""
        with self._lock:
            confirmed = self._confirmed or ()
        out = []
        for row in updates:
            i = row["coil_id"] - 1
            if row["running"] and i < len(confirmed) and int(confirmed[i]) == row["freq"]:
                row = {**row, "freq": confirmed[i], "frequency": confirmed[i]}
            out.append(row)
        return out

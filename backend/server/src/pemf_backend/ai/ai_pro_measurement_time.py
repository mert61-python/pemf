# -*- coding: utf-8 -*-
"""AI Pro'nun bir konum ölçümü BU bilgisayarda kaç saniye sürüyor; sürüşte kısa ölçüm gerekiyor mu (Y782 · H4-1.3).

SÖZ (değişmez): hedef kabinden çıkınca bobinler en geç 10 sn'de durur. Konum bekçisi bunu 9,5 sn'de uygular
(`ai_router._DOGRULAMA_AZAMI_S`). Sürüşte konumun yaşı art arda iki ölçümün süresine kadar çıkar; tek ölçüm `LIMIT_S`yi aşarsa hedef
yerindeyken de sürüş kesilir. Yavaş bilgisayarda sınır uzatılmaz, ölçüm kısalır.

KURAL: hazırlık hep TAM ölçer ve süreleri burada biriktirir. Hedefi bulan son tam ölçümlerin ortancası `SHORTEN_FROM_S`yi aşıyorsa
sürüş baştan KISA ölçer; sürüşte tek bir tam ölçüm bile aşarsa kalan sürüş kısa ölçer. Sonraki hazırlık kararı yeniler.
Kısa ölçümün ne yaptığı sağlayıcının işidir (`ai_pro_hedef`); burası yalnız süreyi ölçer, karar verir ve günlüğe yazar.
"""

from __future__ import annotations

import logging
import statistics
import threading
import time
from collections import deque
from contextlib import contextmanager

logger = logging.getLogger(__name__)

#: Sürüşte bir ölçümün süre sınırı (sn): iki ölçüm + tur arası 9,5 sn'ye sığar.
LIMIT_S = 4.5
#: Tam ölçüm bunu aşıyorsa sürüş kısa ölçer (sn). Sınırın altında pay bırakır: aynı bilgisayarda en uzun ölçüm ortancanın 2–3 katı.
SHORTEN_FROM_S = 2.5
#: Aynı durumda günlüğe en sık bu aralıkla yazılır (sn).
LOG_EVERY_S = 60.0

_lock = threading.Lock()
_local = threading.local()
_full: dict[str, deque] = {}  # model → hedefi bulan son hazırlık ölçümlerinin süreleri
_short: dict[str, bool] = {}  # model → sürüş kısa ölçüyor mu
_running: dict[object, float] = {}  # süren sürüş ölçümleri → başlangıç anı
_drive = {"last_s": 0.0}
_log = {"key": None, "at": 0.0, "durations": []}


class Measurement:
    """Süren ölçüm: `short` = kısa mı ölçülecek; çağıran hedefi bulduysa `found`u True yapar."""

    def __init__(self, short: bool):
        self.short = short
        self.found = False


def forget() -> None:
    """Bütün ölçümleri unut (test aparatı)."""
    with _lock:
        _full.clear()
        _short.clear()
        _running.clear()
        _drive["last_s"] = 0.0
        _log.update(key=None, at=0.0, durations=[])


def short_now() -> bool:
    """Bu iş parçacığında süren ölçüm KISA mı (sağlayıcılar sorar)."""
    return bool(getattr(_local, "short", False))


def shortens(model: str) -> bool:
    """`model`in sürüşü kısa mı ölçüyor."""
    with _lock:
        return _short.get(model, False)


def too_slow() -> bool:
    """Sürüşteki son ölçüm sınırı aştı ya da şu an süren ölçüm aşıyor mu."""
    now = time.monotonic()
    with _lock:
        return _drive["last_s"] > LIMIT_S or any(now - start > LIMIT_S for start in _running.values())


@contextmanager
def measure(model: str, *, driving: bool):
    """Bir konum ölçümünü sarar: kısa mı olacağına karar verir, süresini ölçer ve günlüğe yazar (istisnada da)."""
    m = Measurement(driving and shortens(model))
    start = time.monotonic()
    if driving:
        with _lock:
            _running[m] = start
    _local.short = m.short
    try:
        yield m
    finally:
        _local.short = False
        _record(model, m, driving, time.monotonic() - start)


def _record(model: str, m: Measurement, driving: bool, seconds: float) -> None:
    with _lock:
        _running.pop(m, None)
        _drive["last_s"] = seconds if driving else 0.0
        if not driving:
            if m.found:
                _full.setdefault(model, deque(maxlen=3)).append(seconds)
            _short[model] = bool(_full.get(model)) and statistics.median_low(_full[model]) > SHORTEN_FROM_S
        elif not m.short and seconds > SHORTEN_FROM_S:
            _short[model] = True
        over = driving and seconds > LIMIT_S
        durations = _to_log(seconds, (model, m.short, driving, over))
    if durations:
        logger.log(
            logging.WARNING if over else logging.INFO,
            "AI Pro konum ölçümü (%s, %s, %s): %.1f sn · son %d ölçümün ortancası %.1f, en uzunu %.1f sn%s",
            model,
            "sürüş" if driving else "hazırlık",
            "kısa" if m.short else "tam",
            seconds,
            len(durations),
            statistics.median(durations),
            max(durations),
            f" — sürüş sınırı {LIMIT_S:.1f} sn AŞILDI" if over else "",
        )


def _to_log(seconds: float, key: tuple) -> list:
    """Şimdi günlüğe yazılacak süreler: ilk ölçümde, durum (`key`) değişince ve `LOG_EVERY_S`de bir; yoksa boş (birikir)."""
    now = time.monotonic()
    _log["durations"].append(seconds)
    if key == _log["key"] and now - _log["at"] < LOG_EVERY_S:
        return []
    durations = _log["durations"]
    _log.update(key=key, at=now, durations=[])
    return durations

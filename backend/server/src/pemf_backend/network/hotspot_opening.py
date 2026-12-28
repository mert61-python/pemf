# -*- coding: utf-8 -*-
"""Cihaz Wi-Fi'si açılıyor mu (Y782) — `/api/gateway/status` `hotspotAcilis` alanının tek kaynağı.

Windows ağı açmakta 100 saniyeyi aşabilir. Betik (`start_hotspot.ps1`) o süre dolunca bırakır, ama Windows'un açma isteği sürer ve bekçi
görevi 3 dakikada bir yeniden dener → bu bir hata değil, "hâlâ açılıyor"dur. İddia sınırsız sürmez: açılış başladıktan `GIVE_UP_AFTER_S`
sonra ağ hâlâ yoksa durum yeniden yalnız "kapalı"dır.
"""

from __future__ import annotations

import threading
import time

#: Betiğin "süre doldu, Windows isteği sürüyor" çıkış kodu (`start_hotspot.ps1` `$HalaAciliyorKodu`).
STILL_OPENING_EXIT = 3
#: Betiğin toplam süresi (`$ToplamButceMs`); bundan sonra "hâlâ açılıyor" denir (sn).
SLOW_AFTER_S = 100.0
#: Bekçinin üç denemesi (3 × 3 dk) + pay (sn).
GIVE_UP_AFTER_S = 600.0
#: Betik ağı açtı; ağ durumu yoklaması (5 sn'de bir, `netsh` ile) görene dek (sn).
SEEN_WITHIN_S = 30.0

_lock = threading.Lock()
_opening: dict = {"since": None, "until": None}


def forget() -> None:
    with _lock:
        _opening.update(since=None, until=None)


def begin() -> None:
    """Arka uç açılış betiğini başlattı."""
    with _lock:
        now = time.monotonic()
        _opening.update(since=now, until=now + GIVE_UP_AFTER_S)


def end(exit_code: int) -> None:
    """Betik bitti. Süresi dolduysa açılış sürüyor; açtıysa yoklamanın görmesi beklenir; başka kod = açılamadı."""
    if exit_code == 0:
        with _lock:
            _opening["until"] = time.monotonic() + SEEN_WITHIN_S
    elif exit_code != STILL_OPENING_EXIT:
        forget()


def state(active: bool) -> str | None:
    """ "aciliyor" · "hala_aciliyor" (100 sn aşıldı) · None (ağ açık ya da açılmıyor)."""
    if active:
        forget()
        return None
    now = time.monotonic()
    with _lock:
        since, until = _opening["since"], _opening["until"]
    if since is None or now >= until:
        return None
    return "aciliyor" if now - since <= SLOW_AFTER_S else "hala_aciliyor"

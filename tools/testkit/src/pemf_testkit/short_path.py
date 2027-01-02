# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Yolu Windows'un ANSI arayüzüyle açan dış araç için: adında Türkçe harf olan klasör («Gönül Üçöz») 8.3 kısa adıyla verilir."""

from __future__ import annotations

import ctypes
from pathlib import Path

from pemf_testkit import cross


def kisa_ad(yol: Path) -> str:
    """ASCII yol aynen döner; değilse Windows'un 8.3 kısa adı (birimde kapalıysa yolun kendisi)."""
    if str(yol).isascii():
        return str(yol)
    tampon = ctypes.create_unicode_buffer(1024)
    n = ctypes.windll.kernel32.GetShortPathNameW(str(yol), tampon, len(tampon))
    return tampon.value if 0 < n < len(tampon) else str(yol)


def arac_yolu(yol: Path) -> str:
    """Dış aracın açabildiği yol. Birimde 8.3 adı kapalıysa (ölçülür) test gerekçeyle atlar, zorunlu kipte düşer."""
    kisa = kisa_ad(yol)
    if not kisa.isascii():
        cross.atla(f"dış araç bu yolu açamaz: ASCII değil ve birimde 8.3 kısa ad kapalı ({kisa})")
    return kisa

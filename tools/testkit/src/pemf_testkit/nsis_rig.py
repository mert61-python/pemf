# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Testte derlenen NSIS kurucusu, adında boşluk ya da Türkçe harf olan klasörde de derlenir ve koşar («Gönül Üçöz»)."""

from __future__ import annotations

import subprocess
from pathlib import Path

#: BOM'suz betiği makensis makinenin ANSI kod sayfasıyla okur, içindeki Türkçe harfli yolu bulamaz («!include: could not find»).
BETIK_KODLAMASI = "utf-8-sig"


def sessiz_kur(kurucu: Path, klasor: Path) -> None:
    """Kurucuyu penceresiz koşar. NSIS `/D=`yi yalnız sonda ve tırnaksız tanır; `subprocess` listesi boşluklu yolu tırnaklardı."""
    k = subprocess.run(f'"{kurucu}" /S /D={klasor}', capture_output=True, timeout=180, creationflags=0x08000000)
    assert k.returncode == 0, k.returncode

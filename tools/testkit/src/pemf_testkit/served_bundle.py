# Author: mertaygn, cglrgrkn
"""Servis edilen web paketinin parçaları (`expo export` çıktısı). Expo paketi birden çok dosyaya böler ve bölme sürümle değişir: ortak kod Expo 56'da
`entry-*`te, 58'de `__common-*`teydi. Tek dosyaya bakan kapı yanlış yere bakar → parçalar `index.html`'den başlayarak izlenir."""

from __future__ import annotations

import re
from pathlib import Path

_PARCA = re.compile(r"/(_expo/static/js/web/[^\"'`\\\s?#]+\.js)")
_BETIK = re.compile(r"<script\b[^>]*\bsrc=[\"']([^\"']+)[\"']")


def acilis_parcalari(dist: Path) -> list[str]:
    """`index.html`'in sayfa açılırken yüklediği betikler, sırasıyla."""
    return [s.lstrip("/") for s in _BETIK.findall((dist / "index.html").read_text(encoding="utf-8"))]


def servis_edilen_parcalar(dist: Path) -> dict[str, str]:
    """Açılıştaki betikler + onlardan (dolaylı da olsa) istenen bütün parçalar: yol → içerik. Olmayan dosya `FileNotFoundError` atar."""
    gorulen: dict[str, str] = {}
    sira = acilis_parcalari(dist)
    while sira:
        yol = sira.pop(0)
        if yol not in gorulen:
            gorulen[yol] = (dist / yol).read_text(encoding="utf-8")
            sira += _PARCA.findall(gorulen[yol])
    return gorulen

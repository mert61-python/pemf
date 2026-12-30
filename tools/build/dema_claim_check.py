# Author: mertaygn, cglrgrkn
"""D1.91 · B-7.29 / B-7.30 · A-37 → Y812 (sahip, 2026-12-30) — Simülasyon sekmesindeki DEMA Studio dayanaksız iddia taşıyamaz.

Y812 ile sekmenin içi Adnan Kaya'nın PEMF / DEMA Studio'su oldu: hesaplanan |B| ve |E| gösterilir, seans sürerken bobinlerin o anki ayarı
sahneye geçer. A-37'nin iki yasağı yeni anlamıyla sürer: elektrik alanı yalnız HESAPLANAN mV/m değeridir (ölçüm göstergesi olan V/m yok),
«canlı» yalnız «Canlı seans» görünümünün adıdır (bağsız «Canlı» rozeti yok). Uyumluluk iddiası yasağı AYNEN. Yazılması zorunlu cümle:
«Hesaplanmış değerlerdir, cihaz ölçümü değildir. Seans ayarı önermez.» — iki dilde.

Bu modül hem kapı testinin (kaynak) hem derleme betiğinin (sevk edilen `dist`) ORTAK ölçütüdür: `dist` depoda takipsizdir
(yerelde derlenir) — kaynak düzeltilse de bayat bir `dist` eski iddiaları pakete taşırdı. Spec, gömmeden önce bunu çağırır.
"""

from __future__ import annotations

import re
from pathlib import Path

#: (ad, desen) — sevk edilen metinde GEÇMEMELİ.
YASAKLI_IDDIALAR: tuple[tuple[str, re.Pattern], ...] = (
    ("ISO 13485 uyumluluk iddiası", re.compile(r"ISO\s*13485", re.IGNORECASE)),
    ("'tek DEMA cihazı' iddiası", re.compile(r"\btek\s+DEMA\b", re.IGNORECASE)),
    ("V/m E-alan göstergesi (yalnız hesaplanan mV/m yazılır)", re.compile(r"(?<!m)V/m")),
    (
        "bağsız 'Canlı' rozeti (yalnız «Canlı seans» görünümü)",
        re.compile(r"Canl[ıi]\b(?!\s+seans|: bobinlerin şu anki)"),
    ),
    ("uygulama dışına ileti / kod katkısı bağlantısı", re.compile(r"wa\.me/|github\.(?:com|io)/", re.IGNORECASE)),
)
#: Sevk edilen Studio'da BULUNMASI ZORUNLU cümle (Y812, iki dil).
ZORUNLU_ETIKET = "Hesaplanmış değerlerdir, cihaz ölçümü değildir. Seans ayarı önermez."
ZORUNLU_ETIKET_EN = "These are calculated values, not device measurements. They do not suggest session settings."

_METIN_UZANTILARI = {".html", ".js", ".mjs", ".css", ".json", ".tsx", ".ts"}


def metin_dosyalari(dizin: Path) -> list[Path]:
    return sorted(p for p in Path(dizin).rglob("*") if p.is_file() and p.suffix.lower() in _METIN_UZANTILARI)


def denetle(dizin: Path) -> list[str]:
    """Dizindeki metin dosyalarında yasaklı iddiaları ve zorunlu cümlelerin YOKLUĞUNU listeler (boş liste = temiz)."""
    sorunlar: list[str] = []
    eksik = {ZORUNLU_ETIKET, ZORUNLU_ETIKET_EN}
    for p in metin_dosyalari(dizin):
        metin = p.read_text(encoding="utf-8", errors="replace")
        eksik -= {etiket for etiket in eksik if etiket in metin}
        for ad, desen in YASAKLI_IDDIALAR:
            if desen.search(metin):
                sorunlar.append(f"{p.name}: {ad}")
    sorunlar += [f"zorunlu etiket yok: '{etiket}'" for etiket in sorted(eksik)]
    return sorunlar

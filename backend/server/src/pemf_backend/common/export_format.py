# -*- coding: utf-8 -*-
"""DIŞA AKTARILAN DOSYANIN BİÇİMİ — CSV ayracı / ondalığı ve dosya adı (BG10 · BG21).

BG10: "Excel olarak indir" dosyası virgül ayraçlıydı. Türkçe Windows'ta liste ayracı ";" ve ondalık "," olduğu için Excel her satırı tek
hücreye yığıyordu. Kural: rapor dili TR → ayraç ";" ve ondalık virgül, EN → "," ve nokta. `sep=;` satırı KULLANILMAZ: Excel o satırı
görünce BOM'u yok sayıp Türkçe harfleri bozuyor.
BG21: dosya adı kimin, hangi günün dosyası olduğunu söyler ("PEMF_Rapor_Boncuk_2026-12-28.pdf").

⚠️ YAPRAK MODÜL: yalnız stdlib + `common.translate` + `common.removed_value`."""

from __future__ import annotations

import csv
import re
import unicodedata
from datetime import date, datetime
from urllib.parse import quote

from pemf_backend.common import translate as ceviri
from pemf_backend.common.removed_value import is_removed

#: Dosya adına giren hasta / örnek adının azami uzunluğu.
NAME_LIMIT = 40


def csv_safe(value) -> str:
    """CSV formula-injection koruması (OWASP): Excel / LibreOffice '=', '+', '-', '@', TAB, CR ile başlayan hücreyi FORMÜL sanıp
    çalıştırır (komut yürütme / veri sızdırma). Başına ' eklenir, hücre metin kalır."""
    s = "" if value is None else str(value)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


class CsvWriter:
    """`csv.writer` + dilin ayracı / ondalığı. Dil KURULUŞTA belirlenir: seans boyunca yazılan dosya yarıda biçim değiştirmez."""

    def __init__(self, stream, lang: str | None = None):
        self._comma = (ceviri.gecerli_dil(lang) or ceviri.etkin_dil()) == "tr"
        self._writer = csv.writer(stream, delimiter=";" if self._comma else ",")

    def number(self, value) -> str:
        """Sayı ya da sayılardan oluşan metin ("25.0/50.0", "7.8–100") → ondalığı dilin ayracıyla."""
        s = "" if value is None else str(value)
        return s.replace(".", ",") if self._comma else s

    def writerow(self, cells) -> None:
        """Ondalıklı sayı hücreleri kendiliğinden çevrilir; metin, tarih ve tam sayı AYNEN."""
        self._writer.writerow([self.number(c) if isinstance(c, float) else c for c in cells])


def _day(value) -> str:
    """Tarih / "YYYY-MM-DD…" metni → "YYYY-MM-DD"; çözülemezse bugün."""
    if isinstance(value, (date, datetime)):
        return value.strftime("%Y-%m-%d")
    m = re.match(r"\d{4}-\d{2}-\d{2}", str(value or ""))
    return m.group(0) if m else datetime.now().strftime("%Y-%m-%d")


def _name_part(text) -> str:
    """Hasta / örnek adı → dosya adı parçası: harf ve rakam kalır (Türkçe harfler dahil), geri kalan her şey (boşluk, yol ayracı, emoji)
    tek "_" olur."""
    words = re.findall(r"[^\W_]+", unicodedata.normalize("NFC", str(text or "")))
    return "_".join(words)[:NAME_LIMIT].strip("_")


def file_name(kind: str, extension: str, *, names=(), count: int | None = None, day=None, number=None) -> str:
    """BG21: "<tür>_<hasta>[_<n>_seans]_<tarih>[_<no>].<uzantı>". `kind`: `gecmis.dosyaAdi.<kind>` anahtarı. `names`: dosyadaki kayıtların
    adları — hepsi AYNI ad ise ada yazılır, karışıksa (ya da ad yoksa) yazılmaz. `count` 1'den büyükse kaç seans olduğu da yazılır."""
    parts = [ceviri.t(f"gecmis.dosyaAdi.{kind}")]
    different = {"" if is_removed(n) else _name_part(n) for n in names}
    if len(different) == 1:
        parts.append(different.pop())
    if count is not None and count > 1:
        parts.append(ceviri.t("gecmis.dosyaAdi.seansSayisi", count=count))
    parts.append(_day(day))
    if number is not None:
        parts.append(str(number))
    return "_".join(p for p in parts if p) + "." + extension


def content_disposition(name: str) -> str:
    """`Content-Disposition` başlığı: ASCII ad tırnaklı, Türkçe harfli ad RFC 5987 ile (`FileResponse` ile aynı kural)."""
    encoded = quote(name)
    return f'attachment; filename="{name}"' if encoded == name else f"attachment; filename*=utf-8''{encoded}"

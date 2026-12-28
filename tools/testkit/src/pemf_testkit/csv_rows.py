# -*- coding: utf-8 -*-
"""Dışa aktarılan CSV'yi satırlara böler (ürün: `common/export_format.CsvWriter`).

Ayraç dile bağlıdır (TR ";" · EN ","); burada dosyanın ayraç taşıyan İLK satırından okunur. Ayracın kendisini SINAYAN test bunu kullanmaz:
`backend/server/tests/test_exported_csv_and_file_names.py` ayracı ve ondalığı sabit değerle denetler."""

from __future__ import annotations

import csv
import io


def csv_rows(data: bytes | str) -> list[list[str]]:
    text = data.decode("utf-8-sig") if isinstance(data, bytes) else data.removeprefix("\ufeff")
    first = next((line for line in text.splitlines() if ";" in line or "," in line), "")
    return list(csv.reader(io.StringIO(text), delimiter=";" if ";" in first else ","))

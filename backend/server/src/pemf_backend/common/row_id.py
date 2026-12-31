# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Kayıt numarasının sınırı: SQLite 64 bitten büyük sayı tutamaz (`OverflowError`). Öyle bir numara hiçbir kayda ait olamaz → istek 422 alır,
sunucu hatası ya da «veri tabanı yanıt vermiyor» değil. −1: anahtar kümesiyle okuyan yerler numaranın bir fazlasını sorar."""

from __future__ import annotations

from typing import Annotated

from fastapi import Path, Query
from pydantic import Field

MAX_ROW_ID = 2**63 - 2

RowId = Annotated[int, Path(ge=-MAX_ROW_ID, le=MAX_ROW_ID)]
#: Aynı sınır, sorgu parametresinde (sayfa boyu, kaçıncı kayıttan sonrası) ve istek gövdesinde.
QueryNumber = Annotated[int, Query(ge=-MAX_ROW_ID, le=MAX_ROW_ID)]
BodyRowId = Annotated[int, Field(ge=-MAX_ROW_ID, le=MAX_ROW_ID)]


def parse_row_ids(text: str) -> list[int]:
    """ "3,1,2" → [3, 1, 2]; sayı olmayan ya da hiçbir kayda ait olamayacak numara → ValueError."""
    ids = [int(x.strip()) for x in text.split(",") if x.strip()]
    if any(abs(i) > MAX_ROW_ID for i in ids):
        raise ValueError("kayıt numarası sınırın üstünde")
    return ids

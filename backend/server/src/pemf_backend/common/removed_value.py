# -*- coding: utf-8 -*-
"""SİLİNMİŞ DEĞERİN OKUNUR HÂLİ — saklama süresi dolan ya da kimliği silinen kayıtta ad ve not yerine DB'de bir işaret durur (`thdb_pii`).

Rapora, CSV'ye ve dosya adına işaret değil ne olduğu yazılır (arayüzdeki eşi `utils/removedValue.ts`). DB'deki değer DEĞİŞMEZ.

⚠️ YAPRAK MODÜL: yalnız `common.translate` ve onu kullanan `common.session_reaction`."""

from __future__ import annotations

from pemf_backend.common import translate as ceviri
from pemf_backend.common.session_reaction import translate_reactions

#: Ad / not yerine saklanan işaretler (TEK kaynak; `thdb_pii` maskelenecek satırı bunlara bakarak seçer).
MARKS = ("[REDACTED]", "[ANONIM]")


def is_removed(value) -> bool:
    return str(value or "").strip() in MARKS


def name_text(value):
    """Kişi / örnek adı: silinmişse "Ad silindi", değilse değer AYNEN."""
    return ceviri.t("gecmis.adSilindi") if is_removed(value) else value


def note_text(value):
    """Seansın notu: silinmişse "Not silindi", değilse değer; başındaki hasta tepkisi okuyanın dilinde."""
    return ceviri.t("gecmis.notSilindi") if is_removed(value) else translate_reactions(value)

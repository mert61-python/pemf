# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Seans sonundaki hasta tepkisi okuyanın dilinde. Kayda Türkçesi yazılır (veri; değişmez): «Sakinleşti, Uyudu — serbest yazı». Arayüzdeki eşi
`utils/sessionReaction.ts`.

⚠️ YAPRAK MODÜL: yalnız `common.translate`."""

from __future__ import annotations

from pemf_backend.common import translate as ceviri

SEPARATOR = " — "


def _labels() -> dict[str, str]:
    return {
        "Sakinleşti": ceviri.t("gecmis.tepki.sakinlesti"),
        "Hareket etti": ceviri.t("gecmis.tepki.hareketEtti"),
        "Uyudu": ceviri.t("gecmis.tepki.uyudu"),
        "Endişeli": ceviri.t("gecmis.tepki.endiseli"),
        "Tepki yok": ceviri.t("gecmis.tepki.tepkiYok"),
        "Rahatsızlık": ceviri.t("gecmis.tepki.rahatsizlik"),
    }


def translate_reactions(note):
    """Notun başındaki tepkiler etkin dilde; serbest yazı, bilinmeyen söz ve boş değer aynen."""
    if not note:
        return note
    head, sep, rest = str(note).partition(SEPARATOR)
    labels, items = _labels(), head.split(", ")
    if not all(x in labels for x in items):
        return note
    return ", ".join(labels[x] for x in items) + sep + rest

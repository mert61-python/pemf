# -*- coding: utf-8 -*-
"""`test_stm_ack_firmwareden_TURETILIR` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import re

import pytest

from pemf_testkit import kok
from pemf_testkit.c_soyucu import c_soy

KOK = kok()
MAIN_C = KOK / "firmware" / "stm32_pemf" / "Core" / "Src" / "main.c"
_DIZE = r'"((?:[^"\\]|\\.)*)"'


def ack_bicimi(src: str) -> dict:
    """Yorumu soyulmuş main.c'den ACK biçimi: 4 grup etiketi, değer ayracı, kip etiketi."""
    soy = c_soy(src)
    m = re.search(r"static\s+const\s+char\s*\*\s*const\s+ack_etiket\s*\[\s*4\s*\]\s*=\s*\{(.*?)\}\s*;", soy, re.S)
    assert m, "main.c'de (yorum dışı) `ack_etiket[4]` dizisi yok — ACK biçimi değişmiş"
    etiketler = re.findall(_DIZE, m.group(1))
    assert len(etiketler) == 4, f"ack_etiket 4 öğe değil: {etiketler}"
    ayrac = re.search(
        r"if\s*\(\s*ai\s*>\s*0U\s*\)\s*\{\s*len\s*=\s*Coil_AckMetin\(\s*ack_msg\s*,\s*sizeof\(ack_msg\)\s*,\s*len\s*,\s*"
        + _DIZE,
        soy,
    )
    assert ayrac, "değer ayracı çağrısı (yorum dışı) bulunamadı"
    kip = re.search(
        r"Coil_AckMetin\(\s*ack_msg\s*,\s*sizeof\(ack_msg\)\s*,\s*len\s*,\s*" + _DIZE + r"\s*\)\s*;\s*"
        r"len\s*=\s*Coil_AckSayi\(\s*ack_msg\s*,\s*sizeof\(ack_msg\)\s*,\s*len\s*,\s*\(long\)\s*etkin\s*\)",
        soy,
    )
    assert kip, "etkin kip maskesini basan çağrı (yorum dışı) bulunamadı"
    return {"etiketler": etiketler, "ayrac": ayrac.group(1), "kip": kip.group(1)}


def ack_satiri(bicim: dict, gruplar: list[list[int]], maske: int | None) -> str:
    satir = "".join(e + bicim["ayrac"].join(str(v) for v in deg) for e, deg in zip(bicim["etiketler"], gruplar))
    if maske is not None:
        satir += bicim["kip"] + str(maske)
    return satir


@pytest.fixture(scope="module")
def bicim():
    return ack_bicimi(MAIN_C.read_text(encoding="utf-8", errors="replace"))

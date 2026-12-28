# -*- coding: utf-8 -*-
"""`test_esp_firmware_gates_no_comments` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import re

#: Bağlantı DURUMU belirteçleri (mesaj içeriği değil): bunlara koşullu bir dal bobini durdurmamalı.
_AG_DURUMU = re.compile(r"\bWiFi\b|\bwifi\w*|\bmqtt\w*|\bMqtt\w*|\bisConnected\b|\bconnected\s*\(")
_DURDURMA = re.compile(r"\bstop\s*\(|\bCMD_STOP\b")


def _eslesen_kapanis(s: str, i: int, ac: str, kapa: str) -> int:
    """s[i] == ac → eşleşen kapa'nın indeksi (yorumu soyulmuş metin; dize içi parantez ayrıştırmayı bozmaz sayılır)."""
    d = 0
    for j in range(i, len(s)):
        if s[j] == ac:
            d += 1
        elif s[j] == kapa:
            d -= 1
            if d == 0:
                return j
    return len(s) - 1


def ag_kosullu_durdurmalar(soy: str) -> list[str]:
    """`if (<ağ durumu>) <gövde>` — gövde (küme ya da tek deyim) bobini durduruyorsa koşulu döndürür."""
    bulunan = []
    for m in re.finditer(r"\bif\s*\(", soy):
        ac = m.end() - 1
        kapa = _eslesen_kapanis(soy, ac, "(", ")")
        kosul = soy[ac + 1 : kapa]
        if not _AG_DURUMU.search(kosul):
            continue
        k = kapa + 1
        while k < len(soy) and soy[k].isspace():
            k += 1
        govde = (
            soy[k : _eslesen_kapanis(soy, k, "{", "}") + 1] if soy[k : k + 1] == "{" else soy[k : soy.find(";", k) + 1]
        )
        if _DURDURMA.search(govde):
            bulunan.append(" ".join(kosul.split()))
    return bulunan

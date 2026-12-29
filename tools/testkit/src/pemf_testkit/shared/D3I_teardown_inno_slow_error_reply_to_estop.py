# -*- coding: utf-8 -*-
"""`test_D3I_teardown_inno_slow_error_reply_to_estop` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import re
import shutil

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
ISS = KOK / "tools" / "build" / "PEMF_Backend_Setup.iss"
_PS51 = shutil.which("powershell.exe") or shutil.which("powershell")
_PS7 = shutil.which("pwsh")
YORUMLAYICILAR = [
    pytest.param(
        _PS51,
        id="PS5.1",
        marks=pytest.mark.skipif((_PS51 is None) and not capraz.ZORUNLU, reason="Windows PowerShell 5.1 yok"),
    ),
    pytest.param(_PS7, id="pwsh7", marks=pytest.mark.skipif((_PS7 is None) and not capraz.ZORUNLU, reason="pwsh yok")),
]


# ── Inno `[Code]` ikizi (`PemfEstopPortaGonder`) — Pascal `Komut` dizesi çözülür, gölgeli Invoke-RestMethod ile koşar ──────────────
def _inno_komut_govdesi(port: int) -> str:
    g = ISS.read_bytes().decode("utf-8", "replace")
    m = re.search(
        r"procedure PemfEstopPortaGonder\(Port: Integer\);.*?\n  Komut := (.*?);\r?\n  if Exec\('powershell\.exe', Komut",
        g,
        re.S,
    )
    assert m, "Inno PemfEstopPortaGonder Komut ataması bulunamadı (yapı değişti)"
    parca, i, ifade = [], 0, m.group(1)
    jeton = re.compile(r"\s+|\+|'((?:[^']|'')*)'|IntToStr\(Port\)")
    while i < len(ifade):
        j = jeton.match(ifade, i)
        assert j, f"Pascal ifadesi çözülemedi: {ifade[i : i + 60]!r}"
        if j.group(0).startswith("'"):
            parca.append(j.group(1).replace("''", "'"))
        elif j.group(0) == "IntToStr(Port)":
            parca.append(str(port))
        i = j.end()
    komut = "".join(parca)
    c = re.fullmatch(r'-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "(.*)"', komut, re.S)
    assert c and '"' not in c.group(1), f"Inno komut biçimi değişti: {komut[:120]!r}"
    return c.group(1)

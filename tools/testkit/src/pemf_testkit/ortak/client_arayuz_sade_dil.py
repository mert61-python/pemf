# -*- coding: utf-8 -*-
"""`test_client_arayuz_sade_dil` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import re


def _soy(src: str) -> str:
    """HTML/JS yorumlarını söker; string literalleri (ekran metni!) korur."""
    src = re.sub(r"<!--.*?-->", " ", src, flags=re.S)
    src = re.sub(r"/\*.*?\*/", " ", src, flags=re.S)
    # satır yorumları: string içindeki // (ör. "https://") korunmalı → tırnak-bilinçli tarama
    out, i, n, durum = [], 0, len(src), 0  # 0=kod 1=' 2=" 3=` 4=//
    while i < n:
        c, nx = src[i], src[i + 1] if i + 1 < n else ""
        if durum == 0:
            if c == "/" and nx == "/":
                durum = 4
                i += 2
                out.append("  ")
                continue
            if c == "'":
                durum = 1
            elif c == '"':
                durum = 2
            elif c == "`":
                durum = 3
            out.append(c)
        elif durum in (1, 2, 3):
            if c == "\\":
                out.append(c)
                out.append(nx)
                i += 2
                continue
            kapanis = {1: "'", 2: '"', 3: "`"}[durum]
            if c == kapanis:
                durum = 0
            out.append(c)
        else:
            if c == "\n":
                durum = 0
                out.append("\n")
            else:
                out.append(" ")
        i += 1
    return "".join(out)


def _js_dizgeleri(js: str) -> list[str]:
    """Yorumları soyulmuş betikteki '…', "…" ve `…` dizgelerinin içeriği (ters bölü kaçışı bilinçli)."""
    out, i, n = [], 0, len(js)
    while i < n:
        c = js[i]
        if c in "'\"`":
            j, buf = i + 1, []
            while j < n and js[j] != c:
                if js[j] == "\\" and j + 1 < n:
                    buf.append(js[j : j + 2])
                    j += 2
                    continue
                buf.append(js[j])
                j += 1
            out.append("".join(buf))
            i = j + 1
            continue
        i += 1
    return out

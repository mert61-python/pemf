# -*- coding: utf-8 -*-
"""`test_esp8266_CONFIG_SURUMU_izlenen_baslikta_D414` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

from pemf_testkit import kok
from pemf_testkit.c_soyucu import c_soy
from tools.build.secrets_backup import _SW_DOSYALAR

KOK = kok()
ESP_REL = "firmware/esp8266_pemf_coil"


def _git(*a: str) -> str:
    return subprocess.run(
        ["git", *a], cwd=KOK, capture_output=True, text=True, encoding="utf-8", timeout=60, check=True
    ).stdout


def _sir_dosyalari() -> set[str]:
    sw = {s[2:].strip() for s in _git("ls-files", "-v", ESP_REL).splitlines() if s[:1] == "S"}
    return sw | set(_SW_DOSYALAR)


def _oku(rel: str, sirlar: set[str]) -> str:
    if rel in sirlar:
        return _git("show", f"HEAD:{rel}")  # çalışma kopyası (yerel sırlar) OKUNMAZ
    return (KOK / rel).read_text(encoding="utf-8", errors="replace")


def _tanimlar(rel: str, sirlar: set[str], gorulen: set[str]) -> list[tuple[str, str, str]]:
    out: list[tuple[str, str, str]] = []
    for satir in c_soy(_oku(rel, sirlar)).splitlines():
        m = re.match(r'\s*#\s*include\s+"([^"]+)"', satir)
        if m:
            alt = (Path(rel).parent / m.group(1)).as_posix()
            if alt not in gorulen and (alt in sirlar or (KOK / alt).is_file()):
                gorulen.add(alt)
                out += _tanimlar(alt, sirlar, gorulen)
            continue
        m = re.match(r"\s*#\s*define\s+([A-Za-z_]\w*)\s+(\S.*?)\s*$", satir)
        if m:
            out.append((m.group(1), m.group(2), rel))
    return out

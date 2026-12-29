# -*- coding: utf-8 -*-
"""`test_nsis_estop_sign_YLI_A3_3` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import os
import re
from pathlib import Path

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
HOOKS = KOK / "launcher" / "app" / "windows" / "hooks.nsi"


def _estop_komutu(port: int) -> str:
    m = re.search(r"!macro\s+NSIS_HOOK_PREUNINSTALL\b(.*?)!macroend", HOOKS.read_text(encoding="utf-8"), re.DOTALL)
    assert m, "PREUNINSTALL yok"
    satir = next(
        s.strip()
        for s in m.group(1).splitlines()
        if s.strip().startswith("nsExec::ExecToStack") and "kapanis_durdur" in s
    )
    k = re.search(r'-Command "(.*)"\'\s*$', satir)
    assert k, satir[:120]
    return k.group(1).replace("$$", "$").replace("$2", str(port))


def _ps() -> str:
    s = Path(os.environ.get("SystemRoot", r"C:\Windows"))
    for p in (
        s / "SysWOW64" / "WindowsPowerShell" / "v1.0" / "powershell.exe",
        s / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe",
    ):
        if p.is_file():
            return str(p)
    # D5-L TUR 2: erken dönüş + koşulsuz skip ZORUNLU kipte de atlıyordu — araç yokluğu ZORUNLU kipte DÜŞER
    capraz.atla("powershell yok")

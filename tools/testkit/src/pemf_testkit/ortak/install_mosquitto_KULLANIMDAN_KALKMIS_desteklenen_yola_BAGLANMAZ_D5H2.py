# -*- coding: utf-8 -*-
"""`test_install_mosquitto_KULLANIMDAN_KALKMIS_desteklenen_yola_BAGLANMAZ_D5H2` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import ast
from pathlib import Path

from pemf_testkit import kok

KOK = kok()


def _add_scripts() -> list[str]:
    agac = ast.parse((KOK / "tools" / "build" / "make_base_zip.py").read_text(encoding="utf-8"))
    for dugum in ast.walk(agac):
        if isinstance(dugum, ast.Assign) and any(
            isinstance(h, ast.Name) and h.id == "ADD_SCRIPTS" for h in dugum.targets
        ):
            return [e.value for e in dugum.value.elts if isinstance(e, ast.Constant)]
    raise AssertionError("aparat: tools/build/make_base_zip.py içinde ADD_SCRIPTS ataması bulunamadı")


_YORUM = {".rs": "//", ".py": "#", ".yml": "#", ".yaml": "#", ".iss": ";", ".nsi": ";", ".nsh": ";"}


def _kod_satirlari(p: Path) -> list[tuple[int, str]]:
    """Satır yorumu (ve Inno / Rust `//`) soyulmuş satırlar — yorumdaki söz çağrı sayılmaz."""
    on = _YORUM.get(p.suffix.lower(), "#")
    cikti = []
    for i, s in enumerate(p.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
        g = s.strip()
        if g.startswith(on) or g.startswith("//"):
            continue
        cikti.append((i, s))
    return cikti

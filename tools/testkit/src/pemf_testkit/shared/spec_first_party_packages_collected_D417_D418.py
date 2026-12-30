# -*- coding: utf-8 -*-
"""`test_spec_first_party_packages_collected_D417_D418` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
SPEC = KOK / "tools" / "build" / "PEMF_Backend_onedir.spec"
BIRINCI_TARAF = (
    "pemf_backend",
    "pemf_backend.api",
    "pemf_backend.ai",
    "pemf_backend.cabin",
    "pemf_backend.field",
    "pemf_backend.device",
    "pemf_backend.session",
    "pemf_backend.security",
    "pemf_backend.database",
    "pemf_backend.maintenance",
    "pemf_backend.reports",
    "pemf_backend.update",
    "pemf_backend.network",
    "pemf_backend.modules",
    "pemf_backend.common",
    "pemf_backend.simulation",
    "pemf_ai",
)
_SURUCU = r'''
import json, os, sys, types
spec, cikti = sys.argv[1], sys.argv[2]
birinci = set(json.loads(os.environ["BIRINCI_TARAF"]))
bos_donsun = os.environ.get("BOS_DONSUN", "")
from PyInstaller.utils import hooks as _gercek
def _bos(*a, **k):
    return []
def _hepsi(*a, **k):
    return ([], [], [])
cagrilar = []
def _collect_submodules(pkg, *a, **k):
    if pkg not in birinci:
        # 4B-2.9: spec pickle-zorunlu üçüncü-taraf paket (sklearn) boşsa durur → sahte toplayıcı üçüncü-taraf için boş OLMAYAN liste
        return [pkg + "._sahte"]
    taraf = "ai" if pkg.split(".")[0] == "pemf_ai" else "server"
    hedef = os.path.normcase(os.path.normpath(os.path.join(os.getcwd(), "backend", taraf, "src")))
    cagrilar.append([pkg, any(os.path.normcase(os.path.normpath(p)) == hedef for p in sys.path)])
    if pkg == bos_donsun:
        return []
    return _gercek.collect_submodules(pkg, *a, **k)
hooks = types.ModuleType("PyInstaller.utils.hooks")
hooks.collect_data_files = hooks.collect_dynamic_libs = hooks.copy_metadata = _bos
hooks.collect_all = _hepsi
hooks.collect_submodules = _collect_submodules
sys.modules["PyInstaller.utils.hooks"] = hooks
yakalanan = {}
class Analysis:
    def __init__(self, scripts, **kw):
        yakalanan["hidden"] = list(kw.get("hiddenimports", []))
        self.datas = [(os.path.join(d, os.path.basename(s)), s, "DATA") for s, d in kw.get("datas", [])]
        self.pure, self.scripts, self.binaries, self.zipfiles = [], [], [], []
class _Bos:
    def __init__(self, *a, **k):
        pass
g = {"__name__": "__main__", "__file__": spec, "Analysis": Analysis, "PYZ": _Bos, "EXE": _Bos, "COLLECT": _Bos}
exec(compile(open(spec, encoding="utf-8").read(), spec, "exec"), g)
yakalanan["cagrilar"] = cagrilar
json.dump(yakalanan, open(cikti, "w", encoding="utf-8"), ensure_ascii=False)
'''


def _kos(tmp_path: Path, bos_donsun: str = "") -> tuple[subprocess.CompletedProcess, dict]:
    surucu, cikti = tmp_path / "surucu.py", tmp_path / "cikti.json"
    surucu.write_text(_SURUCU, encoding="utf-8")
    env = {**os.environ, "BIRINCI_TARAF": json.dumps(BIRINCI_TARAF), "BOS_DONSUN": bos_donsun, "PEMF_EMBED_MODELS": "0"}
    p = subprocess.run(
        [sys.executable, str(surucu), str(SPEC), str(cikti)],
        cwd=str(KOK),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        timeout=600,
    )
    return p, (json.loads(cikti.read_text(encoding="utf-8")) if cikti.exists() else {})

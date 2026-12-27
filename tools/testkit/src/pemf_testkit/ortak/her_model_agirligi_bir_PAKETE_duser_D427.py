# -*- coding: utf-8 -*-
"""`test_her_model_agirligi_bir_PAKETE_duser_D427` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys

import pytest

from pemf_testkit import kok

KOK = kok()
SPEC = KOK / "tools" / "build" / "PEMF_Backend_onedir.spec"
_SURUCU = r'''
import json, os, sys, types
spec, cikti = sys.argv[1], sys.argv[2]
def _bos(*a, **k):
    return []
def _hepsi(*a, **k):
    return ([], [], [])
hooks = types.ModuleType("PyInstaller.utils.hooks")
hooks.collect_data_files = hooks.collect_dynamic_libs = hooks.copy_metadata = _bos
# D4.17: spec birinci-taraf paket toplaması BOŞ dönerse derlemeyi durdurur → sahte toplayıcı boş olmayan liste döner
# (bu sürücü datas'ı ölçer; gizli içe aktarmayı test_spec_BIRINCI_TARAF_paketleri_TOPLANIR_D417_D418 ölçer).
hooks.collect_submodules = lambda pkg, *a, **k: [pkg + '._sahte']
hooks.collect_all = _hepsi
pi, ut = types.ModuleType("PyInstaller"), types.ModuleType("PyInstaller.utils")
pi.utils, ut.hooks = ut, hooks
sys.modules.update({"PyInstaller": pi, "PyInstaller.utils": ut, "PyInstaller.utils.hooks": hooks})
yakalanan = {}
class Analysis:
    def __init__(self, scripts, **kw):
        yakalanan["datas"] = [[os.fspath(s), d] for s, d in kw.get("datas", [])]
        self.datas = [(os.path.join(d, os.path.basename(s)), s, "DATA") for s, d in kw.get("datas", [])]
        self.pure, self.scripts, self.binaries, self.zipfiles = [], [], [], []
class _Bos:
    def __init__(self, *a, **k):
        pass
g = {"__name__": "__main__", "__file__": spec, "Analysis": Analysis, "PYZ": _Bos, "EXE": _Bos, "COLLECT": _Bos}
exec(compile(open(spec, encoding="utf-8").read(), spec, "exec"), g)
json.dump(yakalanan, open(cikti, "w", encoding="utf-8"), ensure_ascii=False)
'''


def _mmz():
    """make_model_zip içe aktarımı yan etkisiz (modül docstring'i); tablo TEK KAYNAK olarak okunur."""
    s = importlib.util.spec_from_file_location("_mmz_d427", KOK / "tools" / "build" / "make_model_zip.py")
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    return m


@pytest.fixture(scope="module")
def spec_datas(tmp_path_factory) -> list[tuple[str, str]]:
    d = tmp_path_factory.mktemp("spec_d427")
    surucu, cikti = d / "surucu.py", d / "cikti.json"
    surucu.write_text(_SURUCU, encoding="utf-8")
    p = subprocess.run(
        [sys.executable, str(surucu), str(SPEC), str(cikti)],
        cwd=str(KOK),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
    )
    assert p.returncode == 0 and cikti.exists(), (
        f"spec koşmadı (rc={p.returncode}):\n{p.stdout[-1500:]}\n{p.stderr[-1500:]}"
    )
    return [(s, d.replace("\\", "/")) for s, d in json.loads(cikti.read_text(encoding="utf-8"))["datas"]]

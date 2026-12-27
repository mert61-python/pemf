# -*- coding: utf-8 -*-
"""`test_katmanli_yayin_Y30_SUITI_once_kosar_4A_devir4` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

from pemf_testkit.ortak.make_manifest import ONCEKI
from pemf_testkit.ortak.yayin_oncesi_suit_Y30_D410 import BETIKLER, _pwsh_gerekli

SURUM = "9.9.9-y30"


def _kos(tmp_path: Path, kirmizi: bool) -> tuple[subprocess.CompletedProcess, dict]:
    pwsh = _pwsh_gerekli()
    hedef = tmp_path / "suit"
    hedef.mkdir()
    (hedef / "pytest.ini").write_text("[pytest]\n", encoding="utf-8")
    govde = (
        "def test_kirmizi():\n    assert False, 'Y30-KIRMIZI'\n" if kirmizi else "def test_yesil():\n    assert True\n"
    )
    (hedef / "test_y30_katmanli.py").write_text(govde, encoding="utf-8")
    paket = tmp_path / "paket"
    paket.mkdir()
    (paket / "manifest.json").write_text(json.dumps(ONCEKI), encoding="utf-8")
    argumanlar = f"--dir,{paket},--version,{SURUM},--tag,client-app-v{SURUM},--repo,ornek/pemf-update"
    # 4B-3.4: sentetik -Hedef/-PytestOnek kancası yalnız açık denetim bayrağıyla kabul edilir.
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1", PEMF_Y30_DENETIM_KANCASI="1")
    r = subprocess.run(
        [pwsh, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(BETIKLER / "katmanli_yayin_hazirla.ps1"),
         f"-ManifestArgs:{argumanlar}", "-Python", sys.executable, "-PytestOnek", f"{sys.executable},-m,pytest", "-Hedef", str(hedef)],
        cwd=tmp_path, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=600,
    )  # fmt: skip
    return r, json.loads((paket / "manifest.json").read_text(encoding="utf-8"))

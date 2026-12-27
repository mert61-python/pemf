# -*- coding: utf-8 -*-
"""`test_build_AI_kapisi_KENDI_SURECINE_bagli_ve_kapi_kosullari_D428` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

PWSH = shutil.which("pwsh")
_ORTAM = {**os.environ, "POWERSHELL_TELEMETRY_OPTOUT": "1", "POWERSHELL_UPDATECHECK": "Off"}


def _pwsh(surucu: Path, *argumanlar: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [PWSH, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(surucu), *argumanlar],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=_ORTAM,
        timeout=300,
    )

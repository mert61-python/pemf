# -*- coding: utf-8 -*-
"""`test_gitleaks_config_compiles` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import subprocess
from pathlib import Path

from pemf_testkit import gitleaks_binary, kok

_KOK = kok()
_CONFIG = _KOK / "tools/ci/gitleaks/.gitleaks.toml"


def _bulgu_sayisi(tmp_path: Path, icerik: str) -> int:
    """Verilen metni gecici bir .py dosyasina yazip depo config'iyle tarar (ikili: tools/testkit/src/pemf_testkit/gitleaks_binary.py, D3.02)."""
    ikili = gitleaks_binary.gerekli()
    kaynak = tmp_path / "ornek.py"
    kaynak.write_text(icerik, encoding="utf-8")
    rapor = tmp_path / "rapor.json"
    r = subprocess.run(
        [
            ikili,
            "detect",
            "--config",
            str(_CONFIG),
            "--no-git",
            "--no-banner",
            "--redact",
            "-s",
            str(kaynak),
            "--report-format",
            "json",
            "--report-path",
            str(rapor),
        ],
        capture_output=True,
        text=True,
        timeout=180,
        encoding="utf-8",
        errors="replace",
    )
    # 4A-1.8 (A1 incelemesi): eskiden rapor yoksa 0 dönülüyordu — "gitleaks koşmadı" = "0 bulgu" (where.exe ile YANLIS_ALARM testi
    # geçiyordu). Tarama tamamlanmadıysa ölçüm yok: DÜŞ.
    assert r.returncode in (0, 1) and rapor.exists(), (
        f"gitleaks taramayı TAMAMLAMADI (rc={r.returncode}, rapor={rapor.exists()}): {((r.stdout or '') + (r.stderr or ''))[:600]}"
    )
    import json as _json

    return len(_json.loads(rapor.read_text(encoding="utf-8") or "[]"))

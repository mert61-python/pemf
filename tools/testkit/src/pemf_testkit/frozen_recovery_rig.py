# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DONMUŞ EXE BENZETİMİ — `PEMF_Backend.exe --kurtarma` yolunun içe aktarma + çalıştırma kolu (D2.35 · D2.75).

PyInstaller derlemesi YOK. `backend/server/src/pemf_backend/recovery.py` depo DIŞINDAKİ bir paket dizinine (`<tmp>/paket/pemf_backend/`) kopyalanır; alt süreçte
`sys.frozen = True`, `sys._MEIPASS = <paket>`. Paketlenmiş modüller (`utils`, `database`) için YALNIZ `backend/server/src` sys.path'e
eklenir (PYZ benzetimi); depo kökü sys.path'te YOKTUR — aracın kendisi eklerse ölçülür. Ardından GERÇEK `backend_service._kurtarma_mi`
ile aynı biçimde `pemf_backend.recovery.main(argv)` çağrılır.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from pemf_testkit import kok
from pemf_testkit.script_subprocess import kostur, yalitik_ortam

DEPO = kok()

_SURUCU = r"""
import json, sys
from pathlib import Path
PAKET, BACKEND, DEPO = {paket!r}, {backend!r}, {depo!r}
sys.frozen = True
sys._MEIPASS = PAKET
sys.path.insert(0, PAKET)
sys.path.append(BACKEND)
sonuc = {{}}
try:
    import pemf_backend.recovery as k
    sonuc["ice_aktarma"] = "tamam"
    sonuc["open_envelope"] = hasattr(k, "open_envelope")
    sonuc["depo_koku_yolda"] = any(p and Path(p).resolve() == Path(DEPO).resolve() for p in sys.path)
    try:
        sonuc["rc"] = k.main({argv!r})
    except SystemExit as e:
        sonuc["rc"] = e.code
except BaseException as e:
    sonuc["kacan"] = type(e).__name__ + ": " + str(e)[:300]
print("SONUC " + json.dumps(sonuc, default=str))
"""


def donmus_kurtarma_kos(tmp_path: Path, argv: list[str]) -> tuple[dict, str]:
    """`argv`i donmuş benzetimde `pemf_backend.recovery.main`e verir → (SONUC sözlüğü, tüm çıktı)."""
    paket = tmp_path / "paket"
    shutil.copytree(
        DEPO / "backend" / "server" / "src" / "pemf_backend",
        paket / "pemf_backend",
        ignore=shutil.ignore_patterns("__pycache__"),
        dirs_exist_ok=True,
    )
    surucu = tmp_path / "donmus_surucu.py"
    surucu.write_text(
        _SURUCU.format(
            paket=str(paket), backend=str(DEPO / "backend" / "server" / "src"), depo=str(DEPO), argv=list(argv)
        ),
        encoding="utf-8",
    )
    p = kostur([str(surucu)], cwd=tmp_path, env=yalitik_ortam(tmp_path / "ev"), sure=120)
    for satir in p.stdout.splitlines():
        if satir.startswith("SONUC "):
            return json.loads(satir[len("SONUC ") :]), p.stdout + p.stderr
    raise AssertionError(f"donmuş sürücü sonuç basmadı (rc={p.returncode}):\n{(p.stdout + p.stderr)[-1500:]}")

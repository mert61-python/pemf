# -*- coding: utf-8 -*-
"""`test_encrypted_module_knows_file_path_D413` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import textwrap
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
SIFRELEYICI = KOK / "tools" / "build" / "encrypt_sources.py"
BACKEND = KOK / "backend" / "server" / "src" / "pemf_backend"
PAROLA = "d413-test-parolasi"
_YOL_MODULU = """
from pathlib import Path

from . import yardimci

KOK = Path(__file__).resolve().parent
VERI = (KOK / "esik_degerleri.txt").read_text(encoding="utf-8").strip()
YARDIMCI = yardimci.AD
"""
_ICE_AKTAR = """
import json, sys
internal, backend, cikti = sys.argv[1], sys.argv[2], sys.argv[3]
sys.path[:0] = [internal, backend]
from pemf_backend.security import encrypted_import as ei
kurulu = ei.install()
sonuc = {"kurulu": kurulu}
try:
    import pemf_ai.yol_paketi.yol_modulu as m
    sonuc.update(file=m.__file__, kok=str(m.KOK), veri=m.VERI, yardimci=m.YARDIMCI,
                 has_location=m.__spec__.has_location, origin=m.__spec__.origin,
                 yardimci_file=getattr(sys.modules["pemf_ai.yol_paketi.yardimci"], "__file__", None))
except Exception as e:
    sonuc["hata"] = f"{type(e).__name__}: {e}"
json.dump(sonuc, open(cikti, "w", encoding="utf-8"), ensure_ascii=False)
"""


def _sifreli_dist(tmp_path: Path) -> Path:
    paket = tmp_path / "dist" / "PEMF_Backend" / "_internal" / "pemf_ai" / "yol_paketi"
    paket.mkdir(parents=True)
    (paket.parent / "__init__.py").write_text("", encoding="utf-8")
    (paket / "__init__.py").write_text("", encoding="utf-8")
    (paket / "yol_modulu.py").write_text(textwrap.dedent(_YOL_MODULU).lstrip(), encoding="utf-8")
    (paket / "yardimci.py").write_text("AD = 'yardimci-sifreli'\n", encoding="utf-8")
    (paket / "esik_degerleri.txt").write_text("0.42\n", encoding="utf-8")
    ortam = {**os.environ, "PEMF_SOURCE_KEY": PAROLA, "PYTHONIOENCODING": "utf-8"}
    r = subprocess.run(
        [sys.executable, str(SIFRELEYICI), "--dist", str(tmp_path / "dist" / "PEMF_Backend"), "--verify"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=ortam,
        timeout=300,
    )
    assert r.returncode == 0, f"encrypt_sources düştü:\n{r.stdout[-1500:]}\n{r.stderr[-1500:]}"
    assert sorted(p.name for p in paket.iterdir()) == [
        "__init__.py",
        "esik_degerleri.txt",
        "yardimci.pyenc",
        "yol_modulu.pyenc",
    ], f"şifreleme beklenen ağacı üretmedi: {sorted(p.name for p in paket.iterdir())}"
    return paket


def _ice_aktar(tmp_path: Path, paket: Path) -> dict:
    surucu, cikti = tmp_path / "ice_aktar.py", tmp_path / "sonuc.json"
    surucu.write_text(_ICE_AKTAR, encoding="utf-8")
    ortam = {k: v for k, v in os.environ.items() if k not in ("PYTHONPATH", "PEMF_SOURCE_KEY")}
    ortam["PEMF_SOURCE_KEY"] = PAROLA
    r = subprocess.run(
        [sys.executable, "-B", str(surucu), str(paket.parents[1]), str(BACKEND.parent), str(cikti)],
        cwd=str(tmp_path),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=ortam,
        timeout=300,
    )
    assert cikti.exists(), f"içe aktarma sürücüsü sonuç yazmadı (rc={r.returncode}):\n{r.stderr[-1500:]}"
    return json.loads(cikti.read_text(encoding="utf-8"))

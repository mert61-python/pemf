# Author: mertaygn, cglrgrkn
"""Y812 (2.4.5) — Simülasyon sekmesinin alan dosyası (`frontend/dema-simulator/unit-fields/`) Python süitinden de denetlenir.

Denetim node'un kendi koşucusuyla koşar (paket kurulumu istemez): B Biot–Savart ile, E Faraday ve akım korunumuyla karşılaştırılır; bobin
tablosu, sıfır akım, bozuk dosya ve değişen sahne de oradadır.
"""

from __future__ import annotations

import re
import shutil
import subprocess

from pemf_testkit import kok

FOLDER = kok() / "frontend" / "dema-simulator" / "unit-fields"


def test_field_file_obeys_physics_and_matches_the_cabinet():
    node = shutil.which("node")
    assert node, "node gerekli (alan dosyası denetimi)"
    run = subprocess.run([node, "--test", "unit-fields.test.mjs"], cwd=FOLDER, capture_output=True, text=True,
                         encoding="utf-8", errors="replace", timeout=300)  # fmt: skip
    output = run.stdout + run.stderr
    assert run.returncode == 0, output[-4000:]
    passed = re.search(r"pass (\d+)", output)
    assert passed and int(passed.group(1)) >= 7, output[-800:]

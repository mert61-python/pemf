# Author: mertaygn, cglrgrkn
"""Y812 (2.4.5) — Simülasyon sayfasının kendi testleri (`frontend/dema-simulator`, `npm test`) Python süitinden de koşar.

Uyarlama katmanının testleri node ile koşar: derleme yamaları / sözlük / dış bağlantı kapısı, canlı seans hesabı, Elmer akışı, alan kaynağı
ve hocanın kendi testleri. Bu sarmalayıcı onları ürün kapısına bağlar; paketleri kurulmamış ağaçta (`npm ci`) gerekçeyle atlanır.
"""

from __future__ import annotations

import re
import shutil
import subprocess

from pemf_testkit import cross as capraz
from pemf_testkit import kok

DEMA = kok() / "frontend" / "dema-simulator"


def test_studio_adapter_and_upstream_tests_pass():
    capraz.atla_yoksa("frontend/dema-simulator/node_modules/vite")
    run = subprocess.run(
        [shutil.which("node") or "node", "tools/run-tests.mjs"],
        cwd=DEMA, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300,
    )  # fmt: skip
    output = run.stdout + run.stderr
    assert run.returncode == 0, output[-4000:]
    passed = re.search(r"pass (\d+)", output)
    assert passed and int(passed.group(1)) >= 50, f"testlerin tamamı koşmadı: {output[-800:]}"

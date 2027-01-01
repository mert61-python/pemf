# -*- coding: utf-8 -*-
"""`test_make_base_zip_single_truth` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

import os
import subprocess
import sys
from pathlib import Path

from pemf_testkit import kok
from pemf_testkit.web_bundle import web_yaz

GUII = kok()
BETIK = GUII / "tools" / "build" / "make_base_zip.py"


def _sahte_dist(kok: Path) -> Path:
    """Betiğin YAPI DOĞRULAMA kapılarını geçen en küçük frozen-build taklidi."""
    d = kok / "dist" / "PEMF_Backend"
    (d / "_internal" / "pemf_ai").mkdir(parents=True)
    (d / "_internal" / "frontend" / "dist").mkdir(parents=True)
    (d / "_internal" / "bin" / "mosquitto").mkdir(parents=True)
    (d / "_internal" / "torch").mkdir(parents=True)
    (d / "_internal" / "ai_models").mkdir(parents=True)

    (d / "PEMF_Backend.exe").write_bytes(b"EXE-v1")
    (d / "_internal" / "pemf_ai" / "model.pyd").write_bytes(b"PYD")
    (d / "_internal" / "pemf_ai" / "__init__.py").write_text("", encoding="utf-8")  # kasıtlı muaf
    web_yaz(d / "_internal" / "frontend" / "dist")
    (d / "_internal" / "bin" / "mosquitto" / "mosquitto.exe").write_bytes(b"MOSQ")
    (d / "_internal" / "torch" / "lib.dll").write_bytes(b"TORCH" * 100)
    (d / "_internal" / "ai_models" / "buyuk.onnx").write_bytes(b"MODEL")  # HARİÇ olmalı
    # ÇEKİRDEK ORTAK MODEL (2026-08-10): `inference_cat_organ` AI Pro'nun organ lokalizasyonunu
    # çalıştırır ve `home.zip` içindeydi → "Veteriner" profili "Ev Sahibi"ne BAĞIMLIYDI. Artık
    # çekirdekte (deps katmanı) → profiller arası bağımlılık kalktı.
    (d / "_internal" / "ai_models" / "ai_hub" / "inference_cat_organ" / "models").mkdir(parents=True)
    (d / "_internal" / "ai_models" / "ai_hub" / "inference_cat_organ" / "models" / "rtmpose_s.onnx").write_bytes(
        b"ORGAN"
    )
    return d


def _calistir(dist: Path, *ek, cikti: Path = None):
    """⚠️ 2026-08-15: çıktı `PEMF_PKG_OUT` ile tmp'ye yönlendirilir.

    Eskiden betik GERÇEK `assets/release/` üzerinde koşuyor, aşağıdaki fixture da yayın
    ziplerini yedekleyip geri yazıyordu. Bu, yayın/yükleme ile aynı anda test koşulursa BOZUK
    asset yayınlanmasına yol açabilirdi — bu tur gerçekten yakalandı: 1,4 GB'lık `base-deps.zip`
    GitHub'a yüklenirken bu test koşacaktı. Artık gerçek klasöre HİÇ dokunulmuyor.
    """
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    if cikti is not None:
        env["PEMF_PKG_OUT"] = str(cikti)
    return subprocess.run(
        [sys.executable, str(BETIK), str(dist), *ek],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )

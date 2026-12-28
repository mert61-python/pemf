# -*- coding: utf-8 -*-
"""`test_OF1b_yakici_PAKETLEME_make_base_zip` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import stm32prog_paket as sp

from pemf_testkit import kok

KOK = kok()
MAKE_BASE_ZIP = KOK / "tools" / "build" / "make_base_zip.py"
EXE, SLA = sp.EXE_REL, sp.SLA_REL


def _sahte_dist(tmp: Path) -> Path:
    """`test_OYZ4_TA_lisans_metinleri_PAKETTE_ve_KURUCUDA._sahte_dist` düzeni (paketleme doğrulamasının aradığı asgari ağaç)."""
    d = tmp / "dist" / "PEMF_Backend"
    for alt in ("pemf_ai", "frontend/dist", "bin/mosquitto", "torch", "ai_models/ai_hub/inference_cat_organ/models"):
        (d / "_internal" / alt).mkdir(parents=True, exist_ok=True)
    (d / "PEMF_Backend.exe").write_bytes(b"EXE")
    (d / "_internal" / "pemf_ai" / "model.pyd").write_bytes(b"PYD")
    (d / "_internal" / "frontend" / "dist" / "index.html").write_text("<html>", encoding="utf-8")
    (d / "_internal" / "bin" / "mosquitto" / "mosquitto.exe").write_bytes(b"MOSQ")
    (d / "_internal" / "torch" / "lib.dll").write_bytes(b"TORCH")
    (d / "_internal" / "ai_models" / "ai_hub" / "inference_cat_organ" / "models" / "r.onnx").write_bytes(b"ORGAN")
    return d


_ICERIK = {
    EXE: b"MZ-sahte-CLI-2.18.0",
    "bin/Qt6Core.dll": b"MZ-qt",
    "Data_Base/STM32_Prog_DB_0x419.xml": b"<db/>",
    SLA: b"<html>SLA0048",
}


def _kaynak_ve_liste(tmp: Path, icerik: dict[str, bytes] | None = None, izin: bool = True) -> tuple[Path, Path]:
    """S-OF.7: sahte sabit liste varsayılan olarak yeniden dağıtım İZİNLİ (bu dosyanın kolları paketlemenin kendisini ölçer); izinsiz kol
    `tools/build/tests/test_OF1_SOF7_SEGGER_izni_yakici_YAYIN_paketine_girmez.py`."""
    icerik = dict(_ICERIK if icerik is None else icerik)
    kaynak = tmp / "stm32prog"
    for rel, b in icerik.items():
        (kaynak / rel).parent.mkdir(parents=True, exist_ok=True)
        (kaynak / rel).write_bytes(b)
    liste = tmp / "liste.json"
    liste.write_text(
        json.dumps(
            {
                "surum": "2.18.0",
                "yeniden_dagitim": {"izin": izin, "neden": "sahte"},
                "dosyalar": {r: {"sha256": hashlib.sha256(b).hexdigest(), "boyut": len(b)} for r, b in _ICERIK.items()},
            }
        ),
        encoding="utf-8",
    )
    return kaynak, liste


def _paketle(tmp: Path, kaynak: Path, liste: Path) -> subprocess.CompletedProcess:
    cikti = tmp / "cikti"
    cikti.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PEMF_PKG_OUT": str(cikti)}
    env.update(PEMF_STM32PROG_KAYNAK=str(kaynak), PEMF_STM32PROG_LISTE=str(liste))
    return subprocess.run(
        [sys.executable, str(MAKE_BASE_ZIP), str(_sahte_dist(tmp))],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        timeout=300,
    )

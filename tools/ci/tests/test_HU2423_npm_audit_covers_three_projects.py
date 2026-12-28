# -*- coding: utf-8 -*-
"""HU-242.3 (istem 120 R2 · Y538; kaynak HD p13 / dU 15l) — `security.yml` npm audit ÜÇ PROJEYİ DE DENETLER.

KUSUR: npm-audit adımı `set -euo pipefail` + `for d in frontend/ui frontend/web DEMA` → ilk KIRMIZI projede döngü duruyordu: frontend/ui kırmızıysa
frontend/web (ÖDEME sitesi) ve DEMA hiç denetlenmiyor, iş özeti hangisinin kırmızı olduğunu söylemiyordu.
SÖZLEŞME: üç proje de denetlenir (karar `tools/ci/ci_audit.py npm`), kırmızılar toplanıp iş özetine (`$GITHUB_STEP_SUMMARY`) yazılır ve
adım SONDA düşer; `npm audit`in kendisi düşerse (kilit / kayıt hatası — denetim KÖR) o proje de kırmızı sayılır. İş akışının GERÇEK `run`
betiği bash'te koşar; `npm` / `python3` sahte (PATH önünde), ağ yok.
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
BASH = shutil.which("bash")
PROJELER = ("frontend/ui", "frontend/web", "frontend/dema-simulator")

pytestmark = pytest.mark.skipif((BASH is None) and not capraz.ZORUNLU, reason="bash yok")


def _betik() -> str:
    is_ = yaml.safe_load((KOK / ".github" / "workflows" / "security.yml").read_text(encoding="utf-8"))["jobs"][
        "npm-audit"
    ]
    adim = [s for s in is_["steps"] if str(s.get("name", "")).startswith("npm audit")]
    assert len(adim) == 1 and adim[0].get("shell") == "bash", "çıpa: npm audit adımı (bash) bulunamadı"
    return adim[0]["run"]


def _kos(
    tmp_path: Path, *, kirmizi: str = "", npm_duser: str = ""
) -> tuple[subprocess.CompletedProcess, list[str], str]:
    for d in PROJELER:
        (tmp_path / d).mkdir(parents=True)
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    gunluk = tmp_path / "gunluk.txt"
    (bin_ / "npm").write_text(
        '#!/usr/bin/env bash\necho "npm $(basename "$PWD")" >> "$GUNLUK"\n'
        '[ "$(basename "$PWD")" = "$NPM_DUSER" ] && exit 7\necho "{}"\n',
        encoding="utf-8",
        newline="\n",
    )
    (bin_ / "python3").write_text(
        '#!/usr/bin/env bash\necho "karar $3" >> "$GUNLUK"\n[ "$3" = "$KIRMIZI" ] && exit 1\nexit 0\n',
        encoding="utf-8",
        newline="\n",
    )
    (tmp_path / "rt").mkdir()
    ozet = tmp_path / "ozet.md"
    ortam = {
        **os.environ,
        "PATH": str(bin_) + os.pathsep + os.environ.get("PATH", ""),
        "RUNNER_TEMP": str(tmp_path / "rt"),
        "GITHUB_STEP_SUMMARY": str(ozet),
        "GUNLUK": str(gunluk),
        "KIRMIZI": kirmizi,
        "NPM_DUSER": npm_duser,
    }
    r = subprocess.run(
        [BASH, "-c", _betik()],
        cwd=tmp_path,
        env=ortam,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=60,
    )
    satirlar = gunluk.read_text(encoding="utf-8").splitlines() if gunluk.exists() else []
    return r, satirlar, ozet.read_text(encoding="utf-8") if ozet.exists() else ""


def test_KRITIK_ilk_proje_KIRMIZIYKEN_oteki_ikisi_de_denetlenir_adim_SONDA_duser(tmp_path):
    r, gunluk, ozet = _kos(tmp_path, kirmizi="frontend/ui")
    kararlar = [s.split(" ", 1)[1] for s in gunluk if s.startswith("karar ")]
    assert kararlar == list(PROJELER), f"ilk kırmızıda döngü durdu — denetlenen: {kararlar}\n{r.stdout}{r.stderr}"
    assert r.returncode != 0, "kırmızı proje varken adım YEŞİL bitti"
    assert "frontend/ui" in ozet and "frontend/web" not in ozet.split("kırmızı", 1)[-1].split("\n", 1)[0], ozet


def test_KRITIK_npm_auditin_kendisi_duserse_o_proje_KIRMIZI_digerleri_denetlenir(tmp_path):
    r, gunluk, ozet = _kos(tmp_path, npm_duser="web")
    assert [s for s in gunluk if s.startswith("npm ")] == ["npm ui", "npm web", "npm dema-simulator"], gunluk
    assert [s.split(" ", 1)[1] for s in gunluk if s.startswith("karar ")] == [
        "frontend/ui",
        "frontend/dema-simulator",
    ], gunluk
    assert r.returncode != 0 and "frontend/web" in ozet, (r.returncode, ozet)


def test_KARSIT_hepsi_yesilse_adim_GECER_ozet_yesil(tmp_path):
    r, gunluk, ozet = _kos(tmp_path)
    assert r.returncode == 0, r.stdout + r.stderr
    assert [s.split(" ", 1)[1] for s in gunluk if s.startswith("karar ")] == list(PROJELER)
    assert "yeşil" in ozet, ozet

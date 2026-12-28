# Author: mertaygn, cglrgrkn
"""Python 3.11 geçişi — CI'ın özel depodan tekerlek indirmesi `python-version.json` `pypi_disi` ile birlikte gider gelir.

YC1b'de `mediapipe==0.10.9` PyPI'den kalkınca iki iş tekerleği özel depodan indiriyordu. Paket kilitten çıktı: kayıt boşaldı, adım kalktı.
Kapı iki yönlü: kayıt boşken adım / `--find-links` KALMAZ (ölü kod + gereksiz gizli anahtar); kayıt dolarsa kurulum onsuz KALAMAZ.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
import yaml

from pemf_testkit import kok

KOK = kok()
KURULUM = "pip install --no-deps -r tools/build/myenv-requirements.txt"
ISLER = ("backend-parca", "firmware")


def hatalar(wf: dict, pypi_disi: dict) -> list[str]:
    dolu = any(isinstance(v, dict) for v in pypi_disi.values())
    h = []
    for ad in ISLER:
        runlar = [str(a.get("run", "")) for a in wf["jobs"][ad]["steps"]]
        kur = [r for r in runlar if KURULUM in r]
        if len(kur) != 1:
            h.append(f"{ad}: ürün kilidi kurulum adımı {len(kur)} (1 bekleniyor)")
            continue
        indirir = any("ci-tekerlek" in r and "curl" in r and "sha256sum -c -" in r for r in runlar)
        bulur = "--find-links" in kur[0]
        if dolu and not (indirir and bulur):
            h.append(f"{ad}: pypi_disi dolu ama tekerlek özel depodan (SHA-256 doğrulamalı) indirilmiyor")
        if not dolu and (indirir or bulur):
            h.append(f"{ad}: pypi_disi boş ama özel depo tekerlek adımı duruyor")
    return h


def _wf() -> dict:
    return yaml.safe_load((KOK / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8"))


def test_KRITIK_ci_kurulumu_pypi_disi_kaydiyla_TUTARLI():
    kayit = json.loads((KOK / "tools" / "python" / "python-version.json").read_text(encoding="utf-8"))["pypi_disi"]
    assert hatalar(_wf(), kayit) == []


@pytest.mark.parametrize("is_ad", ISLER)
def test_KARSIT_iki_yon_ve_kor_kapi(is_ad):
    wf = _wf()
    assert len(hatalar(wf, {"x": {"surum": "1"}})) == 2
    adim = next(a for a in wf["jobs"][is_ad]["steps"] if KURULUM in str(a.get("run", "")))
    adim["run"] += " --find-links x"
    assert any("adımı duruyor" in x for x in hatalar(wf, {}))
    adim["run"] = "true"
    assert any("1 bekleniyor" in x for x in hatalar(wf, {}))

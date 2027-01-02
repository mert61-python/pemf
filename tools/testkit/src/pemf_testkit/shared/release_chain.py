# -*- coding: utf-8 -*-
"""Katmanlı yayın zincirinin düzeneği (Y877): GERÇEK `layered_release_prep.ps1` + `run_gates.ps1`, bütün kapılar ve make_manifest kayıtçı sahte.

Kapılar yan yana koştuğu için ölçü sıra değil sonuçtur: her kapı aldığı argümanları ve bittiğini yazar, make_manifest hangi kapıların
bitmiş olduğunu yazar. Bir kapı düşürülür (`dusen`) → manifest adımı hiç koşmamalı ve neden ekranda olmalı. Ağ, git, pytest YOK.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import NamedTuple

from pemf_testkit.shared.prerelease_suite_Y30_D410 import BETIKLER, _pwsh_gerekli, _yaz_bom

#: kapı → (sahte betiğin yeri, düşünce ekranda aranan kimlik)
KAPILAR = {
    "yerel_suit": ("tools/release/prerelease_suite.ps1", "(Y30)"),
    "github": ("tools/release/release_ci_gate.ps1", "(CT2 a)"),
    "mutasyon": ("tools/release/release_mutation.ps1", "(MT2 c)"),
    "kart": ("tools/release/board_consistency_gate.py", "(OF1 f / Y322)"),
    "paket_yolu": ("tools/ci/package_path_base.py", "(C0)"),
    "cevrimdisi": ("tools/ci/offline_package_gate.py", "(C1)"),
}
_PS = """$kayit = Join-Path $env:Y877_KAYIT '{ad}.json'
ConvertTo-Json @($args) -Compress | Set-Content -LiteralPath $kayit -Encoding utf8NoBOM
if ($env:Y877_DUSEN -split ',' -contains '{ad}') {{ exit 3 }}
exit 0
"""
_PY = """import json, os, pathlib, sys
kayit = pathlib.Path(os.environ["Y877_KAYIT"])
biten = sorted(p.stem for p in kayit.glob("*.json"))
(kayit / "{ad}.json").write_text(json.dumps(sys.argv[1:] if "{ad}" != "manifest" else [sys.argv[1:], biten]), encoding="utf-8")
sys.exit(3 if "{ad}" in os.environ["Y877_DUSEN"].split(",") else 0)
"""


class Sonuc(NamedTuple):
    rc: int
    argumanlar: dict  # kapı adı → aldığı argümanlar (koşmayan kapı yok)
    manifest: list | None  # [argümanlar, o anda bitmiş kapılar]; None = koşmadı
    cikti: str
    kok: Path


def katmanli(
    tmp_path: Path, *dusen: str, manifest_args: str = "", ek: tuple[str, ...] = (), env: dict | None = None
) -> Sonuc:
    """`dusen`: 3 ile biten kapılar. `manifest_args`: varsayılan göreli `--dir assets/release`, sürüm 9.9.9."""
    d = tmp_path / "depo"
    for dizin in ("tools/release", "tools/ci"):
        (d / dizin).mkdir(parents=True)
    for ad in ("layered_release_prep.ps1", "run_gates.ps1"):
        shutil.copy2(BETIKLER / ad, d / "tools" / "release" / ad)
    for ad, (yer, _) in {**KAPILAR, "manifest": ("tools/release/make_manifest.py", "")}.items():
        if yer.endswith(".ps1"):
            _yaz_bom(d / yer, _PS.format(ad=ad))
        else:
            (d / yer).write_text(_PY.replace("{ad}", ad), encoding="utf-8")
    kayit = tmp_path / "kayit"
    kayit.mkdir()
    ortam = {k: v for k, v in os.environ.items() if k != "PEMF_Y30_DENETIM_KANCASI"}
    ortam |= {"Y877_KAYIT": str(kayit), "Y877_DUSEN": ",".join(dusen), **(env or {})}
    manifest_args = manifest_args or "--dir,assets/release,--version,9.9.9,--tag,client-app-v9.9.9,--repo,ornek/x"
    r = subprocess.run(
        [_pwsh_gerekli(), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
         str(d / "tools" / "release" / "layered_release_prep.ps1"), f"-ManifestArgs:{manifest_args}", "-Python", sys.executable, *ek],
        cwd=d, env=ortam, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180,
    )  # fmt: skip
    veri = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in kayit.glob("*.json")}
    return Sonuc(r.returncode, veri, veri.pop("manifest", None), r.stdout + r.stderr, d)


def kapi_dusunce_manifest_yazilmaz(tmp_path: Path, kapi: str) -> Sonuc:
    """Tek kapının bağlı olduğunu kanıtlar: geçince manifest o kapı BİTTİKTEN sonra, düşünce hiç. Geçen koşunun sonucunu döndürür."""
    (tmp_path / "gecer").mkdir()
    (tmp_path / "duser").mkdir()
    gecer = katmanli(tmp_path / "gecer")
    assert gecer.rc == 0 and gecer.manifest and kapi in gecer.manifest[1], gecer.cikti[-1500:]
    duser = katmanli(tmp_path / "duser", kapi)
    assert duser.rc != 0 and duser.manifest is None, (
        f"{kapi} düştüğü hâlde manifest adımı koştu:\n{duser.cikti[-1500:]}"
    )
    assert KAPILAR[kapi][1] in duser.cikti and "(cikis=3" in duser.cikti, duser.cikti[-1500:]
    return gecer

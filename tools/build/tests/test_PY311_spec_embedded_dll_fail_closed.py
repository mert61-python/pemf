# Author: mertaygn, cglrgrkn
"""Python 3.11 geçişi — spec gömülü Python DLL'lerini DESENLE toplar ve gömülü dağıtımda biri eksikse derlemeyi DURDURUR.

ÖLÇÜLDÜ (H3 ön denemesi, 27-12): spec sabit ad listesi (`libffi-7`, `libssl-1_1`, `libcrypto-1_1`) + `if os.path.exists` taşıyordu; 3.11'in
adları `libffi-8`, `libssl-3`, `libcrypto-3` → üç DLL SESSİZCE atlanıyordu. Kapı: spec'in kendi döngüsü AST ile alınıp sahte dizinde koşar.
"""

from __future__ import annotations

import ast
import os
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok

SPEC = kok() / "tools" / "build" / "PEMF_Backend_onedir.spec"
ZIP = f"python{sys.version_info[0]}{sys.version_info[1]}.zip"
PY311 = ("sqlite3.dll", "libffi-8.dll", "libssl-3.dll", "libcrypto-3.dll")
PY310 = ("sqlite3.dll", "libffi-7.dll", "libssl-1_1.dll", "libcrypto-1_1.dll")


def _kos(dizin: Path) -> list[str]:
    deyimler = [
        d
        for d in ast.parse(SPEC.read_text(encoding="utf-8")).body
        if ("_gomulu_dagitim" in ast.unparse(d) or "_dll_glob" in ast.unparse(d))
    ]
    assert len(deyimler) == 3, f"spec'te DLL toplama deyimleri değişti ({len(deyimler)}) — kapı kör"
    alan = {"os": os, "sys": sys, "embedded_python_dir": str(dizin), "binaries": []}
    exec(compile(ast.Module(body=deyimler, type_ignores=[]), str(SPEC), "exec"), alan)  # noqa: S102 — deponun kendi spec'i
    assert all(hedef == "." for _k, hedef in alan["binaries"])
    return [os.path.basename(k) for k, _h in alan["binaries"]]


def _dizin(tmp_path: Path, adlar) -> Path:
    d = tmp_path / "gomulu [1]"  # köşeli ayraç: glob kaçışı da sınanır
    d.mkdir()
    for a in adlar:
        (d / a).write_bytes(b"MZ")
    return d


@pytest.mark.parametrize("adlar", [PY311, PY310])
def test_KRITIK_dort_DLL_ad_surumunden_bagimsiz_TOPLANIR(tmp_path, adlar):
    assert _kos(_dizin(tmp_path, (*adlar, ZIP, "vcruntime140.dll"))) == list(adlar)


@pytest.mark.parametrize("eksik", PY311)
def test_KRITIK_gomulu_dagitimda_eksik_DLL_derlemeyi_DURDURUR(tmp_path, eksik):
    with pytest.raises(SystemExit, match="BUILD FAIL"):
        _kos(_dizin(tmp_path, (*(a for a in PY311 if a != eksik), ZIP)))


def test_iki_aday_da_DURDURUR_tam_kurulumda_ise_serbest(tmp_path):
    with pytest.raises(SystemExit, match="2 adet"):
        _kos(_dizin(tmp_path, (*PY311, "libffi-7.dll", ZIP)))
    (tmp_path / "gomulu [1]" / ZIP).unlink()  # tam CPython / venv: DLL'ler DLLs\ altında, PyInstaller kendisi toplar
    assert len(_kos(tmp_path / "gomulu [1]")) == 5

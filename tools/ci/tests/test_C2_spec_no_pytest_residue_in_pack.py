# -*- coding: utf-8 -*-
"""C2 (istem 91 C1b) — pytest'in geçici önbellek dosyaları (`*.pyc.<pid>`, `*-pytest-*.pyc`) spec süzgeciyle PAKETE GİRMEZ.

ÖLÇÜLEN DURUM (C1 temiz-oda provası, 04-12): derlemeden önce koşan xdist süitinin assertion-rewrite'ı site-packages'ta
`torch/_inductor/__pycache__/test_operators.cpython-310-pytest-9.1.1.pyc.<pid>` bıraktı; `collect_data_files` `.pyc.<pid>`i veri dosyası
saydığı için base-deps'e 2 yabancı dosya girdi (paket yol tabanı yakaladı).

KAPI: spec'in süzgeç deyimleri AST ile alınır, SAHTE bir `a` (Analysis) nesnesinin `datas` listesi üzerinde KOŞAR; konum denetimi: süzgeç
`a = Analysis(...)`'ten SONRA, `COLLECT(...)`'ten ÖNCE.
"""

from __future__ import annotations

import ast
import os

from pemf_testkit import kok

KOK = kok()
SPEC = KOK / "tools" / "build" / "PEMF_Backend_onedir.spec"
YUKLEM = "_pytest_artigi_mi"
NUMBA = "_numba_onbellegi_mi"

ATILAN = [
    r"torch\_inductor\__pycache__\test_operators.cpython-310-pytest-9.1.1.pyc.21844",
    "torch/_inductor/__pycache__/test_operators.cpython-310-pytest-9.1.1.pyc.7",
    "x/__pycache__/conftest.cpython-310-PYTEST-9.1.1.PYC",
    "librosa/core/__pycache__/audio._zc_wrapper-1154.py311.1.nbc",  # K2: derleme makinesinin numba önbelleği (üründe okunmaz)
    r"librosa\core\__pycache__\audio._zc_wrapper-1154.py311.nbi",
]
KALAN = [
    "a/__pycache__/m.cpython-310.pyc",
    "pytest-notlari/veri.json",
    "surum/kitap.so.6",
    "numba/nbi_notlari.txt",
    "veri/ornek.pyc.txt",
]


def _govde() -> list[ast.stmt]:
    return ast.parse(SPEC.read_text(encoding="utf-8")).body


def _sira(govde: list[ast.stmt], cagri: str) -> int:
    return next(
        i
        for i, d in enumerate(govde)
        if isinstance(d, ast.Assign) and isinstance(d.value, ast.Call) and ast.unparse(d.value.func) == cagri
    )


def _suzgec_sirasi(govde: list[ast.stmt]) -> list[int]:
    return [i for i, d in enumerate(govde) if YUKLEM in ast.unparse(d) or NUMBA in ast.unparse(d)]


class _SahteAnaliz:
    def __init__(self, veriler: list[tuple[str, str, str]]):
        self.datas = veriler


def test_KRITIK_pytest_gecici_onbellegi_datas_tan_DUSER_digerleri_KALIR():
    govde = _govde()
    a = _SahteAnaliz([(h, "C:/kaynak/" + h, "DATA") for h in ATILAN + KALAN])
    ad_alani = {"os": os, "a": a}
    deyimler = [govde[i] for i in _suzgec_sirasi(govde)]
    assert deyimler, f"spec'te {YUKLEM} süzgeci yok"
    exec(compile(ast.Module(body=deyimler, type_ignores=[]), str(SPEC), "exec"), ad_alani)  # noqa: S102 — deponun kendi spec'i
    assert [x[0] for x in a.datas] == KALAN, "süzgeç yanlış dosyayı attı ya da pytest artığını bıraktı"


def test_suzgec_Analysis_ten_SONRA_COLLECT_ten_ONCE():
    govde = _govde()
    sira = _suzgec_sirasi(govde)
    assert _sira(govde, "Analysis") < min(sira) and max(sira) < _sira(govde, "COLLECT"), "süzgeç COLLECT'e etki etmiyor"

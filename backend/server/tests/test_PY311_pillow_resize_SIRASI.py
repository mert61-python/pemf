# -*- coding: utf-8 -*-
"""Pillow 13 geçişi — model girdisi ölçeklemesi `önce yatay, sonra düşey` sırasıyla ve iki adımda yapılır.

ÖLÇÜLDÜ (H3, 27-12): Pillow ≤ 12 `resize` hep önce yatay geçerdi; 13.0.0 dar + uzun görüntüde (genişlik büyür, yükseklik küçülür) önce
düşey geçiyor → piksel ±1 → kısa kedi seslerinin olasılığı 0,0013'e kadar kaydı. İki açık adım her iki sürümde bayt bayt aynıdır.
"""

from __future__ import annotations

import ast
import hashlib
import subprocess
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

KOK = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize(
    ("genislik", "ozet"),
    [(78, "0a549cff"), (107, "67303e10"), (253, "de28a68c")],  # Pillow 12.3.0 TEK adım çıktısının SHA-256 başı
)
def test_KRITIK_iki_adim_Pillow_12_tek_adimiyla_BAYT_BAYT_ayni(genislik, ozet):
    r = np.random.default_rng(1)
    for w in (78, 107, 253):
        a = Image.fromarray(r.integers(0, 256, (256, w, 3), dtype=np.uint8))
        if w == genislik:
            cikti = a.resize((224, a.height), Image.BILINEAR).resize((224, 224), Image.BILINEAR)
            assert hashlib.sha256(np.asarray(cikti).tobytes()).hexdigest()[:8] == ozet


def _pil_resize(d: ast.AST) -> bool:
    return (
        isinstance(d, ast.Call)
        and isinstance(d.func, ast.Attribute)
        and d.func.attr == "resize"
        and any(ast.unparse(x).startswith("Image.") for x in [*d.args[1:], *(k.value for k in d.keywords)])
    )


def tek_adimlar(kaynaklar: dict[str, str]) -> tuple[list[str], int]:
    """→ (tek adımlı PIL ölçeklemeleri, görülen PIL ölçekleme sayısı)."""
    bulgu, sayi = [], 0
    for yol, metin in sorted(kaynaklar.items()):
        for d in ast.walk(ast.parse(metin, filename=yol)):
            if not _pil_resize(d):
                continue
            sayi += 1
            boy = d.args[0].elts[1] if isinstance(d.args[0], ast.Tuple) else None
            yatay_adim = boy is not None and ast.unparse(boy).endswith(".height")
            if not (yatay_adim or _pil_resize(d.func.value)):
                bulgu.append(f"{yol}:{d.lineno}")
    return bulgu, sayi


def test_KRITIK_urunde_tek_adimli_PIL_olceklemesi_YOK():
    yollar = subprocess.run(
        ["git", "ls-files", "-z", "--", "apps/backend", "ai_hub", "ai", "ai_service"],
        cwd=KOK,
        capture_output=True,
        check=True,
    ).stdout.decode("utf-8")
    kaynak = {y: (KOK / y).read_text(encoding="utf-8") for y in yollar.split("\0") if y.endswith(".py")}
    bulgu, sayi = tek_adimlar({y: m for y, m in kaynak.items() if ".resize(" in m})
    assert sayi >= 10, f"tarayıcı kör — {sayi} ölçekleme"
    assert bulgu == []


def test_KARSIT_tarayici_tek_adimi_YAKALAR():
    kirli = "im = im.resize((224, 224), Image.BILINEAR)\nim = im.resize((224, 224), resample=Image.LANCZOS)\nim = im.resize(boy, Image.BICUBIC)\n"
    temiz = "im = im.resize((9, im.height), Image.BILINEAR).resize((9, 9), Image.BILINEAR)\nk = cv2.resize(k, (9, 9))\n"
    assert tek_adimlar({"k.py": kirli, "t.py": temiz}) == (["k.py:1", "k.py:2", "k.py:3"], 5)

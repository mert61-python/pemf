# -*- coding: utf-8 -*-
"""`test_ai_embedded_gpu_parity` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import ast
import io
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
ROUTER = KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "ai_router.py"
SERVIS = KOK / "backend/ai/src/pemf_ai_service" / "app.py"
#: Oran kilidi sözleşmesi — görsel döndüren HER uç bunları taşımalı.
ORAN_ALANLARI = {"image_w", "image_h"}


def _fonksiyonlar(dosya: Path) -> dict:
    agac = ast.parse(io.open(dosya, encoding="utf-8", errors="replace").read())
    return {d.name: d for d in ast.walk(agac) if isinstance(d, (ast.FunctionDef, ast.AsyncFunctionDef))}


def _yanit_alanlari(fn: ast.AST) -> set[str]:
    """Fonksiyonun DÖNDÜĞÜ sözlüklerdeki anahtarlar + `**` ile yayılan yardımcı adları.

    ⚠️ `**_kare_boyutu(img)` gibi yayılımlar ANAHTAR ÜRETİR ama AST'de sabit değildir;
    bu yüzden yayılan çağrının ADI da küme ye eklenir (ör. `*_kare_boyutu`). Kapı
    gömülü/GPU tarafında farklı yardımcı adları kullanıldığı için ADI değil, o adın
    ÜRETTİĞİ sözleşme alanlarını (aşağıda) çözer.
    """
    alanlar: set[str] = set()
    for d in ast.walk(fn):
        if not isinstance(d, ast.Dict):
            continue
        for k, v in zip(d.keys, d.values):
            if k is None:  # `**yayilim`
                ad = ""
                if isinstance(v, ast.Call):
                    ad = v.func.id if isinstance(v.func, ast.Name) else getattr(v.func, "attr", "")
                elif isinstance(v, ast.Name):
                    ad = v.id
                # Boyut sözleşmesini ÜRETEN yardımcılar/değişkenler → alanlarını ekle.
                if ad in ("_kare_boyutu", "_kare_olcusu", "_boyut", "_cat_boyut"):
                    alanlar |= ORAN_ALANLARI
                elif ad:
                    alanlar.add(f"*{ad}")
            elif isinstance(k, ast.Constant) and isinstance(k.value, str):
                alanlar.add(k.value)
    return alanlar

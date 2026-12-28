# Author: mertaygn, cglrgrkn
"""KAPSAM KÖR NOKTASI (28-12, DY · Python 3.11) — `await request.json()`'dan sonraki satırlar "koşmadı" görünmesin. ⚠️ pytest TOPLAMAZ.

ÖLÇÜLDÜ: iç içe iki ya da daha çok `@app.middleware("http")` varken (üründe üç) Starlette gövdeyi okurken bekleyen görevi iptal eder;
coverage'ın çağrı defteri 3.11'de bu iptalde kayar ve işlevin satırları bir SONRAKİ askıya almaya dek kaydedilmez. Satırlar koşar, test
yeşildir, yalnız kapsam kapısı kırmızı olur (33 satır: kapanış durdurması, Sıfırla, masaüstü oturumu, istemci hata günlüğü). 3.10'da yok;
coverage 7.15.0 ve 7.18.1 aynı, yalın `sys.settrace` satırları görür. Gövde okununca döngüye bir tur bırakmak defteri düzeltir.

Yalnız izleme AÇIKKEN bir tur bırakır; kapsamsız koşuda davranış değişmez. Ürün koduna girmez. Aynı kör noktaya düşen yeni uç eklenince
ek iş gerekmez. Kapı (yama gereksizleşince de kırmızı): tools/ci/tests/test_coverage_sees_lines_after_request_body_py311.py
"""

from __future__ import annotations

import asyncio
import sys


def kur() -> None:
    """`Request.json`'u sar (bir kez). Yalnız Python 3.11: 3.10'da kusur yok, 3.12+ ayrı izleme düzeneği kullanır."""
    if sys.version_info[:2] != (3, 11):
        return
    try:
        from starlette.requests import Request
    except ImportError:  # sunucu paketleri kurulu olmayan CI işi (ör. yalnız kart yazılımı)
        return
    asil = Request.json
    if getattr(asil, "_kapsam_onarimi", False):
        return

    async def json(self):
        try:
            return await asil(self)
        finally:
            if sys.gettrace() is not None:
                await asyncio.sleep(0)

    json._kapsam_onarimi = True
    Request.json = json

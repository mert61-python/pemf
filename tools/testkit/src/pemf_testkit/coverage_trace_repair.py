# Author: mertaygn, cglrgrkn
"""KAPSAM KÖR NOKTASI (28-12, DY · Python 3.11) — `await request.json()`'dan sonraki satırlar "koşmadı" görünmesin. ⚠️ pytest TOPLAMAZ.

ÖLÇÜLDÜ: iç içe iki ya da daha çok `@app.middleware("http")` varken (üründe üç) Starlette gövdeyi okurken bekleyen görevi iptal eder;
coverage'ın çağrı defteri 3.11'de bu iptalde kayar ve işlevin satırları bir SONRAKİ askıya almaya dek kaydedilmez. Satırlar koşar, test
yeşildir, yalnız kapsam kapısı kırmızı olur (33 satır: kapanış durdurması, Sıfırla, masaüstü oturumu, istemci hata günlüğü). 3.10'da yok;
coverage 7.15.0 ve 7.18.1 aynı, yalın `sys.settrace` satırları görür. Gövde okununca döngüye bir tur bırakmak defteri düzeltir.

Yalnız izleme AÇIKKEN bir tur bırakır; kapsamsız koşuda davranış değişmez. Ürün koduna girmez. Aynı kör noktaya düşen yeni uç eklenince
ek iş gerekmez. Kapı (yama gereksizleşince de kırmızı): tools/ci/tests/test_coverage_sees_lines_after_request_body_py311.py

İKİNCİ KUSUR (01-01, #TS · yalnız 3.11): kapsam açıkken aynı anda açılan iki iş parçacığından biri HİÇ BAŞLAMIYORDU. Python izleyici kurarken
denetim kancasını (`sys.addaudithook`, ağ bekçisi) çağırır; o sırada sıra öteki iş parçacığına geçerse onun kurulumu «Cannot install a trace
function while another trace function is being installed» ile düşer, `threading` bunu yutar, test eksik sonuçla kırılır ya da yanlış yeşil
verir. İzleyici kurulumu tek kilitle sıraya alınır. Kapı: tools/ci/tests/test_coverage_does_not_kill_threads_py311.py
"""

from __future__ import annotations

import asyncio
import sys
import threading


def _kurulumu_sirala() -> None:
    """`sys.settrace`'i sar (bir kez): iki iş parçacığı aynı anda izleyici kuramaz."""
    asil = sys.settrace
    if getattr(asil, "_kapsam_onarimi", False):
        return
    kilit = threading.RLock()  # coverage'ın kurucusu içeriden yine `sys.settrace` çağırır

    def settrace(izleyici):
        if (
            getattr(izleyici, "__name__", "") == "_installation_trace"
        ):  # coverage: asıl izleyiciyi ilk çağrıda, C'den kurar

            def kurucu(cerceve, olay, arg):
                with kilit:
                    return izleyici(cerceve, olay, arg)

            takilacak = kurucu
        else:
            takilacak = izleyici
        with kilit:
            asil(takilacak)

    settrace._kapsam_onarimi = True
    sys.settrace = settrace


def kur() -> None:
    """İki onarımı kur (bir kez). Yalnız Python 3.11: 3.10'da kusur yok, 3.12+ ayrı izleme düzeneği kullanır."""
    if sys.version_info[:2] != (3, 11):
        return
    _kurulumu_sirala()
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

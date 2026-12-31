# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Süiti başka koşullarda koşturan düzenek: başka gün, başka sıra, dolu işlemci. Ortam değişkeniyle açılır, varsayılan KAPALI.

    TESTKIT_CLOCK   "+366d" / "-2h" / "2028-02-29T10:00:00" (koşu o anda başlar) · sonuna "@test": HER test o anda başlar
                    ("2027-12-31T23:59:59.7@test" → gövdenin ortasında gece yarısı olur)
    TESTKIT_SEED    tam sayı: dosyaların, sınıfların ve testlerin sırası bu tohumla karışır (aynı tohum = aynı sıra)
    TESTKIT_LOAD    tam sayı: koşu boyunca bu kadar süreç bir çekirdeği doldurur
    TZ              Windows'ta POSIX yazımı: "UTC0", "NYC5EDT", "KIR-14" (C kitaplığı okur); arayüzde "America/New_York"

Kırmızı koşunun sonunda aynı koşulu yineleyen satır yazılır. Arayüz eşi: `tools/testkit/js/clockShift.cjs`.
Testin açtığı node süreçleri aynı saati görür; Python alt süreçleri, `git` ve `pwsh` gerçek saati. Kapı: `tools/ci/tests/test_run_conditions.py`.
"""

from __future__ import annotations

import os
import random
import re
import subprocess
import sys
import time
from datetime import datetime

import pytest

SAAT, KAYMA, TOHUM, YUK = "TESTKIT_CLOCK", "TESTKIT_CLOCK_DELTA", "TESTKIT_SEED", "TESTKIT_LOAD"
_BIRIM_SN = {"s": 1, "m": 60, "h": 3600, "d": 86400}
_YAKICI = (
    "import os, sys, threading\n"
    "threading.Thread(target=lambda: (sys.stdin.read(), os._exit(0)), daemon=True).start()\n"
    "while True: pass"
)


def saat_coz(metin: str, simdi: float) -> tuple[float, bool]:
    """(kayma sn, her testte yeniden mi). `simdi` gerçek saattir."""
    govde, _, kip = metin.strip().partition("@")
    if kip not in ("", "test"):
        raise ValueError(f"{SAAT}={metin!r}: '@' sonrası yalnız 'test' olabilir")
    if goreli := re.fullmatch(r"([+-]\d+)([smhd])", govde):
        return int(goreli[1]) * _BIRIM_SN[goreli[2]], kip == "test"
    return datetime.fromisoformat(govde).timestamp() - simdi, kip == "test"


def saati_kur() -> None:
    """Eklenti yüklenirken, üründen ÖNCE. Kayma bir kez hesaplanır ve ortama yazılır: xdist işçileri aynı saati görür."""
    if not (metin := os.environ.get(SAAT)):
        return
    from pemf_testkit import clock_shift, kok

    if KAYMA not in os.environ:
        os.environ[KAYMA] = repr(saat_coz(metin, time.time())[0])
        node = f'--require "{(kok() / "tools/testkit/js/clockShift.cjs").as_posix()}"'
        os.environ["NODE_OPTIONS"] = f'{os.environ.get("NODE_OPTIONS", "")} {node}'.strip()
    clock_shift.kaydir(float(os.environ[KAYMA]))


def karistir(testler: list, tohum: int) -> list:
    """Dosyalar, dosyadaki sınıflar, sınıftaki testler ayrı ayrı karışır: bir dosyanın testleri bitişik kalır (modül fikstürü bir kez kurulur)."""
    zar, agac = random.Random(tohum), {}
    for t in testler:
        dosya, _, kalan = t.nodeid.partition("::")
        sinif = kalan.rpartition("::")[0].partition("[")[0]
        agac.setdefault(dosya, {}).setdefault(sinif, []).append(t)
    sonuc = []
    for dosya in zar.sample(sorted(agac), len(agac)):
        for sinif in zar.sample(sorted(agac[dosya]), len(agac[dosya])):
            sonuc += zar.sample(agac[dosya][sinif], len(agac[dosya][sinif]))
    return sonuc


def acik_kosullar() -> str:
    """Koşuyu yineleyen ortam satırı; koşul yoksa boş."""
    return " ".join(f"{ad}={os.environ[ad]}" for ad in (SAAT, TOHUM, YUK, "TZ") if os.environ.get(ad))


class Kosullar:
    """pytest eklentisi; yalnız bir koşul açıkken kaydedilir."""

    def __init__(self, isci: bool):
        self._isci, self._yakicilar, self._sira = isci, [], 0

    def pytest_sessionstart(self):
        if not self._isci:
            for _ in range(int(os.environ.get(YUK) or 0)):
                self._yakicilar.append(
                    subprocess.Popen(
                        [sys.executable, "-I", "-c", _YAKICI],
                        stdin=subprocess.PIPE,  # koşu ölürse boru kapanır, yakıcı kendiliğinden çıkar
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
                )

    def pytest_unconfigure(self):
        for y in self._yakicilar:
            y.kill()
            y.wait()

    @pytest.hookimpl(trylast=True)
    def pytest_collection_modifyitems(self, items):
        if os.environ.get(TOHUM):
            items[:] = karistir(items, int(os.environ[TOHUM]))

    @pytest.hookimpl(tryfirst=True)
    def pytest_runtest_setup(self, item):
        metin = os.environ.get(SAAT, "")
        if metin.endswith("@test"):
            from pemf_testkit import clock_shift

            # Art arda iki test aynı ana değil, birer gün arayla kurulur: saat yarım saniye geri gitmiş görünmez.
            kayma = saat_coz(metin, time.time() - clock_shift.kayma())[0] - self._sira % 2 * _BIRIM_SN["d"]
            os.environ[KAYMA], self._sira = repr(kayma), self._sira + 1
            clock_shift.kaydir(float(os.environ[KAYMA]))

    def pytest_report_header(self):
        return f"KOŞULLAR: {acik_kosullar()}"

    def pytest_terminal_summary(self, terminalreporter):
        if terminalreporter.stats.get("failed") or terminalreporter.stats.get("error"):
            terminalreporter.write_line(f"Yinelemek için ortam: {acik_kosullar()}")


def kur(config) -> None:
    if any(os.environ.get(ad) for ad in (SAAT, TOHUM, YUK)):
        config.pluginmanager.register(Kosullar(hasattr(config, "workerinput")), "testkit-kosullar")

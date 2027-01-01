# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Süiti başka koşullarda koşturan düzenek: başka gün, başka sıra, dolu işlemci, başka kullanıcı adı. Ortam değişkeniyle açılır, varsayılan KAPALI.

    TESTKIT_CLOCK   "+366d" / "-2h" / "2028-02-29T10:00:00" (koşu o anda başlar) · sonuna "@test": her İKİNCİ test o anda, öteki 10 sn önce başlar
                    ("2027-12-31T23:59:59.7@test" → gövdenin ortasında gece yarısı olur)
    TESTKIT_SEED    tam sayı: dosyaların, sınıfların ve testlerin sırası bu tohumla karışır (aynı tohum = aynı sıra)
    TESTKIT_LOAD    tam sayı: koşu boyunca bu kadar süreç bir çekirdeği doldurur · YALNIZ GitHub'da (paylaşılan bilgisayarı kilitler)
    TESTKIT_TEMP    "1": geçici klasörün yolu uzun, boşluklu ve Türkçe harfli olur (adı «Gönül Üçöz» olan kullanıcının bilgisayarı)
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
import tempfile
import time
from datetime import datetime
from pathlib import Path

import pytest

SAAT, KAYMA, TOHUM, YUK = "TESTKIT_CLOCK", "TESTKIT_CLOCK_DELTA", "TESTKIT_SEED", "TESTKIT_LOAD"
GECICI = "TESTKIT_TEMP"
#: Harfleri hem Türkçe (cp1254) hem İngilizce (cp1252) Windows'un kod sayfasında vardır. «ğ ı ş İ» İngilizce Windows'a sığmaz; orada makensis, MSI
#: aracı ve mosquitto o yolu hiç açamaz, koşu ürünü değil o araçları ölçerdi.
KULLANICI = "Gönül Üçöz"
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


def geciciyi_kur() -> None:
    """Eklenti yüklenirken, üründen ÖNCE. Klasörü ana süreç kurar; xdist işçileri ve alt süreçler ortamdan alır.

    ⚠️ Koşu sonunda SİLİNMEZ (TS-3): geçici klasörün yolu koşu sırasında değişebilir, ondan hesaplanan hedef kullanıcının kendi klasörü
    olabiliyordu. Ad sabittir, klasör birikmez; gerekirse elle silinir."""
    if os.environ.get(GECICI) and KULLANICI not in tempfile.gettempdir():
        klasor = Path(tempfile.gettempdir()) / KULLANICI / "AppData" / "Yerel" / "Geçici dosyalar"
        klasor.mkdir(parents=True, exist_ok=True)
        os.environ["TEMP"] = os.environ["TMP"] = tempfile.tempdir = str(klasor)


def karistir(testler: list, tohum: int) -> list:
    """Dosyalar, dosyadaki sınıflar, sınıftaki testler ayrı ayrı karışır: bir dosyanın testleri bitişik kalır (modül fikstürü bir kez kurulur).
    `dosya_sirasi` işaretli dosya kendi içinde karışmaz: bir testi, öncekinin iz bırakmadığını ölçer."""
    zar, agac = random.Random(tohum), {}
    for t in testler:
        dosya, _, kalan = t.nodeid.partition("::")
        sinif = kalan.rpartition("::")[0].partition("[")[0]
        agac.setdefault(dosya, {}).setdefault(sinif, []).append(t)
    sonuc = []
    for dosya in zar.sample(sorted(agac), len(agac)):
        if any(t.get_closest_marker("dosya_sirasi") for sinif in agac[dosya].values() for t in sinif):
            sonuc += [t for t in testler if t.nodeid.partition("::")[0] == dosya]
            continue
        for sinif in zar.sample(sorted(agac[dosya]), len(agac[dosya])):
            sonuc += zar.sample(agac[dosya][sinif], len(agac[dosya][sinif]))
    return sonuc


class Kosullar:
    """pytest eklentisi; yalnız bir koşul açıkken kaydedilir. Sıra ve yük yalnız bu koşunundur: ortamdan alınır, xdist işçilerine xdist'le
    geçer; testin açtığı iç pytest kendi yazdığı sırayla koşar. Saat ise testin alt süreçleriyle paylaşılır."""

    def __init__(self, isci_girdisi: dict | None = None):
        self._isci, self._yakicilar, self._no = isci_girdisi is not None, [], 0
        self._saat = os.environ.get(SAAT, "")
        self._kayma = float(os.environ.get(KAYMA) or 0)
        self._tohum = (isci_girdisi or {}).get(TOHUM) or os.environ.pop(TOHUM, "")
        self._yuk = os.environ.pop(YUK, "")
        self._gecici = os.environ.get(GECICI, "")
        if self._yuk and os.environ.get("GITHUB_ACTIONS") != "true":
            raise pytest.UsageError(
                f"{YUK} yalnız GitHub'da açılır: bu bilgisayarda bütün çekirdekleri doldurup öteki işleri durdurur."
            )
        acik = {SAAT: self._saat, TOHUM: self._tohum, YUK: self._yuk, GECICI: self._gecici, "TZ": os.environ.get("TZ")}
        self.ortam = " ".join(f"{ad}={deger}" for ad, deger in acik.items() if deger)

    @pytest.hookimpl(optionalhook=True)
    def pytest_configure_node(self, node):
        node.workerinput[TOHUM] = self._tohum

    def pytest_sessionstart(self):
        for _ in range(0 if self._isci else int(self._yuk or 0)):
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
        if self._tohum:
            items[:] = karistir(items, int(self._tohum))

    @pytest.hookimpl(tryfirst=True)
    def pytest_runtest_setup(self, item):
        if not self._saat:
            return
        from pemf_testkit import clock_shift

        kayma = self._kayma
        if item.get_closest_marker("gercek_saat"):
            kayma = 0.0
        elif self._saat.endswith("@test"):
            # İki testten biri 10 sn daha erken başlar: hepsi aynı ana kurulsa saat testten teste yarım saniye geri gitmiş görünürdü.
            kayma = saat_coz(self._saat, time.time() - clock_shift.kayma())[0] - (self._no + 1) % 2 * 10
            self._no += 1
        os.environ[KAYMA] = repr(kayma)
        clock_shift.kaydir(kayma)

    def pytest_report_header(self):
        return f"KOŞULLAR: {self.ortam}"

    def pytest_terminal_summary(self, terminalreporter):
        if terminalreporter.stats.get("failed") or terminalreporter.stats.get("error"):
            terminalreporter.write_line(f"Yinelemek için ortam: {self.ortam}")


def kur(config) -> None:
    girdi = getattr(config, "workerinput", None)
    if any(os.environ.get(ad) for ad in (SAAT, TOHUM, YUK, GECICI)) or (girdi or {}).get(TOHUM):
        config.pluginmanager.register(Kosullar(girdi), "testkit-kosullar")

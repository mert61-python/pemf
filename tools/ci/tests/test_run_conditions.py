# Author: mertaygn, cglrgrkn
"""Koşul düzeneği (Y846, Y847) KÖR değil: her koşul, tam o koşulda kırılacak biçimde yazılmış bir örnek testi kırmızıya çevirir; koşulsuz
koşuda aynı örneklerin hepsi yeşildir. Düzenek: `pemf_testkit.run_conditions`, `pemf_testkit.clock_shift`, `tools/testkit/js/clockShift.cjs`."""

from __future__ import annotations

import os
import shutil
import sqlite3
import subprocess
import sys
import time
from datetime import date, datetime
from types import SimpleNamespace

import pytest

from pemf_testkit import clock_shift, cocuk_yollari, kok, run_conditions

KOK = kok()
YIL = 366 * 86400
_KOSUL_ADLARI = (run_conditions.SAAT, run_conditions.KAYMA, run_conditions.TOHUM, run_conditions.YUK, "TZ")
_CONFTEST = f"""
import sys
sys.path[:0] = {cocuk_yollari()!r}
from pemf_testkit import run_conditions
run_conditions.saati_kur()
def pytest_configure(config):
    run_conditions.kur(config)
"""
_ORNEK = f"""
import sys, time
from datetime import date, datetime
GORULEN = []
def test_gun_sabit_yazilmis():
    assert date.today() <= date({date.today().year + 1}, 12, 31)
def test_gece_yarisi():
    once = date.today(); time.sleep(0.6); assert date.today() == once
def test_yerel_saat():
    assert datetime.fromtimestamp(0).hour == {datetime.fromtimestamp(0).hour}
def test_sira_1(): GORULEN.append(1)
def test_sira_2(): assert GORULEN == [1]
"""


def _ortam(**kosul: str) -> dict:
    return {**{k: v for k, v in os.environ.items() if k not in _KOSUL_ADLARI}, **kosul}


def _kos(tmp_path, **kosul: str) -> tuple[set[str], str]:
    """(düşen örnek testler, çıktı)."""
    (tmp_path / "conftest.py").write_text(_CONFTEST, encoding="utf-8")
    (tmp_path / "test_ornek.py").write_text(_ORNEK, encoding="utf-8")
    s = subprocess.run(
        [sys.executable, "-X", "utf8", "-m", "pytest", "-q", "-rf", "-p", "no:cacheprovider", "-p", "no:xdist"]
        + [f"--confcutdir={tmp_path}", f"--rootdir={tmp_path}", str(tmp_path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=_ortam(**kosul),
        cwd=tmp_path,
        timeout=120,
    )
    assert "5 passed" in s.stdout or " failed" in s.stdout, s.stdout + s.stderr
    return {r.split("::")[1].split(" ")[0] for r in s.stdout.splitlines() if r.startswith("FAILED")}, s.stdout


def test_KRITIK_kosulsuz_kosuda_orneklerin_hepsi_yesil(tmp_path):
    dusen, cikti = _kos(tmp_path)
    assert not dusen and "Yinelemek" not in cikti, cikti


# Gece yarısına 0,3 sn kala: gövde 0,6 sn uyuyor. TZ=KIR-14: bilgisayarın saat dilimi ne olursa olsun 14 saat ileri.
@pytest.mark.parametrize(
    "kosul,beklenen",
    [
        ({"TESTKIT_CLOCK": "+800d"}, {"test_gun_sabit_yazilmis"}),
        ({"TESTKIT_CLOCK": f"{date.today().isoformat()}T23:59:59.7@test"}, {"test_gece_yarisi"}),
        ({"TZ": "KIR-14"}, {"test_yerel_saat"}),
        ({"TESTKIT_SEED": "2"}, {"test_sira_2"}),
    ],
    ids=["gun", "gece-yarisi", "saat-dilimi", "sira"],
)
def test_KRITIK_her_kosul_kendi_bozuk_ornegini_kirmizi_yapar(tmp_path, kosul, beklenen):
    dusen, cikti = _kos(tmp_path, **kosul)
    assert dusen == beklenen, cikti
    if set(kosul) != {"TZ"}:
        ad, deger = next(iter(kosul.items()))
        assert f"Yinelemek için ortam: {ad}={deger}" in cikti


@pytest.fixture
def saat():
    once = clock_shift.kayma()
    yield clock_shift.kaydir
    clock_shift.kaydir(once)


def test_KRITIK_saat_her_yerde_ayni_kayar_gecen_sure_kaymaz(saat, tmp_path):
    taban, sayac = time.time() - clock_shift.kayma(), time.monotonic()
    saat(YIL)
    simdi = taban + YIL
    dosya = tmp_path / "yeni.txt"
    dosya.write_text("x")
    with os.scandir(tmp_path) as tarama:
        taranan = next(tarama).stat().st_mtime
    sqlite = sqlite3.connect(":memory:").execute("SELECT unixepoch('now')").fetchone()[0]
    for ad, deger in {
        "time.time": time.time(),
        "datetime.now": datetime.now().timestamp(),
        "SQLite": sqlite,
        "os.stat": dosya.stat().st_mtime,
        "os.scandir": taranan,
    }.items():
        assert deger == pytest.approx(simdi, abs=30), ad
    assert time.monotonic() - sayac < 30
    os.utime(dosya, (simdi - 500, simdi - 1000))
    assert (dosya.stat().st_atime, dosya.stat().st_mtime) == pytest.approx((simdi - 500, simdi - 1000), abs=0.01)
    saat(0)
    assert time.time() == pytest.approx(taban, abs=30), "kayma mutlaktır, birikmez"
    assert dosya.stat().st_mtime == pytest.approx(taban - 1000, abs=0.01), "diske gerçek saat yazılır"


def test_KRITIK_art_arda_iki_test_ayni_ana_kurulmaz(saat, monkeypatch):
    """Aynı ana kurulsaydı saat her testte yarım saniye geri gider, süre ölçen ürün kodu testten teste yanlış görürdü."""
    monkeypatch.setenv(run_conditions.SAAT, "+10d@test")
    monkeypatch.setenv(run_conditions.KAYMA, "0")
    kosullar, kaymalar = run_conditions.Kosullar(isci=True), []
    for _ in range(3):
        kosullar.pytest_runtest_setup(item=None)
        kaymalar.append(clock_shift.kayma())
        assert float(os.environ[run_conditions.KAYMA]) == kaymalar[-1], "testin açtığı node süreci aynı saati görür"
    assert kaymalar == [10 * 86400, 9 * 86400, 10 * 86400]


def test_saat_yazimlari():
    simdi = datetime(2027, 1, 1, 12).timestamp()
    assert run_conditions.saat_coz("+366d", simdi) == (YIL, False)
    assert run_conditions.saat_coz("-90m@test", simdi) == (-5400, True)
    assert run_conditions.saat_coz("2027-01-02T12:00:00", simdi) == (86400, False)
    for bozuk in ("+366d@dosya", "yarın"):
        with pytest.raises(ValueError):
            run_conditions.saat_coz(bozuk, simdi)


def test_KRITIK_karisik_sira_tohumla_yinelenir_dosyayi_bolmez():
    testler = [
        SimpleNamespace(nodeid=f"test_{d}.py::{s}test_{i}") for d in "abcd" for s in ("", "TestX::") for i in range(4)
    ]
    adlar = [t.nodeid for t in testler]
    bir, iki = ([t.nodeid for t in run_conditions.karistir(testler, tohum)] for tohum in (1, 2))
    assert bir == [t.nodeid for t in run_conditions.karistir(testler, 1)]
    assert sorted(bir) == sorted(adlar) and bir != adlar and bir != iki
    dosyalar = [a.split("::")[0] for a in bir]
    assert sum(a != b for a, b in zip(dosyalar, dosyalar[1:])) == 3, "dosyanın testleri bitişik kalmalı"


def test_KRITIK_yuk_kosu_boyunca_surer_sonra_kapanir(monkeypatch):
    monkeypatch.setenv(run_conditions.YUK, "1")
    isci, ana = run_conditions.Kosullar(isci=True), run_conditions.Kosullar(isci=False)
    try:
        isci.pytest_sessionstart()
        ana.pytest_sessionstart()
        assert not isci._yakicilar, "xdist işçileri ayrıca yük açmaz"
        (yakici,) = ana._yakicilar
        assert yakici.poll() is None
    finally:
        ana.pytest_unconfigure()
    assert yakici.poll() is not None


def test_KRITIK_yuk_sureci_kosu_olurse_kendisi_de_cikar(monkeypatch):
    monkeypatch.setenv(run_conditions.YUK, "1")
    ana = run_conditions.Kosullar(isci=False)
    ana.pytest_sessionstart()
    ana._yakicilar[0].stdin.close()  # ana süreç ölünce borunun ucu kapanır
    assert ana._yakicilar[0].wait(60) == 0


_JS = r"""
process.env.TESTKIT_CLOCK = process.argv[1];
delete process.env.TESTKIT_CLOCK_DELTA;
const Real = Date, before = Date.now();
const set = require(process.argv[2]);
const days = (d) => Math.round((d - before) / 864e5);
const spied = Date.now; Date.now = () => 5; const mocked = Date.now(); Date.now = spied;
console.log(JSON.stringify([days(Date.now()), days(new Date()), new Date(0).getTime(), new Date() instanceof Date, typeof Date(), mocked,
  Date.UTC(1970, 0, 2), typeof set, Math.round(process.env.TESTKIT_CLOCK_DELTA / 86400),
  typeof set === "function" ? [set(), days(Date.now()), set(), days(Date.now())].filter((x) => x) : 0]));
"""


@pytest.mark.parametrize(
    "saat_metni,her_test", [("+366d", '"object",366,0'), ("+366d@test", '"function",366,[365,366]')]
)
def test_KRITIK_arayuz_saati_de_kayar(saat_metni, her_test):
    node = shutil.which("node")
    assert node, "node yok: arayüz testleri de koşamaz"
    s = subprocess.run(
        [node, "-e", _JS, saat_metni, str(KOK / "tools/testkit/js/clockShift.cjs")],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=_ortam(),
        timeout=60,
    )
    assert s.stdout.strip() == f'[366,366,0,true,"string",5,86400000,{her_test}]', s.stdout + s.stderr

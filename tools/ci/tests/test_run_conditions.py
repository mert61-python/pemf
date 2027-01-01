# Author: mertaygn, cglrgrkn
"""Koşul düzeneği (Y846, Y847) KÖR değil: her koşul, tam o koşulda kırılacak biçimde yazılmış bir örnek testi kırmızıya çevirir; koşulsuz
koşuda aynı örneklerin hepsi yeşildir. Düzenek: `pemf_testkit.run_conditions`, `pemf_testkit.clock_shift`, `tools/testkit/js/clockShift.cjs`."""

from __future__ import annotations

import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from datetime import date, datetime
from types import SimpleNamespace

import pytest

from pemf_testkit import clock_shift, cocuk_yollari, kok, run_conditions

KOK = kok()
pytestmark = pytest.mark.gercek_saat  # iç koşular ve node, saati bu testin verdiği koşuldan alır
YIL = 366 * 86400
_KOSUL_ADLARI = (
    run_conditions.SAAT,
    run_conditions.KAYMA,
    run_conditions.TOHUM,
    run_conditions.YUK,
    run_conditions.GECICI,
    "TZ",
    "NODE_OPTIONS",
)
_CONFTEST = f"""
import sys
sys.path[:0] = {cocuk_yollari()!r}
from pemf_testkit import run_conditions
run_conditions.geciciyi_kur()
run_conditions.saati_kur()
def pytest_configure(config):
    run_conditions.kur(config)
"""


def _ornek() -> str:
    return f"""
import sys, time
from datetime import date, datetime
GORULEN = []
def test_gun_sabit_yazilmis():
    assert date.today() <= date({date.today().year + 1}, 12, 31)
def test_gece_yarisi():
    once = date.today(); time.sleep(0.6); assert date.today() == once
def test_yerel_saat():
    assert datetime.fromtimestamp(0).hour == 0
def test_yol_sade(tmp_path):
    assert {run_conditions.KULLANICI!r} not in str(tmp_path)
def test_sira_1(): GORULEN.append(1)
def test_sira_2(): assert GORULEN == [1]
"""


class _Test:
    """Toplanan testin düzeneğin baktığı iki yüzü."""

    def __init__(self, nodeid="test_a.py::test_1", *isaretler: str):
        self.nodeid, self._isaretler = nodeid, isaretler

    def get_closest_marker(self, ad):
        return ad if ad in self._isaretler else None


def _ortam(**kosul: str) -> dict:
    """Dış koşunun koşulu iç koşuya geçmez; saat dilimi verilmediyse UTC."""
    gecici = tempfile.gettempdir().partition(run_conditions.KULLANICI)[0]
    return {
        **{k: v for k, v in os.environ.items() if k not in _KOSUL_ADLARI},
        "TZ": "UTC0",
        "TEMP": gecici,
        "TMP": gecici,
        **kosul,
    }


def _kos(tmp_path, **kosul: str) -> tuple[set[str], str]:
    """(düşen örnek testler, çıktı)."""
    (tmp_path / "conftest.py").write_text(_CONFTEST, encoding="utf-8")
    (tmp_path / "test_ornek.py").write_text(_ornek(), encoding="utf-8")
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
    assert "6 passed" in s.stdout or " failed" in s.stdout, s.stdout + s.stderr
    return {r.split("::")[1].split(" ")[0] for r in s.stdout.splitlines() if r.startswith("FAILED")}, s.stdout


def test_KRITIK_kosulsuz_kosuda_orneklerin_hepsi_yesil(tmp_path):
    dusen, cikti = _kos(tmp_path)
    assert not dusen and "Yinelemek" not in cikti, cikti


# Gece yarısına 0,3 sn kala: gövde 0,6 sn uyuyor. TZ=KIR-14: bilgisayarın saat dilimi ne olursa olsun 14 saat ileri.
@pytest.mark.parametrize(
    "kosul,beklenen",
    [
        ({"TESTKIT_CLOCK": "+800d"}, {"test_gun_sabit_yazilmis"}),
        ({"TESTKIT_CLOCK": "BUGÜNT23:59:59.7@test"}, {"test_gece_yarisi"}),
        ({"TZ": "KIR-14"}, {"test_yerel_saat"}),
        ({"TESTKIT_SEED": "5"}, {"test_sira_2"}),
        ({"TESTKIT_TEMP": "1"}, {"test_yol_sade"}),
    ],
    ids=["gun", "gece-yarisi", "saat-dilimi", "sira", "gecici-klasor"],
)
def test_KRITIK_her_kosul_kendi_bozuk_ornegini_kirmizi_yapar(tmp_path, kosul, beklenen):
    kosul = {ad: deger.replace("BUGÜN", date.today().isoformat()) for ad, deger in kosul.items()}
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
    dosya.write_text("x", encoding="utf-8")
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
    kosullar, kaymalar = run_conditions.Kosullar({}), []
    for _ in range(3):
        kosullar.pytest_runtest_setup(_Test())
        kaymalar.append(clock_shift.kayma())
        assert float(os.environ[run_conditions.KAYMA]) == kaymalar[-1], "testin açtığı node süreci aynı saati görür"
    assert kaymalar == [10 * 86400 - 10, 10 * 86400, 10 * 86400 - 10]


def test_KRITIK_gercek_saat_isaretli_testte_saat_kaymaz_sonrakinde_yine_kayar(saat, monkeypatch):
    monkeypatch.setenv(run_conditions.SAAT, "+10d")
    monkeypatch.setenv(run_conditions.KAYMA, "864000.0")
    kosullar = run_conditions.Kosullar({})
    for isaretler, beklenen in (((), 864000), (("gercek_saat",), 0), ((), 864000)):
        kosullar.pytest_runtest_setup(_Test("test_a.py::test_1", *isaretler))
        assert clock_shift.kayma() == float(os.environ[run_conditions.KAYMA]) == beklenen


def test_saat_yazimlari():
    simdi = datetime(2027, 1, 1, 12).timestamp()
    assert run_conditions.saat_coz("+366d", simdi) == (YIL, False)
    assert run_conditions.saat_coz("-90m@test", simdi) == (-5400, True)
    assert run_conditions.saat_coz("2027-01-02T12:00:00", simdi) == (86400, False)
    for bozuk in ("+366d@dosya", "yarın"):
        with pytest.raises(ValueError):
            run_conditions.saat_coz(bozuk, simdi)


def test_KRITIK_karisik_sira_tohumla_yinelenir_dosyayi_bolmez():
    testler = [_Test(f"test_{d}.py::{s}test_{i}") for d in "abcd" for s in ("", "TestX::") for i in range(4)]
    adlar = [t.nodeid for t in testler]
    bir, iki = ([t.nodeid for t in run_conditions.karistir(testler, tohum)] for tohum in (1, 2))
    assert bir == [t.nodeid for t in run_conditions.karistir(testler, 1)]
    assert sorted(bir) == sorted(adlar) and bir != adlar and bir != iki
    dosyalar = [a.split("::")[0] for a in bir]
    assert sum(a != b for a, b in zip(dosyalar, dosyalar[1:])) == 3, "dosyanın testleri bitişik kalmalı"
    sirali = [_Test(f"test_z.py::test_{i}", *(["dosya_sirasi"] if i == 5 else [])) for i in range(6)]
    karisik = [t.nodeid for t in run_conditions.karistir(testler + sirali, 1)]
    assert [a for a in karisik if a.startswith("test_z")] == [t.nodeid for t in sirali]


def test_KRITIK_tohum_iscilere_gecer_testin_actigi_ic_pytest_e_gecmez(monkeypatch):
    monkeypatch.setenv(run_conditions.TOHUM, "7")
    ana, dugum = run_conditions.Kosullar(), SimpleNamespace(workerinput={})
    ana.pytest_configure_node(dugum)
    assert run_conditions.TOHUM not in os.environ, "iç pytest kendi yazdığı sırayla koşmalı"
    isci = run_conditions.Kosullar(dugum.workerinput)
    testler = [_Test(f"test_a.py::test_{i}") for i in range(9)]
    for eklenti in (ana, isci):
        sira = list(testler)
        eklenti.pytest_collection_modifyitems(sira)
        assert sira == run_conditions.karistir(testler, 7) != testler
    assert "TESTKIT_SEED=7" in ana.ortam


def test_KRITIK_yuk_yerel_makinede_acilmaz(monkeypatch):
    """01.01.2027: yerelde açılan yük, sekiz oturumun paylaştığı makine donarken koşuyordu."""
    monkeypatch.setenv(run_conditions.YUK, "20")
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    with pytest.raises(pytest.UsageError, match="yalnız GitHub"):
        run_conditions.Kosullar()


def test_KRITIK_yuk_kosu_boyunca_surer_sonra_kapanir(monkeypatch):
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    monkeypatch.setenv(run_conditions.YUK, "1")
    ana, isci = run_conditions.Kosullar(), run_conditions.Kosullar({})
    try:
        isci.pytest_sessionstart()
        ana.pytest_sessionstart()
        assert not isci._yakicilar and run_conditions.YUK not in os.environ, "işçi ya da iç pytest ayrıca yük açmaz"
        (yakici,) = ana._yakicilar
        assert yakici.poll() is None
    finally:
        ana.pytest_unconfigure()
    assert yakici.poll() is not None


def test_KRITIK_yuk_sureci_kosu_olurse_kendisi_de_cikar(monkeypatch):
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    monkeypatch.setenv(run_conditions.YUK, "1")
    ana = run_conditions.Kosullar()
    ana.pytest_sessionstart()
    (yakici,) = ana._yakicilar
    try:
        yakici.stdin.close()  # ana süreç ölünce borunun ucu kapanır
        assert yakici.wait(60) == 0
    finally:
        yakici.kill()  # test kırmızıysa süreç sonsuza dek bir çekirdek yakardı


_JS = r"""
process.env.TESTKIT_CLOCK = process.argv[1];
delete process.env.TESTKIT_CLOCK_DELTA;
const Real = Date, before = Date.now();
const set = require(process.argv[2]);
const days = (d) => Math.round((d - before) / 864e5);
const spied = Date.now; Date.now = () => 5; const mocked = Date.now(); Date.now = spied;
console.log(JSON.stringify([days(Date.now()), days(new Date()), new Date(0).getTime(), new Date() instanceof Date, typeof Date(), mocked,
  Date.UTC(1970, 0, 2), typeof set, Math.round(process.env.TESTKIT_CLOCK_DELTA / 86400),
  typeof set === "function" ? [set(), Date.now(), set(), Date.now()].filter((x) => x).map((t, i, a) => Math.round((t - a[0]) / 1e3)) : 0]));
"""


@pytest.mark.parametrize("saat_metni,her_test", [("+366d", '"object",366,0'), ("+366d@test", '"function",366,[0,10]')])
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


@pytest.mark.parametrize("nerede", ["kosunun_kurdugu", "olagan_gecici", "ic_kosunun_gecicisi"])
def test_KRITIK_TS3_kosu_sonunda_HICBIR_klasor_silinmez(monkeypatch, tmp_path, nerede):
    """Geçici klasör koşu sırasında değişmişse (ya da iç koşu başka TEMP aldıysa) ondan hesaplanan hedef kullanıcının kendi klasörüdür.
    Silme işlevlerinin hepsi SAHTEDİR: test kırmızıyken de bir şey silinmez."""
    silinen: list[str] = []
    for modul, ad in ((shutil, "rmtree"), (os, "remove"), (os, "unlink"), (os, "rmdir"), (os, "removedirs")):
        monkeypatch.setattr(modul, ad, lambda yol, *a, **k: silinen.append(str(yol)))
    monkeypatch.setenv(run_conditions.GECICI, "1")
    ev = tmp_path / "Users" / "merta"
    sahte = ev / "AppData" / "Local" / "Temp" / run_conditions.KULLANICI / "AppData" / "Yerel" / "Geçici dosyalar"
    yollar = {
        "kosunun_kurdugu": sahte,
        "olagan_gecici": ev / "AppData" / "Local" / "Temp",
        "ic_kosunun_gecicisi": sahte / "pytest-of-merta" / "pytest-0" / "test_x0" / "tmp",
    }
    yollar[nerede].mkdir(parents=True)
    monkeypatch.setattr(tempfile, "tempdir", str(yollar[nerede]))
    run_conditions.Kosullar().pytest_unconfigure()
    monkeypatch.undo()
    assert silinen == [] and yollar[nerede].is_dir()

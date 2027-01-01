# Author: mertaygn, cglrgrkn
"""Hiçbir şey ölçmeden biten test kırmızıdır (Y847, H sınıfı). Düzenek: `pemf_testkit.measured`; arayüz eşi `setupIsolation.test.tsx`."""

from __future__ import annotations

import os
import re
import subprocess
import sys

import pytest
from _pytest.assertion import rewrite

from pemf_testkit import cocuk_yollari, kok

KOK = kok()
_CONFTEST = f"""
import sys
sys.path[:0] = {cocuk_yollari()!r}
from pemf_testkit import measured
measured.saymayi_ac()
def pytest_configure(config):
    measured.kur(config)
"""
_ORNEK = """
import warnings, weakref
from unittest import mock
import pytest
def _olc(x): assert x
@pytest.fixture
def hazir(): assert True
def test_bos_kume():
    for x in []: assert x
def test_erken_cikan():
    if True: return
    assert False
def test_iddia_yalniz_fiksturde(hazir): pass
def test_onceki_iddiali(): assert True
def test_iddiasiz(): print("çalıştı")
def test_dolu_kume():
    for x in [1]: assert x
def test_yardimcidaki_iddia(): _olc(1)
def test_beklenen_hata():
    with pytest.raises(ValueError): int("x")
def test_beklenen_hata_grubu():
    with pytest.RaisesGroup(ValueError): raise ExceptionGroup("g", [ValueError()])
def test_beklenen_uyari():
    with pytest.warns(UserWarning): warnings.warn("u")
def test_sahtenin_kendi_iddiasi():
    m = mock.Mock(); m(1); m.assert_called_once_with(1)
class Nesne: pass
def test_iddia_nesneyi_tutmaz():
    nesne = Nesne(); iz = weakref.ref(nesne)
    assert nesne is not None and str(nesne)
    del nesne
    assert iz() is None
def test_atlanan(): pytest.skip("neden")
def test_kendi_hatasi(): raise RuntimeError("asıl neden")
"""
OLCMEYEN = {"test_bos_kume", "test_erken_cikan", "test_iddia_yalniz_fiksturde", "test_iddiasiz"}


def test_KRITIK_olcmeyen_test_KIRMIZI_olcen_atlanan_ve_dusen_aynen(tmp_path):
    (tmp_path / "conftest.py").write_text(_CONFTEST, encoding="utf-8")
    (tmp_path / "test_ornek.py").write_text(_ORNEK, encoding="utf-8")
    r = subprocess.run(
        [sys.executable, "-m", "pytest", "-q", "-rA", "-p", "no:cacheprovider", "test_ornek.py"],
        cwd=tmp_path,
        env={**{k: v for k, v in os.environ.items() if k != "PYTEST_ADDOPTS"}, "PYTHONIOENCODING": "utf-8"},
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
    )
    dusen = set(re.findall(r"^FAILED \S+::(\w+)", r.stdout, re.M))
    assert dusen == OLCMEYEN | {"test_kendi_hatasi"}, r.stdout[-3000:]
    assert r.stdout.count("TEST HİÇBİR ŞEY ÖLÇMEDİ") >= len(OLCMEYEN)
    assert "FAILED test_ornek.py::test_kendi_hatasi - RuntimeError: asıl neden" in r.stdout, (
        "testin kendi hatası örtüldü"
    )
    assert "1 skipped" in r.stdout


def test_KRITIK_TS4_sayac_acilmadiysa_kural_da_konmaz(tmp_path):
    """Eklentiyi kendi kök klasörüyle yükleyen iç koşu kök conftest'i okumaz: sayaç kapalıyken dolu test «ölçmedi» diye düşmemeli."""
    (tmp_path / "conftest.py").write_text(_CONFTEST.replace("measured.saymayi_ac()\n", ""), encoding="utf-8")
    (tmp_path / "test_ornek.py").write_text("def test_dolu(): assert 1\n", encoding="utf-8")
    r = subprocess.run(
        [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "test_ornek.py"],
        cwd=tmp_path,
        env={k: v for k, v in os.environ.items() if k != "PYTEST_ADDOPTS"},
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
    )
    assert r.returncode == 0 and "1 passed" in r.stdout, r.stdout[-2000:]


def test_KRITIK_duzenek_bu_suitte_ACIK_ve_eski_derlenmis_dosya_kullanilmaz(pytestconfig):
    """Ayrı önbellek adı olmazsa eski `.pyc`ler sayaçsız okunur, bütün testler düşer."""
    sayac = pytestconfig.pluginmanager.get_plugin("testkit-olcum")
    once = sayac.sayi
    assert rewrite.PYC_TAIL.startswith("-sayac.")
    assert sayac.sayi == once + 1


@pytest.mark.parametrize(
    "dosya, kural",
    [
        ("frontend/ui/jest.setup.ts", "expect.hasAssertions();"),
        ("frontend/web/vite.config.ts", "expect: { requireAssertions: true }"),
    ],
)
def test_arayuz_ve_sitede_de_ACIK(dosya, kural):
    satirlar = [s for s in (KOK / dosya).read_text(encoding="utf-8").splitlines() if kural in s]
    assert len(satirlar) == 1 and not satirlar[0].lstrip().startswith("//")

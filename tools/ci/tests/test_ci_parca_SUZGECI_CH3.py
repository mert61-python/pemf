# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""CH3 (istem 99 · Y438) — CI parçası test kökleri + `--ci-parca-dosyalari` süzgeciyle toplanır; dosya ARGÜMANLARIYLA AYNI düğümler.

ÖLÇÜLEN: parça işi `pytest @ci_parca.txt` (~245 dosya argümanı) ilk teste dek 216 sn bekliyordu (pytest 9.1.1 dosya argümanı başına
`tests/` dizinini önbelleksiz yeniden topluyor — tools/testkit/src/pemf_testkit/ci_parca_suzgeci.py). Süzgeçle yerel CI eşinde 250 sn → 21 sn.
SÖZLEŞME: (1) süzgeçli toplama, aynı dosyaları argüman vermekle AYNI düğüm listesini AYNI sırayla verir; listede olmayan test modülü
İÇE AKTARILMAZ; xdist işçilerine de geçer · (2) depo conftest'i seçeneği kaydeder, `pytest_configure`'da listeyi okur ve
`pytest_ignore_collect`'e bağlar · (3) geçersiz liste (düğüm kimliği, bulunamayan / test olmayan dosya, boş) KULLANIM HATASI — sessiz
eksik parça yok · (4) `ci_parca.py bol` yalnız dosya hedeflerinde yeni biçimi, düğüm kimliğinde eski argüman biçimini yazar.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import TESTKIT_YOLU, kok, suit_yollari
from pemf_testkit import ci_parca_suzgeci as cps

KOK = kok()

_CONFTEST = """
import sys
sys.path.insert(0, {testkit!r})
from pemf_testkit import ci_parca_suzgeci


def pytest_addoption(parser):
    ci_parca_suzgeci.ekle(parser)


def pytest_configure(config):
    ci_parca_suzgeci.kur(config)


def pytest_ignore_collect(collection_path, config):
    return ci_parca_suzgeci.yoksay(collection_path, config)
"""

#: sahte ağaç: dosya → içerik (listede olmayanlar içe aktarılırsa iz dosyası bırakır)
_IZ = "from pathlib import Path\nPath(__file__).with_suffix('.ICE_AKTARILDI').write_text('x')\n"
_DOSYALAR = {
    "tests/yardimci_ch3.py": "DEGER = 7\n",
    "tests/test_a.py": "def test_1():\n    pass\n\ndef test_2():\n    pass\n",
    "tests/test_b.py": "import pytest\n\n@pytest.mark.parametrize('x', [1, 2, 3])\ndef test_p(x):\n    pass\n",
    "tests/test_c.py": _IZ + "def test_c():\n    pass\n",
    "tests/test_d.py": "import yardimci_ch3\n\nclass TestSinif:\n    def test_m(self):\n        assert yardimci_ch3.DEGER == 7\n",
    "tests/test_e.py": _IZ + "def test_e():\n    pass\n",
    "tests/f_test.py": "def test_f():\n    pass\n",
    "tests/test_g.py": "def test_g():\n    pass\n",
}
_LISTE = ["tests/f_test.py", "tests/test_a.py", "tests/test_b.py", "tests/test_d.py", "tests/test_g.py"]


def _agac(tmp_path: Path) -> Path:
    d = tmp_path / "proje"
    (d / "tests").mkdir(parents=True)
    (d / "pytest.ini").write_text("[pytest]\npython_files = test_*.py *_test.py\n", encoding="utf-8")
    (d / "tests" / "conftest.py").write_text(_CONFTEST.format(testkit=str(TESTKIT_YOLU)), encoding="utf-8")
    for ad, icerik in _DOSYALAR.items():
        (d / ad).write_text(icerik, encoding="utf-8")
    return d


def _pytest(cwd: Path, *argv: str) -> subprocess.CompletedProcess:
    # Dış koşunun pytest / kapsam değişkenleri iç koşuya SIZMASIN (CI adımı --cov + xdist altında koşar).
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PYTEST_", "COV_CORE_", "COVERAGE_"))}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return subprocess.run(
        [sys.executable, "-m", "pytest", "-p", "no:cacheprovider", "-p", "no:randomly", *argv],
        cwd=cwd, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300,
    )  # fmt: skip


def _dugumler(cikti: str) -> list[str]:
    return [s.strip() for s in cikti.splitlines() if "::" in s and not s.startswith(("FAILED", "ERROR"))]


def test_KRITIK_suzgecli_toplama_ARGUMANLA_ayni_dugumler_ve_SIRA_listede_olmayan_ICE_AKTARILMAZ(tmp_path):
    d = _agac(tmp_path)
    liste = tmp_path / "liste.txt"
    liste.write_text(
        "# yorum\n\n" + "\n".join(x.replace("/", "\\") if i == 1 else x for i, x in enumerate(_LISTE)) + "\n", "utf-8"
    )
    eski = _pytest(d, *_LISTE, "--collect-only", "-q")
    assert eski.returncode == 0, eski.stdout[-2000:] + eski.stderr[-2000:]
    yeni = _pytest(d, "tests", f"{cps.SECENEK}={liste}", "--collect-only", "-q")
    assert yeni.returncode == 0, yeni.stdout[-2000:] + yeni.stderr[-2000:]
    assert _dugumler(eski.stdout) == _dugumler(yeni.stdout), (eski.stdout, yeni.stdout)
    assert len(_dugumler(yeni.stdout)) == 8, yeni.stdout
    # KARŞIT: süzgeçsiz `tests` listede olmayanları da toplar (süzgeç gerçekten süzüyor; ağaç kör değil)
    hepsi = _pytest(d, "tests", "--collect-only", "-q")
    assert len(_dugumler(hepsi.stdout)) == 10 and sorted((d / "tests").glob("*.ICE_AKTARILDI")), hepsi.stdout
    for iz in (d / "tests").glob("*.ICE_AKTARILDI"):
        iz.unlink()
    yeni2 = _pytest(d, "tests", f"{cps.SECENEK}={liste}", "--collect-only", "-q")
    assert yeni2.returncode == 0 and not sorted((d / "tests").glob("*.ICE_AKTARILDI")), (
        "listede olmayan modül içe aktarıldı"
    )


def test_KRITIK_suzgec_xdist_ISCILERINE_gecer_ve_ayni_testler_KOSAR(tmp_path):
    d = _agac(tmp_path)
    liste = tmp_path / "liste.txt"
    liste.write_text("\n".join(_LISTE) + "\n", encoding="utf-8")
    sonuc = {}
    for ad, argv in (("eski", _LISTE), ("yeni", ["tests", f"{cps.SECENEK}={liste}"])):
        r = _pytest(d, *argv, "-n", "2", "--dist", "loadgroup", "-v")
        assert r.returncode == 0 and re.search(r"\b8 passed\b", r.stdout), f"{ad}: {r.stdout[-2500:]}{r.stderr[-1500:]}"
        sonuc[ad] = sorted(re.findall(r"\[gw\d+\] \[\s*\d+%\] PASSED (\S+)", r.stdout))
    assert sonuc["eski"] == sonuc["yeni"] and len(sonuc["yeni"]) == 8, sonuc


def test_KRITIK_depo_conftest_SECENEGI_kaydeder_LISTEYI_okur_ve_SUZGECI_baglar(tmp_path):
    """Gerçek conftest (alt süreç, tek işçi): bu dosya + bir küçük kapı dosyası listede → yalnız onların düğümleri toplanır."""
    secili = ["tools/ci/tests/test_ci_parca_SUZGECI_CH3.py", "tools/ci/tests/test_ci_parca_BELIRLENIMCI_CH2.py"]
    liste = tmp_path / "liste.txt"
    liste.write_text("\n".join(secili) + "\n", encoding="utf-8")
    r = _pytest(
        KOK,
        *suit_yollari(),
        f"{cps.SECENEK}={liste}",
        "--collect-only",
        "-q",
        "-p",
        "no:xdist",
        f"--basetemp={tmp_path / 'bt'}",
    )
    assert r.returncode == 0, r.stdout[-2500:] + r.stderr[-2500:]
    dosyalar = {s.split("::", 1)[0].replace("\\", "/") for s in _dugumler(r.stdout)}
    assert dosyalar == set(secili), dosyalar


def test_KRITIK_gecersiz_liste_KULLANIM_HATASI(tmp_path):
    kok = tmp_path
    (kok / "tests").mkdir()
    (kok / "tests" / "test_var.py").write_text("def test_x():\n    pass\n", encoding="utf-8")
    (kok / "tests" / "yardimci.py").write_text("", encoding="utf-8")
    liste = tmp_path / "l.txt"
    for satir in ("tests/test_var.py::test_x", "tests/test_yok.py", "tests/yardimci.py", "tests"):
        liste.write_text(f"tests/test_var.py\n{satir}\n", encoding="utf-8")
        with pytest.raises(pytest.UsageError, match=re.escape(satir)):
            cps.oku(liste, kok)
    liste.write_text("# yalnız yorum\n\n", encoding="utf-8")
    with pytest.raises(pytest.UsageError, match="BOŞ"):
        cps.oku(liste, kok)
    with pytest.raises(pytest.UsageError, match="okunamadı"):
        cps.oku(tmp_path / "yok.txt", kok)
    liste.write_text("tests\\test_var.py\n", encoding="utf-8")
    assert cps.oku(liste, kok) == frozenset({os.path.normcase(os.path.abspath(kok / "tests" / "test_var.py"))})


def test_KRITIK_ci_parca_YALNIZ_dosya_hedefinde_suzgec_DUGUM_kimliginde_ARGUMAN(tmp_path):
    import importlib.util

    spec = importlib.util.spec_from_file_location("ci_parca_ch3", KOK / "tools" / "ci" / "ci_parca.py")
    cp = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cp)
    assert cp.SUZGEC_SECENEGI == cps.SECENEK
    liste = tmp_path / "p_dosyalar.txt"
    dosyalar = ["tests/test_a.py", "tests/test_b.py"]
    assert cp.arguman_satirlari(dosyalar, liste) == [*suit_yollari(), f"{cps.SECENEK}={liste.resolve()}"]
    assert liste.read_text(encoding="utf-8").split() == dosyalar
    liste.unlink()
    dugumlu = ["tests/test_a.py", "tests/test_b.py::test_1[x]"]
    assert cp.arguman_satirlari(dugumlu, liste) == dugumlu and not liste.exists()
    assert cp.arguman_satirlari([], liste) == [] and not liste.exists()

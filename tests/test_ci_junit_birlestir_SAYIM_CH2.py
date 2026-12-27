# -*- coding: utf-8 -*-
"""CH2 (istem 99 · Y438) — JUNIT BİRLEŞTİRME + TEST SAYISI (`tools/ci/ci_junit_birlestir.py`): parçalı backend'de KAYBOLAN test olmaz.

· `toplama` pytest'in GERÇEK toplamasını (classname, name) olarak yazar — junit'in yazacağı biçim (pytest `mangle_test_address`);
  modül düzeyi atlama da beklenen listeye girer; toplama hatası çıkışı kırmızı yapar.
· `birlestir` K parça junit'ini tek `<testsuite>`ta birleştirir (mevcut kapılar okur) ve birleşik düğümler = toplama listesi; eksik parça
  dosyası, KAYBOLAN / FAZLA düğüm, beyan ↔ testcase farkı KIRMIZI; xdist `@grup` soneki karşılaştırmada atılır.
Uçtan uca: sahte ağaçta (tmp_path, kendi `pytest.ini`si — depo conftest'i YOK) gerçek pytest + xdist loadgroup koşusu iki parçaya bölünür.
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
BETIK = KOK / "tools" / "ci" / "ci_junit_birlestir.py"
_spec = importlib.util.spec_from_file_location("ci_junit_birlestir_ch2", BETIK)
jb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(jb)


@pytest.mark.parametrize(
    "dugum",
    [
        "tests/test_a.py::test_bir",
        "tests/test_a.py::Sinif::test_iki[x-y]",
        "tests/alt/test_b.py::test_uc[e@posta]",
        "tests/test_a.py::test_dort[a.b::c[d]]",
        "tests/test_a.py",
        "tests/test_a.py::test_bes[\\u0131\\x1b]",
    ],
)
def test_KRITIK_adres_PYTEST_junitxml_ile_BIREBIR_ve_yedek_esi_ayni(dugum, monkeypatch):
    from _pytest.junitxml import bin_xml_escape, mangle_test_address

    adlar = mangle_test_address(dugum)
    assert jb.adres(dugum) == (".".join(adlar[:-1]), str(bin_xml_escape(adlar[-1])))
    # birleştirme işinde pytest yok → yedek eş (XML'e uygun adlarda aynı sonuç)
    monkeypatch.setitem(sys.modules, "_pytest.junitxml", None)
    if "\\x1b" not in dugum:
        assert jb.adres(dugum) == (".".join(adlar[:-1]), adlar[-1])


@pytest.mark.parametrize(
    ("ad", "beklenen"),
    [
        ("test_a", "test_a"),
        ("test_a@seri", "test_a"),
        ("test_a[1]@g", "test_a[1]"),
        ("test_a[e@posta]", "test_a[e@posta]"),
    ],
)
def test_KRITIK_grupsuz_xdist_soneki_ile_parametre_ayrimi(ad, beklenen):
    assert jb.grupsuz(ad) == beklenen


def _junit(yol: Path, kayitlar: list[tuple[str, str, str | None]], beyan: int | None = None) -> Path:
    """kayıtlar: (classname, name, None | 'failure' | 'error' | 'skipped')."""
    govde = []
    for c, n, durum in kayitlar:
        ic = f'<{durum} message="m">ayrinti</{durum}>' if durum else ""
        govde.append(f'<testcase classname="{c}" name="{n}" time="0.5">{ic}</testcase>')
    sayi = len(kayitlar) if beyan is None else beyan
    yol.write_text(
        f'<?xml version="1.0" encoding="utf-8"?><testsuites name="pytest tests"><testsuite name="pytest" tests="{sayi}">'
        + "".join(govde)
        + "</testsuite></testsuites>",
        encoding="utf-8",
    )
    return yol


def _toplama(yol: Path, dugumler, atlanan=()) -> Path:
    yol.write_text(
        json.dumps(
            {"dugumler": list(dugumler), "atlanan_moduller": list(atlanan), "toplama_hatalari": [], "pytest_cikis": 0}
        ),
        encoding="utf-8",
    )
    return yol


P1 = [("tests.test_a", "test_1", None), ("tests.test_a.S", "test_2[x]", "failure"), ("", "tests.test_c", "skipped")]
P2 = [("tests.test_b", "test_3@seri", None), ("tests.test_b", "test_4", "error")]
BEKLENEN = [
    ["tests.test_a", "test_1"],
    ["tests.test_a.S", "test_2[x]"],
    ["tests.test_b", "test_3"],
    ["tests.test_b", "test_4"],
]


def test_KRITIK_birlestir_TEK_suit_sayilar_ve_mevcut_kapilarin_okudugu_bicim(tmp_path, capsys):
    p = [_junit(tmp_path / "pytest-junit-parca1.xml", P1), _junit(tmp_path / "pytest-junit-parca2.xml", P2)]
    t = _toplama(tmp_path / "t.json", BEKLENEN, [["", "tests.test_c"]])
    cikti = tmp_path / "pytest-junit.xml"
    assert jb.birlestir(p, 2, t, cikti) == 0
    kok = ET.parse(cikti).getroot()
    suit = list(kok.iter("testsuite"))
    assert len(suit) == 1 and suit[0].get("tests") == "5"
    assert (suit[0].get("failures"), suit[0].get("errors"), suit[0].get("skipped")) == ("1", "1", "1")
    assert float(suit[0].get("time")) == pytest.approx(2.5)
    assert [tc.get("name") for tc in kok.iter("testcase")] == [
        "test_1",
        "test_2[x]",
        "tests.test_c",
        "test_3@seri",
        "test_4",
    ]
    assert "test sayısı denetimi: toplama 5 · parçalar 5" in capsys.readouterr().out


def test_KRITIK_KAYBOLAN_ve_FAZLA_dugum_KIRMIZI(tmp_path, capsys):
    p = [_junit(tmp_path / "pytest-junit-parca1.xml", P1), _junit(tmp_path / "pytest-junit-parca2.xml", P2)]
    eksik = _toplama(tmp_path / "e.json", [*BEKLENEN, ["tests.test_d", "test_5"]], [["", "tests.test_c"]])
    assert jb.birlestir(p, 2, eksik, tmp_path / "o.xml") == 1
    assert "KAYBOLAN 1 test" in capsys.readouterr().out
    fazla = _toplama(tmp_path / "f.json", BEKLENEN[:-1], [["", "tests.test_c"]])
    assert jb.birlestir(p, 2, fazla, tmp_path / "o.xml") == 1
    assert "FAZLA 1 test" in capsys.readouterr().out
    # aynı düğüm iki parçada (çift koşu) = FAZLA
    cift = [_junit(tmp_path / "pytest-junit-parca1.xml", P1), _junit(tmp_path / "pytest-junit-parca2.xml", P2 + P1[:1])]
    assert (
        jb.birlestir(cift, 2, _toplama(tmp_path / "c.json", BEKLENEN, [["", "tests.test_c"]]), tmp_path / "o.xml") == 1
    )


def test_KRITIK_parca_SAYISI_ve_BEYAN_tutmazsa_KIRMIZI(tmp_path, capsys):
    p1 = _junit(tmp_path / "pytest-junit-parca1.xml", P1)
    assert jb.birlestir([p1], 2, None, tmp_path / "o.xml") == 2
    assert "2 parça junit'i bekleniyordu, 1 bulundu" in capsys.readouterr().out
    yalan = _junit(tmp_path / "pytest-junit-parca2.xml", P2, beyan=7)
    assert jb.birlestir([p1, yalan], 2, None, tmp_path / "o.xml") == 1
    assert "`tests` toplamı 10 ≠ birleşik testcase 5" in capsys.readouterr().out


def test_KRITIK_okunamayan_girdi_KOR_degil_2(tmp_path, capsys):
    bozuk = tmp_path / "pytest-junit-parca1.xml"
    bozuk.write_text("<testsuites><testsuite", encoding="utf-8")
    assert jb.birlestir([bozuk], 1, None, tmp_path / "o.xml") == 2
    iyi = _junit(tmp_path / "pytest-junit-parca2.xml", P2)
    assert jb.birlestir([iyi], 1, tmp_path / "yok.json", tmp_path / "o.xml") == 2
    (tmp_path / "b.json").write_text("{", encoding="utf-8")
    assert jb.birlestir([iyi], 1, tmp_path / "b.json", tmp_path / "o.xml") == 2
    assert capsys.readouterr().out.count("!!!") == 3


def test_KRITIK_bos_parca_JUNITI_ve_tek_testsuite_koku(tmp_path):
    bos = tmp_path / "pytest-junit-parca2.xml"
    bos.write_text('<testsuite name="pytest" tests="0"/>', encoding="utf-8")
    p1 = _junit(tmp_path / "pytest-junit-parca1.xml", P1)
    t = _toplama(tmp_path / "t.json", BEKLENEN[:2], [["", "tests.test_c"]])
    assert jb.birlestir([p1, bos], 2, t, tmp_path / "o.xml") == 0


def test_KRITIK_main_ARGUMANLAR(tmp_path, monkeypatch):
    p = _junit(tmp_path / "pytest-junit-parca1.xml", P1 + P2)
    t = _toplama(tmp_path / "t.json", BEKLENEN, [["", "tests.test_c"]])
    assert (
        jb.main(["birlestir", "--parca-sayisi", "1", "--toplama", str(t), "--cikti", str(tmp_path / "o.xml"), str(p)])
        == 0
    )
    for argv in (["birlestir", "--cikti", "x", str(p)], ["toplama", "--cikti", "x"], ["toplama", "--cikti", "x", "--"]):
        with pytest.raises(SystemExit) as e:
            jb.main(argv)
        assert e.value.code == 2
    cagri = []
    monkeypatch.setattr(jb, "toplama", lambda c, a: cagri.append((c, a)) or 0)
    assert jb.main(["toplama", "--cikti", "t.json", "--", "tests", "-p", "no:cacheprovider"]) == 0
    assert cagri == [(Path("t.json"), ["tests", "-p", "no:cacheprovider"])]


# ── uçtan uca: gerçek pytest + xdist loadgroup, iki parça ───────────────────────────────────────────────────────────────────────

_AGAC = {
    "pytest.ini": "[pytest]\n",
    "tests/test_a.py": (
        "import pytest\n\n\ndef test_bir():\n    pass\n\n\n@pytest.mark.parametrize('x', ['e@posta', 'ı', 'a b'])\n"
        "def test_param(x):\n    pass\n\n\nclass TestSinif:\n    def test_ic(self):\n        assert False\n"
    ),
    "tests/test_b.py": (
        "import pytest\n\npytestmark = pytest.mark.xdist_group('seri')\n\n\ndef test_grup():\n    pass\n\n\n"
        "def test_atla():\n    pytest.skip('neden')\n"
    ),
    "tests/test_c.py": "import pytest\n\npytest.skip('modul atlandi', allow_module_level=True)\n",
    "tests/alt/test_d.py": "def test_alt():\n    pass\n",
}


def _kos(kok: Path, *arg: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-X", "utf8", *arg], cwd=kok, capture_output=True, text=True, encoding="utf-8", errors="replace",
        timeout=300,
    )  # fmt: skip


def test_KRITIK_UCTAN_UCA_gercek_pytest_xdist_iki_parca_toplamayla_AYNI_eksik_parca_KIRMIZI(tmp_path):
    kok = tmp_path / "depo"
    for ad, govde in _AGAC.items():
        (kok / ad).parent.mkdir(parents=True, exist_ok=True)
        (kok / ad).write_text(govde, encoding="utf-8")
    ortak = ["-p", "no:cacheprovider", "-c", str(kok / "pytest.ini"), "--rootdir", str(kok)]
    r = _kos(kok, str(BETIK), "toplama", "--cikti", "toplama.json", "--", "tests", *ortak)
    assert r.returncode == 0, r.stdout + r.stderr
    t = json.loads((kok / "toplama.json").read_text(encoding="utf-8"))
    assert len(t["dugumler"]) == 8 and t["atlanan_moduller"] == [["", "tests.test_c"]] and t["toplama_hatalari"] == []
    for i, dosyalar in ((1, ["tests/test_a.py", "tests/test_c.py"]), (2, ["tests/test_b.py", "tests/alt/test_d.py"])):
        r = _kos(
            kok,
            "-m",
            "pytest",
            *dosyalar,
            "-n",
            "2",
            "--dist",
            "loadgroup",
            *ortak,
            f"--junitxml=pytest-junit-parca{i}.xml",
        )
        assert r.returncode in (0, 1), r.stdout + r.stderr
    parcalar = [kok / "pytest-junit-parca1.xml", kok / "pytest-junit-parca2.xml"]
    assert any("@seri" in (tc.get("name") or "") for tc in ET.parse(parcalar[1]).getroot().iter("testcase")), (
        "xdist loadgroup `@grup` sonekini eklemedi — soneki atma kolu sınanmıyor"
    )
    r = _kos(kok, str(BETIK), "birlestir", "--parca-sayisi", "2", "--toplama", "toplama.json", "--cikti", "pytest-junit.xml",
             *map(str, parcalar))  # fmt: skip
    assert r.returncode == 0, r.stdout + r.stderr
    assert "toplama 9 · parçalar 9" in r.stdout
    # bir dosya hiçbir parçada koşmadı → KAYBOLAN
    r = _kos(
        kok,
        "-m",
        "pytest",
        "tests/test_b.py",
        "-n",
        "2",
        "--dist",
        "loadgroup",
        *ortak,
        "--junitxml=pytest-junit-parca2.xml",
    )
    r = _kos(kok, str(BETIK), "birlestir", "--parca-sayisi", "2", "--toplama", "toplama.json", "--cikti", "pytest-junit.xml",
             *map(str, parcalar))  # fmt: skip
    assert r.returncode == 1 and "KAYBOLAN 1 test" in r.stdout and "tests.alt.test_d::test_alt" in r.stdout, r.stdout


def test_KRITIK_UCTAN_UCA_toplama_HATASI_kirmizi(tmp_path):
    kok = tmp_path / "depo"
    (kok / "tests").mkdir(parents=True)
    (kok / "pytest.ini").write_text("[pytest]\n", encoding="utf-8")
    (kok / "tests" / "test_bozuk.py").write_text("import olmayan_modul_ch2\n", encoding="utf-8")
    r = _kos(
        kok,
        str(BETIK),
        "toplama",
        "--cikti",
        "t.json",
        "--",
        "tests",
        "-p",
        "no:cacheprovider",
        "-c",
        str(kok / "pytest.ini"),
    )
    assert r.returncode != 0
    assert json.loads((kok / "t.json").read_text(encoding="utf-8"))["toplama_hatalari"] == ["tests/test_bozuk.py"]

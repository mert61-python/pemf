# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""CI JUNIT BİRLEŞTİRME + TEST SAYISI DENETİMİ (istem 99 CH2 · Y438) — parçalı backend süitinde KAYBOLAN test olmasın.

İki alt komut:
  toplama  — `backend toplama` parçasında koşar: pytest'i yalnız TOPLAMA kipinde çalıştırır (`--collect-only`; tam kipte hedefsiz = pyproject `testpaths`,
             hızlı / hedefli kipte küme dosyası) ve toplanan her düğümü junit'in yazacağı biçimde ((classname, name) — pytest
             `junitxml.mangle_test_address` + `bin_xml_escape`) JSON'a yazar. Toplama sırasında atlanan modül (modül düzeyi `skip`) junit'e
             classname'siz bir `skipped` kaydı olarak düşer → o da beklenen listeye girer. Toplama hatası → çıkış ≠ 0 (iş kırmızı).
  birlestir — birleştirme işinde (`backend (windows-latest)`) koşar: K parçanın junit'ini TEK `<testsuite>`ta birleştirir (mevcut kapılar
             — junit özeti, sqlcipher atlama kapısı, atlanan defteri — tek dosya okur) ve DENETLER:
               · her parçadan TAM BİR junit (boş parça 0 testli junit yazar — tools/ci/ci_parca.py --bos-junit),
               · parça `tests` öznitelikleri toplamı = birleşik testcase sayısı,
               · birleşik (classname, name) çoklu kümesi = toplama listesi (KAYBOLAN ya da FAZLA düğüm = KIRMIZI). xdist `loadgroup`un
                 `xdist_group` işaretli düğüme eklediği `@grup` soneki karşılaştırmada atılır (tools/testkit/src/pemf_testkit/xdist_grup.py ile aynı ölçüt).
Kullanım:
  python tools/ci/ci_junit_birlestir.py toplama --cikti toplama.json -- <pytest argümanları…>
  python tools/ci/ci_junit_birlestir.py birlestir --parca-sayisi K --toplama toplama.json --cikti pytest-junit.xml <parça junit…>
ÇIKIŞ: 0 tamam · 1 sayım / denetim kırmızı · 2 girdi yok / okunamadı (kör kapı). Kapı: tools/ci/tests/test_ci_junit_birlestir_SAYIM_CH2.py
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

_PY_SONU = re.compile(r"\.py$")


def adres(nodeid: str) -> tuple[str, str]:
    """pytest `junitxml.mangle_test_address` + classname / name ayrımı (pytest yoksa birebir eşi — kapı iki yolu karşılaştırır)."""
    try:
        from _pytest.junitxml import bin_xml_escape, mangle_test_address
    except (
        ImportError
    ):  # birleştirme işinde pytest kurulu değil (yalnız coverage) — toplama zaten pytest'le yazılmıştır
        yol, ac, param = nodeid.partition("[")
        adlar = yol.split("::")
        adlar[0] = _PY_SONU.sub("", adlar[0].replace("/", "."))
        adlar[-1] += ac + param
        return ".".join(adlar[:-1]), adlar[-1]
    adlar = mangle_test_address(nodeid)
    return ".".join(adlar[:-1]), str(bin_xml_escape(adlar[-1]))


def grupsuz(ad: str) -> str:
    """xdist loadgroup `@grup` soneki (parametre kimliğindeki '@' sayılmaz — tools/testkit/src/pemf_testkit/xdist_grup.py `kapsam` ile aynı ölçüt)."""
    i = ad.rfind("@")
    return ad[:i] if i > ad.rfind("]") else ad


class _Toplayici:
    def __init__(self) -> None:
        self.dugumler: list[tuple[str, str]] = []
        self.atlanan: list[tuple[str, str]] = []
        self.hatali: list[str] = []

    def pytest_collectreport(self, report) -> None:
        if report.skipped:
            self.atlanan.append(adres(report.nodeid))
        elif report.failed:
            self.hatali.append(report.nodeid)

    def pytest_collection_finish(self, session) -> None:
        self.dugumler = [adres(i.nodeid) for i in session.items]


def toplama(cikti: Path, pytest_arg: list[str]) -> int:
    import pytest

    t = _Toplayici()
    kod = int(pytest.main([*pytest_arg, "--collect-only", "-qq", "--disable-warnings"], plugins=[t]))
    cikti.write_text(
        json.dumps(
            {"dugumler": t.dugumler, "atlanan_moduller": t.atlanan, "toplama_hatalari": t.hatali, "pytest_cikis": kod},
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    print(
        f"toplama: {len(t.dugumler)} düğüm · {len(t.atlanan)} atlanan modül · {len(t.hatali)} toplama hatası · pytest çıkış {kod}"
    )
    return kod if kod or not t.hatali else 1


def _testcaseler(yol: Path) -> tuple[list[ET.Element], int]:
    kok = ET.parse(yol).getroot()
    suitler = [kok] if kok.tag == "testsuite" else list(kok.iter("testsuite"))
    beyan = sum(int(s.get("tests") or 0) for s in suitler)
    return list(kok.iter("testcase")), beyan


def birlestir(parcalar: list[Path], parca_sayisi: int, toplama_json: Path | None, cikti: Path) -> int:
    if len(parcalar) != parca_sayisi:
        print(f"!!! {parca_sayisi} parça junit'i bekleniyordu, {len(parcalar)} bulundu: {[p.name for p in parcalar]}")
        return 2
    tum: list[ET.Element] = []
    beyan_top = 0
    for p in sorted(parcalar):
        try:
            tc, beyan = _testcaseler(p)
        except (OSError, ET.ParseError) as e:
            print(f"!!! parça junit'i okunamadı: {p.name}: {e}")
            return 2
        print(f"  {p.name}: {len(tc)} test (beyan {beyan})")
        tum += tc
        beyan_top += beyan
    say = Counter(c.tag for tc in tum for c in tc if c.tag in ("failure", "error", "skipped"))
    suit = ET.Element(
        "testsuite",
        {
            "name": "pytest",
            "errors": str(say["error"]),
            "failures": str(say["failure"]),
            "skipped": str(say["skipped"]),
            "tests": str(len(tum)),
            "time": "%.3f" % sum(float(tc.get("time") or 0) for tc in tum),
        },
    )
    suit.extend(tum)
    kok = ET.Element("testsuites", {"name": "pytest tests"})
    kok.append(suit)
    ET.ElementTree(kok).write(cikti, encoding="utf-8", xml_declaration=True)
    print(
        f"birleşik junit: {len(tum)} test ({say['failure']} kırmızı · {say['error']} hata · {say['skipped']} atlandı) → {cikti.name}"
    )
    sorun = []
    if beyan_top != len(tum):
        sorun.append(f"parça junit `tests` toplamı {beyan_top} ≠ birleşik testcase {len(tum)}")
    if toplama_json is not None:
        try:
            t = json.loads(toplama_json.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            print(f"!!! toplama listesi okunamadı: {toplama_json}: {e}")
            return 2
        beklenen = Counter((c, grupsuz(n)) for c, n in [*t["dugumler"], *t["atlanan_moduller"]])
        gercek = Counter((tc.get("classname") or "", grupsuz(tc.get("name") or "")) for tc in tum)
        kayip = sorted((beklenen - gercek).elements())
        fazla = sorted((gercek - beklenen).elements())
        print(f"test sayısı denetimi: toplama {sum(beklenen.values())} · parçalar {sum(gercek.values())}")
        if kayip:
            sorun.append(
                f"KAYBOLAN {len(kayip)} test (toplandı ama hiçbir parçada koşmadı): "
                + ", ".join(f"{c}::{n}" for c, n in kayip[:20])
            )
        if fazla:
            sorun.append(
                f"FAZLA {len(fazla)} test (toplama listesinde yok): " + ", ".join(f"{c}::{n}" for c, n in fazla[:20])
            )
    if sorun:
        print("!!! JUNIT BİRLEŞTİRME / TEST SAYISI KIRMIZI:\n  " + "\n  ".join(sorun))
        return 1
    print("junit birleştirme + test sayısı: tamam")
    return 0


def _konsol_utf8() -> None:
    for akis in (sys.stdout, sys.stderr):
        if hasattr(akis, "reconfigure"):
            akis.reconfigure(encoding="utf-8", errors="replace")


def main(argv: list[str] | None = None) -> int:
    _konsol_utf8()
    argv = list(sys.argv[1:] if argv is None else argv)
    pytest_arg: list[str] = []
    if "--" in argv:
        i = argv.index("--")
        argv, pytest_arg = argv[:i], argv[i + 1 :]
    ap = argparse.ArgumentParser(description="CI junit birleştirme + test sayısı denetimi")
    ap.add_argument("komut", choices=["toplama", "birlestir"])
    ap.add_argument("parcalar", nargs="*", type=Path)
    ap.add_argument("--cikti", type=Path, required=True)
    ap.add_argument("--parca-sayisi", type=int)
    ap.add_argument("--toplama", type=Path)
    a = ap.parse_intermixed_args(argv)
    if a.komut == "toplama":
        if not pytest_arg:
            ap.error("toplama: `--` sonrası pytest argümanları gerekli (ör. -- -p no:cacheprovider)")
        return toplama(a.cikti, pytest_arg)
    if not a.parca_sayisi:
        ap.error("birlestir: --parca-sayisi gerekli")
    return birlestir(a.parcalar, a.parca_sayisi, a.toplama, a.cikti)


if __name__ == "__main__":
    sys.exit(main())

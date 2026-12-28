# -*- coding: utf-8 -*-
"""CH2 (istem 99 · Y438) — KIRMIZI SONRASI HIZLI DOĞRULAMA (`tools/ci/ci_kirmizi_tekrar.py`): kırmızı koşunun düşen testleri doğru düğüm
kimliğiyle çıkarılır ve CI'da HEDEFLİ kipte (düşenler + koşunun commit'inden bu yana değişenler) ya da yerelde yeniden koşar.

Ölçüm: ağ YOK — `gh` alt süreci sahte (çağrı biçimi kayıt edilir); yerel kip pytest yerine sahte `subprocess.call`.
"""

from __future__ import annotations

import importlib.util
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
_spec = importlib.util.spec_from_file_location("ci_kirmizi_tekrar_ch2", KOK / "tools" / "ci" / "ci_kirmizi_tekrar.py")
kt = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(kt)

BU = Path(__file__).relative_to(KOK).as_posix()
BU_SINIF = BU[:-3].replace("/", ".")


def _junit(yol: Path) -> Path:
    yol.write_text(
        '<?xml version="1.0" encoding="utf-8"?><testsuites><testsuite name="pytest" tests="7">'
        f'<testcase classname="{BU_SINIF}" name="test_gecti" time="1"/>'
        f'<testcase classname="{BU_SINIF}" name="test_kirmizi" time="1"><failure message="x">a</failure></testcase>'
        f'<testcase classname="{BU_SINIF}.Sinif" name="test_hata[e@posta]@seri" time="1"><error message="x">b</error></testcase>'
        f'<testcase classname="{BU_SINIF}" name="test_param[a b]" time="1"><failure message="x">c</failure></testcase>'
        f'<testcase classname="{BU_SINIF}" name="test_atla" time="0"><skipped message="s">d</skipped></testcase>'
        '<testcase classname="" name="tools.ci.tests.test_ci_parca_BELIRLENIMCI_CH2" time="0"><error message="toplama">e</error></testcase>'
        '<testcase classname="tests.test_olmayan_dosya" name="test_x" time="0"><failure message="x">f</failure></testcase>'
        f'<testcase classname="{BU_SINIF}" name="test_kirmizi" time="1"><failure message="x">tekrar</failure></testcase>'
        "</testsuite></testsuites>",
        encoding="utf-8",
    )
    return yol


BEKLENEN = [
    f"{BU}::test_kirmizi",
    f"{BU}::Sinif::test_hata[e@posta]",
    BU,
    "tools/ci/tests/test_ci_parca_BELIRLENIMCI_CH2.py",
]


def test_KRITIK_kirmizi_DUGUMLER_sinif_grup_soneki_bosluk_toplama_hatasi(tmp_path):
    assert kt.kirmizilar(_junit(tmp_path / "j.xml")) == BEKLENEN


def test_KRITIK_ci_girdisi_UZUNSA_dosyalara_iner():
    kisa = ["tests/a.py::t1", "tests/b.py::t2"]
    assert kt.ci_girdisi(kisa) == "tests/a.py::t1 tests/b.py::t2"
    uzun = [f"tests/a.py::test_{i:05d}" for i in range(1000)] + ["tests/b.py::t"]
    assert kt.ci_girdisi(uzun) == "tests/a.py tests/b.py"


def _tek_kirmizi(ad: str):
    def yaz(yol: Path) -> Path:
        yol.write_text(
            f'<?xml version="1.0" encoding="utf-8"?><testsuite><testcase classname="{BU_SINIF}" name="{ad}" time="1">'
            '<failure message="x">e</failure></testcase></testsuite>',
            encoding="utf-8",
        )
        return yol

    return yaz


def _zip(yol: Path, yazici=None) -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        if yazici:
            z.write(yazici(yol), "pytest-junit.xml")
    return b.getvalue()


# Ölçülen (koşu 47570052269, `gh run rerun --failed` sonrası): aynı adlı eser her denemede AYRI kalır ve kimlik zamanla ARTMAZ
# (2. denemenin kimliği 1.'ninkinden KÜÇÜK); `gh run download -n` 1. denemenin (eski kırmızı) eserini indirdi.
ILK_DENEME, SON_DENEME, SURESI_DOLMUS = 15955155095, 15955009402, 15960000000
ESERLER = {
    "artifacts": [
        {"id": ILK_DENEME, "created_at": "2026-12-05T21:39:14Z", "expired": False},
        {"id": SON_DENEME, "created_at": "2026-12-05T22:00:33Z", "expired": False},
        {"id": SURESI_DOLMUS, "created_at": "2026-12-06T09:00:00Z", "expired": True},
    ]
}
ZIP_ICI = {ILK_DENEME: _tek_kirmizi("test_ILK_deneme_kirmizisi"), SON_DENEME: _junit}
ZIP_ICI[SURESI_DOLMUS] = _tek_kirmizi("test_SURESI_DOLMUS_eser")


@pytest.fixture
def sahte_gh(monkeypatch, tmp_path):
    cagri: list[list[str]] = []

    def run(args, **k):
        cagri.append(args[1:])
        if args[1:3] == ["run", "view"]:
            return subprocess.CompletedProcess(
                args, 0, json.dumps({"headSha": "f" * 40, "headBranch": "duzeltme/x"}), ""
            )
        if args[1] == "api" and "/runs/" in args[2]:
            return subprocess.CompletedProcess(args, 0, json.dumps(ESERLER), "")
        if args[1] == "api" and args[2].endswith("/zip"):
            assert "text" not in k, "eser zip'i BAYT okunmalı"
            kimlik = int(args[2].split("/")[-2])
            return subprocess.CompletedProcess(args, 0, _zip(tmp_path / f"{kimlik}.xml", ZIP_ICI[kimlik]), b"")
        if args[1:3] == ["run", "download"]:  # gh'nin ölçülen davranışı: aynı adda ESKİ denemeyi indirir
            _tek_kirmizi("test_ILK_deneme_kirmizisi")(Path(args[args.index("-D") + 1]) / "pytest-junit.xml")
            return subprocess.CompletedProcess(args, 0, "", "")
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(kt.shutil, "which", lambda ad: "gh")
    monkeypatch.setattr(kt.subprocess, "run", run)
    return cagri


def test_KRITIK_ci_kipi_HEDEFLI_kosu_ister_TABAN_kosunun_commiti(sahte_gh, capsys):
    # R4-E.1: fikstürdeki `tests.test_olmayan_dosya` kırmızısı dosyaya eşlenemez → adıyla listelenir, çıkış 3 (yeşil SAYILMAZ)
    assert kt.main(["--kosu", "123", "--ci", "--depo", "o/r"]) == 3
    assert sahte_gh[0] == ["run", "view", "123", "--repo", "o/r", "--json", "headSha,headBranch,conclusion"]
    assert sahte_gh[1] == ["api", "repos/o/r/actions/runs/123/artifacts?name=pytest-junit-windows-latest&per_page=100"]
    assert sahte_gh[2] == ["api", f"repos/o/r/actions/artifacts/{SON_DENEME}/zip"]
    assert sahte_gh[3] == [
        "workflow", "run", "tests.yml", "--repo", "o/r", "--ref", "duzeltme/x", "-f", "kip=hedefli",
        "-f", "testler=" + " ".join(BEKLENEN), "-f", "taban=" + "f" * 40,
    ]  # fmt: skip
    out = capsys.readouterr().out
    assert "4 kırmızı hedef" in out and "yayın kapısını GEÇMEZ" in out
    assert "EŞLENEMEDİ" in out and "tests.test_olmayan_dosya::test_x" in out


def test_KRITIK_yeniden_kosturulan_kosuda_EN_YENI_deneme_okunur_eski_kirmizi_DEGIL(sahte_gh, capsys):
    """`gh run rerun --failed` sonrası 1. denemenin kırmızısı (yeşile dönmüş test) yeniden listelenmez; süresi dolmuş eser atlanır."""
    assert kt.main(["--kosu", "47570052269"]) == 3  # R4-E.1: eşlenemeyen kırmızı (fikstür) → 3
    out = capsys.readouterr().out
    assert "4 kırmızı hedef" in out and all(f"  {h}\n" in out for h in BEKLENEN), out
    assert "ILK_deneme" not in out and "SURESI_DOLMUS" not in out, out
    assert sahte_gh[1][1].startswith(
        "repos/{owner}/{repo}/actions/runs/47570052269/artifacts?"
    )  # --depo yok → gh yer tutucusu


def test_KRITIK_ci_kipi_ref_ve_taban_ELLE(sahte_gh):
    assert (
        kt.main(["--kosu", "9", "--ci", "--ref", "duzeltme/y", "--taban", ""]) == 3
    )  # R4-E.1: eşlenemeyen kırmızı (fikstür)
    assert sahte_gh[-1][-6:-2] == ["--ref", "duzeltme/y", "-f", "kip=hedefli"] and not any(
        "taban=" in a for a in sahte_gh[-1]
    )


def test_KRITIK_yerel_kip_LISTE_yazar_pytest_kosar_cikisini_dondurur(tmp_path, monkeypatch):
    cagri = []
    monkeypatch.setattr(kt, "KOK", tmp_path)
    monkeypatch.setattr(kt.subprocess, "call", lambda komut, cwd: cagri.append((komut, cwd)) or 3)
    j = _junit(tmp_path / "j.xml")
    assert kt.main(["--junit", str(j), "--yerel"]) == 3
    assert (tmp_path / "ci_kirmizi.txt").read_text(encoding="utf-8").splitlines() == BEKLENEN
    komut, cwd = cagri[0]
    assert cwd == tmp_path and komut[:4] == [sys.executable, "-m", "pytest", "@ci_kirmizi.txt"]
    assert ["-n", "auto", "--dist", "loadgroup", "-rfEs"] == komut[4:9]


def test_KRITIK_kirmizi_YOKSA_0_ve_girdi_bozuksa_2(tmp_path, capsys, monkeypatch):
    temiz = tmp_path / "t.xml"
    temiz.write_text('<testsuite><testcase classname="a" name="b"/></testsuite>', encoding="utf-8")
    assert kt.main(["--junit", str(temiz), "--ci"]) == 0 and "kırmızı yok" in capsys.readouterr().out
    bozuk = tmp_path / "b.xml"
    bozuk.write_text("<testsuite", encoding="utf-8")
    assert kt.main(["--junit", str(bozuk)]) == 2
    monkeypatch.setattr(kt.shutil, "which", lambda ad: None)
    assert kt.main(["--kosu", "1"]) == 2 and "gh (GitHub CLI) bulunamadı" in capsys.readouterr().out


def test_KRITIK_gh_hatasi_ve_eser_eksikligi_2(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(kt.shutil, "which", lambda ad: "gh")
    durum = {"liste": {"artifacts": []}, "zip": b""}

    def run(args, **k):
        if args[1:3] == ["run", "view"]:
            return subprocess.CompletedProcess(args, 0, json.dumps({"headSha": "a", "headBranch": ""}), "")
        if args[1] == "api" and "/runs/" in args[2]:
            return subprocess.CompletedProcess(args, 0, json.dumps(durum["liste"]), "")
        if args[1] == "api" and args[2].endswith("/zip"):
            if durum["zip"] is None:
                return subprocess.CompletedProcess(args, 1, b"", "HTTP 410: eser silinmiş".encode("utf-8"))
            return subprocess.CompletedProcess(args, 0, durum["zip"], b"")
        return subprocess.CompletedProcess(args, 1, "", "HTTP 422")

    monkeypatch.setattr(kt.subprocess, "run", run)
    assert kt.main(["--kosu", "5"]) == 2 and "eseri yok" in capsys.readouterr().out
    durum["liste"] = {"artifacts": [{"id": 1, "created_at": "2026-12-06T00:00:00Z", "expired": True}]}
    assert kt.main(["--kosu", "5"]) == 2 and "eseri yok" in capsys.readouterr().out  # yalnız süresi dolmuş
    durum["liste"] = {"artifacts": [{"id": 2, "created_at": "2026-12-06T00:00:00Z", "expired": False}]}
    durum["zip"] = _zip(tmp_path / "bos.xml")  # junit'siz eser
    assert kt.main(["--kosu", "5"]) == 2 and "pytest-junit.xml yok" in capsys.readouterr().out
    durum["zip"] = b"zip degil"
    assert kt.main(["--kosu", "5"]) == 2 and "okunamadı" in capsys.readouterr().out
    durum["zip"] = None  # bayt kipinde gh hatası → ileti çözülür
    assert kt.main(["--kosu", "5"]) == 2 and "HTTP 410: eser silinmiş" in capsys.readouterr().out
    j = _junit(tmp_path / "j.xml")
    assert kt.main(["--junit", str(j), "--ci"]) == 2 and "dal bilinmiyor" in capsys.readouterr().out
    assert kt.main(["--junit", str(j), "--ci", "--ref", "d"]) == 2 and "HTTP 422" in capsys.readouterr().out


def test_KRITIK_liste_kipi_varsayilan_ve_kaynak_ZORUNLU(tmp_path, capsys):
    assert kt.main(["--junit", str(_junit(tmp_path / "j.xml"))]) == 3  # R4-E.1: eşlenemeyen kırmızı (fikstür) → 3
    out = capsys.readouterr().out
    assert all(f"  {h}\n" in out for h in BEKLENEN), out
    assert "  tests.test_olmayan_dosya::test_x\n" in out, out
    with pytest.raises(SystemExit):
        kt.main(["--liste"])

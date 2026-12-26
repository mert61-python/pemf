# -*- coding: utf-8 -*-
"""R4-E.1 (istem 120 R2 · 2.4.1 R4 mercek E) — `tools/ci/ci_kirmizi_tekrar.py` DOSYAYA EŞLENEMEYEN KIRMIZIYI SESSİZ DÜŞÜRMEZ.

KUSUR: kırmızı testcase'in `classname`i çalışma kopyasındaki bir dosyaya eşlenemezse (koşudan sonra yeniden adlandırılmış / silinmiş test
dosyası) `kirmizilar` onu atlıyordu → yalnız onlar kırmızıysa araç "kırmızı yok — yeniden koşturulacak test yok", ÇIKIŞ 0 (yanlış yeşil;
`--yerel` / `--ci` hiç koşmaz).
SÖZLEŞME: eşlenemeyen her kırmızı adıyla listelenir ve çıkış 3 olur (eşlenenler yine koşar / istenir; `--yerel`de pytest kırmızısı
önceliklidir). Ağ yok — `gh` / pytest çağrısı sahte.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("ci_kirmizi_tekrar_r4e1", KOK / "tools" / "ci" / "ci_kirmizi_tekrar.py")
kt = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(kt)

BU = Path(__file__).relative_to(KOK).as_posix()
BU_SINIF = BU[:-3].replace("/", ".")
YOK = '<testcase classname="tests.test_yeniden_adlandirildi" name="test_kaybolan" time="1"><failure message="x">a</failure></testcase>'
VAR = f'<testcase classname="{BU_SINIF}" name="test_gercek" time="1"><failure message="x">b</failure></testcase>'


def _junit(yol: Path, *testler: str) -> Path:
    yol.write_text(f"<testsuites><testsuite>{''.join(testler)}</testsuite></testsuites>", encoding="utf-8")
    return yol


def test_KRITIK_yalniz_eslenemeyen_kirmizi_varsa_KIRMIZI_YOK_demez_cikis_3(tmp_path, capsys):
    assert kt.main(["--junit", str(_junit(tmp_path / "j.xml", YOK))]) == 3
    out = capsys.readouterr().out
    assert "kırmızı yok" not in out, out
    assert "EŞLENEMEDİ" in out and "tests.test_yeniden_adlandirildi::test_kaybolan" in out, out


@pytest.mark.parametrize(("yerel_cikis", "beklenen"), [(0, 3), (1, 1)])
def test_KRITIK_yerel_kipte_eslenenler_KOSAR_eslenemeyen_cikisi_YESIL_birakmaz(
    tmp_path, monkeypatch, capsys, yerel_cikis, beklenen
):
    cagri = []
    monkeypatch.setattr(kt, "KOK", tmp_path)
    monkeypatch.setattr(kt.subprocess, "call", lambda komut, cwd: cagri.append(komut) or yerel_cikis)
    assert kt.main(["--junit", str(_junit(tmp_path / "j.xml", VAR, YOK)), "--yerel"]) == beklenen
    assert (tmp_path / "ci_kirmizi.txt").read_text(encoding="utf-8").splitlines() == [f"{BU}::test_gercek"]
    assert len(cagri) == 1 and "EŞLENEMEDİ" in capsys.readouterr().out


def test_KRITIK_liste_ve_ci_kipinde_de_cikis_3(tmp_path, monkeypatch, capsys):
    j = _junit(tmp_path / "j.xml", VAR, YOK)
    assert kt.main(["--junit", str(j)]) == 3
    istek = []
    monkeypatch.setattr(kt, "_gh", lambda args, ikili=False: istek.append(args) or "")
    assert kt.main(["--junit", str(j), "--ci", "--ref", "duzeltme/x", "--taban", "abc"]) == 3
    assert istek and f"testler={BU}::test_gercek" in istek[0], istek
    out = capsys.readouterr().out
    assert out.count("EŞLENEMEDİ") == 2 and "1 kırmızı hedef" in out


def test_KARSIT_hepsi_eslenirse_cikis_0_ve_uyari_YOK(tmp_path, capsys):
    assert kt.main(["--junit", str(_junit(tmp_path / "j.xml", VAR))]) == 0
    assert "EŞLENEMEDİ" not in capsys.readouterr().out


def test_KARSIT_kirmizilar_imzasi_geriye_uyumlu_eslenemeyen_ayri_listede(tmp_path):
    j = _junit(tmp_path / "j.xml", VAR, YOK)
    assert kt.kirmizilar(j) == [f"{BU}::test_gercek"]
    eslenemeyen: list[str] = []
    assert kt.kirmizilar(j, eslenemeyen=eslenemeyen) == [f"{BU}::test_gercek"]
    assert eslenemeyen == ["tests.test_yeniden_adlandirildi::test_kaybolan"]

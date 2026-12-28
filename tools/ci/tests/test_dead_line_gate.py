# Author: mertaygn, cglrgrkn
"""Hiç çalışmayan satır depoya girince `tools/ci/dead_line_gate.py` KIRMIZI (H4-1.1: kapsam aracı bu satırları görmüyor)."""

import subprocess
import sys

import pytest

from pemf_testkit import kok
from tools.ci import ci_quick_set
from tools.ci import dead_line_gate as kapi

KOK = kok()
OLU = "def f():\n    raise ValueError\n    say()\n"


def test_KRITIK_depoda_olu_satir_YOK(capsys):
    assert kapi.main() == 0, capsys.readouterr().out
    assert "hiç çalışmayan satır yok" in capsys.readouterr().out


@pytest.mark.parametrize(
    "kaynak,satir",
    [
        (OLU, 3),
        ("def f():\n    return 1\n    say()\n", 3),
        ("for x in y:\n    continue\n    say()\n", 3),
        ("while x:\n    break\n    say()\n", 3),
        ("try:\n    a()\nexcept KeyError:\n    raise\n    say()\n", 5),  # H4-1.1'in biçimi
        ("if x:\n    a()\nelse:\n    raise ValueError\n    say()\n", 5),
        ("def f():\n    try:\n        a()\n    finally:\n        return\n        say()\n", 6),
    ],
)
def test_KRITIK_cikis_deyiminin_altindaki_satir_BULUNUR(kaynak, satir):
    assert kapi.olu_satirlar(kaynak) == [(satir, "say()")]


@pytest.mark.parametrize(
    "kaynak",
    [
        "def f():\n    if x:\n        return 1\n    say()\n",
        "def bos():\n    return\n    yield\n",  # bilinçli boş üreteç
        "def bos():\n    return\n    yield from ()\n",
        "f = lambda: 1\ny = 1 if f else 2\n",
    ],
)
def test_calisan_satir_ve_bos_uretec_YESIL(kaynak):
    assert kapi.olu_satirlar(kaynak) == []


def _depo(tmp_path, kaynak):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / "a.py").write_text(kaynak, encoding="utf-8")
    return tmp_path


def test_KRITIK_yeni_olu_satir_cikis_1_istisnali_satir_0(tmp_path, capsys):
    d = _depo(tmp_path, OLU)
    assert kapi.main(d, {}, 1) == 1
    assert "a.py:3  hiç çalışmaz: say()" in capsys.readouterr().out
    assert kapi.main(d, {"a.py: say()": "gerekçe"}, 1) == 0


def test_KRITIK_satir_duzelince_istisna_KIRMIZI(tmp_path, capsys):
    """Düzeltme gelince istisna kalırsa aynı satır yeniden bozulduğunda kapı susardı."""
    assert kapi.main(_depo(tmp_path, "say()\n"), {"a.py: say()": "gerekçe"}, 1) == 1
    assert "istisnayı silin): a.py: say()" in capsys.readouterr().out


@pytest.mark.parametrize("durum", ["git deposu değil", "eksik liste", "sözdizimi bozuk"])
def test_KRITIK_olculemeyen_agac_TEMIZ_sayilmaz(tmp_path, capsys, monkeypatch, durum):
    monkeypatch.setenv("GIT_CEILING_DIRECTORIES", str(tmp_path.parent))
    en_az = 1
    if durum == "eksik liste":
        _depo(tmp_path, "a()\n")
        en_az = 2
    elif durum == "sözdizimi bozuk":
        _depo(tmp_path, "def (:\n")
    assert kapi.main(tmp_path, {}, en_az) == 2
    cikti = capsys.readouterr().out
    assert "[HATA] ölçülemedi" in cikti
    if durum == "git deposu değil":
        assert "not a git repository" in cikti, "nedeni git söyler; 'yalnız 0 dosya görüldü' yanıltır"


def test_betik_olarak_kosar():
    r = subprocess.run([sys.executable, str(KOK / "tools/ci/dead_line_gate.py")], capture_output=True, timeout=180)
    assert r.returncode == 0 and "[OK]" in r.stdout.decode("utf-8")


def test_KRITIK_CI_HIZLI_kumesi_kapiyi_HER_ZAMAN_kosar():
    ad = "kume" + "disi"  # bitişik yazılırsa seçim bu dosyanın kendi metniyle eşleşir, sabit listeyi sınamaz
    assert "tools/ci/tests/test_dead_line_gate.py" in ci_quick_set.kume([f"docs/{ad}.png"], KOK)

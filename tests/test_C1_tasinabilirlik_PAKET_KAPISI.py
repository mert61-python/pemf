"""C1 (istem 91 · Y365 · PLAN-C §e) — ÇEVRİMDIŞI PAKET BAYAT KAPISI `tools/ci/cevrimdisi_paket_kapisi.py` (yayın betiği adım 0e).

NEDEN: kilit değişip çevrimdışı paket yeniden üretilmezse internetsiz kurulum eski paketle kur.ps1'de "BAYAT" der. Kapı güncel
kilitsha8'in paketini yerelde (SSD / PEMF_CEVRIMDISI_KAYNAK) ya da özel depo sürüm ekinde arar; yayında YOKSA KIRMIZI, geliştirmede UYARI.
Sürüm sorgusu sahte `gh` ile (ağsız); "bilinmiyor" (gh yok / erişim yok) yayında VAR sayılmaz.
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest

KOK = Path(__file__).resolve().parents[1]
ARAC = KOK / "tools" / "ci" / "cevrimdisi_paket_kapisi.py"


@pytest.fixture(scope="module")
def kp():
    tanim = importlib.util.spec_from_file_location("_c1_cevrimdisi_kapisi", ARAC)
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


@pytest.fixture(scope="module")
def sha8(kp):
    return kp.kilit_hashle.kilitsha8(KOK)


def _gh(rc=0, cikti="", hata=""):
    cagri = []

    def kos(komut, **_):
        cagri.append(komut)
        return SimpleNamespace(returncode=rc, stdout=cikti, stderr=hata)

    kos.cagri = cagri
    return kos


def test_yerel_paket_dizini_ya_da_parcalar(kp, sha8, tmp_path):
    assert kp.yerel_bul([tmp_path / "yok"], sha8) is None
    (tmp_path / "a" / sha8).mkdir(parents=True)
    (tmp_path / "a" / sha8 / "paket.json").write_text("{}", encoding="utf-8")
    assert kp.yerel_bul([tmp_path / "yok", tmp_path / "a"], sha8) == tmp_path / "a" / sha8
    (tmp_path / "b").mkdir()
    (tmp_path / "b" / "pemf-cevrimdisi-00000000-p1.zip").write_bytes(b"")
    assert kp.yerel_bul([tmp_path / "b"], sha8) is None, "başka kilidin parçası sayılmamalı"
    (tmp_path / "b" / f"pemf-cevrimdisi-{sha8}-p1.zip").write_bytes(b"")
    assert kp.yerel_bul([tmp_path / "b"], sha8) == tmp_path / "b"


def test_surum_eki_var_yok_bilinmiyor(kp, sha8):
    var = _gh(cikti=json.dumps({"assets": [{"name": "README.txt"}, {"name": f"pemf-cevrimdisi-{sha8}-p1.zip"}]}))
    assert kp.surum_eki(sha8, var) is True
    assert var.cagri[0][:3] == ["gh", "release", "view"] and kp.etiket(sha8) in var.cagri[0] and kp.DEPO in var.cagri[0]
    assert kp.surum_eki(sha8, _gh(cikti=json.dumps({"assets": [{"name": "pemf-cevrimdisi-00000000-p1.zip"}]}))) is False
    assert kp.surum_eki(sha8, _gh(rc=1, hata="release not found")) is False
    assert kp.surum_eki(sha8, _gh(rc=4, hata="HTTP 401: Bad credentials")) is None

    def gh_yok(*a, **k):
        raise FileNotFoundError("gh")

    assert kp.surum_eki(sha8, gh_yok) is None

    def zaman_asimi(*a, **k):
        raise subprocess.TimeoutExpired("gh", 60)

    assert kp.surum_eki(sha8, zaman_asimi) is None


def test_main_yayin_KIRMIZI_gelistirme_UYARI(kp, sha8, tmp_path, capsys, monkeypatch):
    monkeypatch.delenv("PEMF_CEVRIMDISI_KAYNAK", raising=False)
    bos = ["--yerel", str(tmp_path / "bos")]
    assert kp.main(["--kip", "yayin", *bos], kosucu=_gh(rc=4, hata="erişim yok")) == 1, (
        "bilinmiyor yayında VAR sayılmamalı"
    )
    assert "[KIRMIZI] çevrimdışı paket BAYAT" in capsys.readouterr().out
    assert kp.main(["--kip", "uyari", *bos, "--surum-bakma"]) == 0
    assert "[UYARI]" in capsys.readouterr().out
    var = _gh(cikti=json.dumps({"assets": [{"name": f"pemf-cevrimdisi-{sha8}-p1.zip"}]}))
    assert kp.main(["--kip", "yayin", *bos], kosucu=var) == 0
    (tmp_path / "ssd" / sha8).mkdir(parents=True)
    (tmp_path / "ssd" / sha8 / "paket.json").write_text("{}", encoding="utf-8")
    monkeypatch.setenv("PEMF_CEVRIMDISI_KAYNAK", str(tmp_path / "ssd"))
    assert kp.main(["--kip", "yayin", *bos, "--surum-bakma"]) == 0
    assert "[OK]" in capsys.readouterr().out


def test_yayin_betigi_0e_manifestten_ONCE_ve_sozlesmede(kp):
    s = (KOK / "tools" / "release" / "katmanli_yayin_hazirla.ps1").read_text(encoding="utf-8-sig")
    kapi = s.index("tools\\ci\\cevrimdisi_paket_kapisi.py') --kip yayin")
    assert s.index("tools\\ci\\paket_yol_tabani.py') denetle") < kapi < s.index("# --- 1) MANIFEST ---")
    assert "throw \"Cevrimdisi kurulum paketi BAYAT" in s[kapi : kapi + 400]
    soz = json.loads((KOK / "tools" / "ci" / "ci_sozlesmesi.json").read_text(encoding="utf-8"))
    assert any("cevrimdisi_paket_kapisi.py --kip yayin" in x for x in soz["on_denetim"])


def test_dogrudan_calistirma_main_bloku(tmp_path, monkeypatch):
    import runpy
    import sys

    monkeypatch.delenv("PEMF_CEVRIMDISI_KAYNAK", raising=False)
    monkeypatch.setattr(sys, "argv", [str(ARAC), "--kip", "uyari", "--surum-bakma", "--yerel", str(tmp_path)])
    with pytest.raises(SystemExit) as e:
        runpy.run_path(str(ARAC), run_name="__main__")
    assert e.value.code == 0

# -*- coding: utf-8 -*-
"""CH2 (istem 99 · Y438) — CI PARÇALAYICI (`tools/ci/ci_parca.py`): backend süiti K parçaya dosya düzeyinde, belirlenimci ve dengeli
bölünür; KAYBOLAN / çift hedef yok; GERÇEK-MODEL dosyaları (CY2) ve aynı `xdist_group` dosyaları TEK parçada (parça içinde Y312
zamanlayıcısı birimi aynen uygular).

Ölçüm (ağ YOK; modül içe aktarılır, bir test CI'daki gibi yalın süreçte koşturur): gerçek süit listesi + gerçek süre tablosu üzerinde K = 1…8 denetimi, girdi sırasından
bağımsızlık, LPT denge sınırı; sahte ağaçta (tmp_path) grup / keşif / boş parça / süre tablosu üretimi.
"""

from __future__ import annotations

import importlib.util
import json
import random
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import gecici_depo, kok, suit_yollari

KOK = kok()
_spec = importlib.util.spec_from_file_location("ci_parca_ch2", KOK / "tools" / "ci" / "ci_parca.py")
cp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cp)
from pemf_testkit import xdist_grup  # noqa: E402

SURELER = cp.sureler_oku()
TUM = cp.tum_testler()


@pytest.mark.parametrize("k", [1, 2, 4, 6, 8])
def test_KRITIK_her_test_dosyasi_TAM_BIR_parcada(k):
    parcalar = cp.bol(TUM, k, SURELER)
    assert len(parcalar) == k
    assert cp.denetle(TUM, parcalar) == []
    assert sorted(h for p in parcalar for h in p) == TUM


def test_KRITIK_tum_testler_pytest_KESFIYLE_ayni_ve_bos_degil():
    """`pytest` = test köklerinde (pyproject `testpaths`) `test_*.py` / `*_test.py` (gizli / araç dizinleri hariç). Kökün kendi yolundaki
    `build` araç dizini sayılmaz (`tools/build/tests` sessizce düşerdi). Boş liste = kör parçalama."""
    assert len(TUM) >= 1000, len(TUM)
    r = subprocess.run(["git", "ls-files", "-z", "--", "*/tests/test_*.py"], cwd=KOK, capture_output=True, timeout=120)
    izlenen = {y for y in r.stdout.decode("utf-8").split("\0") if y and (KOK / y).is_file()}
    assert len(izlenen) >= 1000 and izlenen <= set(TUM), sorted(izlenen - set(TUM))[:10]
    assert {y for y in suit_yollari() if not any(h.startswith(f"{y}/") for h in TUM)} == set(), (
        "parçalamaya girmeyen test kökü"
    )
    assert all(h.startswith(tuple(f"{y}/" for y in suit_yollari())) and h.endswith(".py") for h in TUM)


def test_KRITIK_BELIRLENIMCI_girdi_sirasindan_ve_tekrardan_BAGIMSIZ():
    ilk = cp.bol(TUM, 6, SURELER)
    karisik = list(TUM)
    random.Random(20261205).shuffle(karisik)
    assert cp.bol(karisik, 6, SURELER) == ilk
    assert cp.bol(list(reversed(TUM)), 6, dict(reversed(list(SURELER.items())))) == ilk


def test_KRITIK_GERCEK_MODEL_dosyalari_TEK_parcada():
    """CY2: gerçek ağırlıklar 16 GB koşucuda yalnız BİR işçide — parçalara bölünürse iki makinede ikişer işçi değil ama her parça
    kendi içinde loadgroup birimini korur; tek parça şartı birimin bölünmemesini kilitler."""
    for k in (2, 6, 8):
        parcalar = cp.bol(TUM, k, SURELER)
        iceren = [i for i, p in enumerate(parcalar) if set(p) & xdist_grup.GERCEK_MODEL_DOSYALARI]
        assert len(iceren) == 1, (k, iceren)
        assert {h for h in TUM if h in xdist_grup.GERCEK_MODEL_DOSYALARI} <= set(parcalar[iceren[0]])


def test_KRITIK_LPT_DENGESI_6_parcada_en_buyuk_birim_payi_icinde():
    """LPT: en dolu ile en boş parça farkı ≤ en büyük birim süresi; 6 parçada en dolu parça toplam/6 + en büyük birimden az."""
    parcalar = cp.bol(TUM, 6, SURELER)
    yuk = [sum(SURELER.get(h, cp.VARSAYILAN_SN) for h in p) for p in parcalar]
    birimler = cp.birimler(TUM)
    en_buyuk = max(sum(SURELER.get(h, cp.VARSAYILAN_SN) for h in hs) for hs in birimler.values())
    assert max(yuk) - min(yuk) <= en_buyuk + 1e-6, (yuk, en_buyuk)
    assert max(yuk) <= sum(yuk) / 6 + en_buyuk, yuk
    assert len(birimler) < len(TUM), "GERÇEK-MODEL birimi oluşmadı"


def _agac(tmp_path: Path, dosyalar: dict[str, str]) -> Path:
    gecici_depo.suit_kur(tmp_path, "tests", "tools/build/tests")
    for ad, govde in dosyalar.items():
        yol = tmp_path / ad
        yol.parent.mkdir(parents=True, exist_ok=True)
        yol.write_text(govde, encoding="utf-8")
    return tmp_path


def test_KRITIK_xdist_group_AST_ile_dizgedeki_ornek_SAYILMAZ(tmp_path):
    kok = _agac(
        tmp_path,
        {
            "tests/test_g1.py": 'import pytest\npytestmark = pytest.mark.xdist_group("ortak")\n',
            "tests/test_g2.py": 'import pytest\n\n@pytest.mark.xdist_group(name="ortak")\ndef test_x():\n    pass\n',
            "tests/test_ornek.py": 'KOD = """@pytest.mark.xdist_group("ortak")"""\n',
            "tests/test_iki.py": 'import pytest\npytestmark = [pytest.mark.xdist_group("a"), pytest.mark.xdist_group("ortak")]\n',
            "tests/test_bozuk.py": "def (\n",
        },
    )
    hedef = cp.tum_testler(kok)
    birim = cp.birimler(hedef, kok)
    ortak = [hs for hs in birim.values() if "tests/test_g1.py" in hs][0]
    assert sorted(ortak) == ["tests/test_g1.py", "tests/test_g2.py", "tests/test_iki.py"], birim
    assert ["tests/test_ornek.py"] in birim.values() and ["tests/test_bozuk.py"] in birim.values()
    # süre ne olursa olsun birim bölünmez
    sureler = {h: 100.0 for h in hedef}
    for k in (2, 3, 5):
        parcalar = cp.bol(hedef, k, sureler, kok)
        assert sum(1 for p in parcalar if set(p) & set(ortak)) == 1, parcalar


def test_KRITIK_kesif_gizli_ve_arac_dizinlerini_ATLAR_alt_dizini_ve_sonek_testi_ALIR(tmp_path):
    kok = _agac(
        tmp_path,
        {
            "tests/test_a.py": "",
            "tests/alt/test_b.py": "",
            "tests/alt/c_test.py": "",
            "tests/.gizli/test_d.py": "",
            "tests/node_modules/test_e.py": "",
            "tests/__pycache__/test_f.py": "",
            "tests/yardimci.py": "",
            "tools/build/tests/test_g.py": "",
            "tools/build/tests/build/test_h.py": "",
            "kok_disi/test_i.py": "",
        },
    )
    assert cp.tum_testler(kok) == [
        "tests/alt/c_test.py",
        "tests/alt/test_b.py",
        "tests/test_a.py",
        "tools/build/tests/test_g.py",
    ]


def test_KRITIK_kume_DUGUM_kimlikleri_dosyasiyla_AYNI_parcada(tmp_path):
    kume = tmp_path / "k.txt"
    kume.write_text(
        "# yorum\ntests/test_a.py::test_1\n\ntests\\test_b.py\ntests/test_a.py::Sinif::test_2[x]\ntests/test_a.py::test_1\n",
        encoding="utf-8",
    )
    hedef = cp.kume_oku(kume)
    assert hedef == ["tests/test_a.py::test_1", "tests/test_b.py", "tests/test_a.py::Sinif::test_2[x]"]
    for k in (1, 2, 3):
        parcalar = cp.bol(hedef, k, {"tests/test_a.py": 5.0, "tests/test_b.py": 5.0})
        a = [i for i, p in enumerate(parcalar) if any(h.startswith("tests/test_a.py") for h in p)]
        assert len(a) == 1 and cp.denetle(hedef, parcalar) == []


def test_KRITIK_denetle_KAYIP_CIFT_FAZLA_yakalar():
    hedef = ["tests/a.py", "tests/b.py", "tests/c.py"]
    assert cp.denetle(hedef, [["tests/a.py"], ["tests/b.py", "tests/c.py"]]) == []
    assert any("0 parçada" in s for s in cp.denetle(hedef, [["tests/a.py"], ["tests/b.py"]]))
    assert any(
        "2 parçada" in s for s in cp.denetle(hedef, [["tests/a.py", "tests/b.py"], ["tests/b.py", "tests/c.py"]])
    )
    assert any(
        "listede yok" in s for s in cp.denetle(hedef, [["tests/a.py", "tests/x.py"], ["tests/b.py", "tests/c.py"]])
    )


def test_KRITIK_parca_sayisi_GECERSIZ_reddedilir():
    with pytest.raises(ValueError):
        cp.bol(["tests/a.py"], 0, {})


def test_KRITIK_bol_YALIN_SURECTE_kosar_testkit_yolunu_KENDISI_bulur(tmp_path):
    """CI adımı betiği pytest DIŞINDA koşturur: pyproject `pythonpath` uygulanmaz, `pemf_testkit`i betik kendisi bulmalı."""
    cikti = tmp_path / "parca.txt"
    komut = [KOK / "tools" / "ci" / "ci_parca.py", "bol", "--parca", "1", "--toplam", "6", "--cikti", cikti]
    r = subprocess.run(
        [sys.executable, *map(str, komut)], cwd=tmp_path, capture_output=True, text=True, encoding="utf-8", timeout=120
    )
    assert r.returncode == 0, r.stdout + r.stderr
    hedefler = (tmp_path / "parca_dosyalar.txt").read_text(encoding="utf-8").splitlines()
    assert hedefler == cp.bol(TUM, 6, SURELER)[0]


def test_KRITIK_bol_CLI_bos_parca_0_testli_junit_ve_BOS_bayragi(tmp_path, capsys):
    kume = tmp_path / "k.txt"
    hedef = sorted(xdist_grup.GERCEK_MODEL_DOSYALARI)[:2]
    kume.write_text("\n".join(hedef) + "\n", encoding="utf-8")
    env, cikti, junit = tmp_path / "env", tmp_path / "p.txt", tmp_path / "j.xml"
    # iki gerçek-model dosyası TEK birim → 3 parçadan 1'i dolu, 2'si boş
    sonuc = {}
    for n in (1, 2, 3):
        env.write_text("", encoding="utf-8")
        argv = ["bol", "--parca", str(n), "--toplam", "3", "--kume", str(kume), "--cikti", str(cikti)]
        assert cp.main([*argv, "--bos-junit", str(junit), "--github-env", str(env)]) == 0
        sonuc[n] = (cikti.read_text(encoding="utf-8").split(), env.read_text(encoding="utf-8"))
    # CH3: yalnız dosya hedefi → test kökleri + süzgeç seçeneği (liste `<çıktı>_dosyalar.txt`; tools/ci/tests/test_ci_parca_SUZGECI_CH3.py)
    liste = cikti.with_name("p_dosyalar.txt")
    assert sonuc[1] == ([*suit_yollari(), f"--ci-parca-dosyalari={liste.resolve()}"], "CI_PARCA_BOS=0\n")
    assert liste.read_text(encoding="utf-8").split() == hedef
    assert sonuc[2] == ([], "CI_PARCA_BOS=1\n") and sonuc[3] == ([], "CI_PARCA_BOS=1\n")
    import xml.etree.ElementTree as ET

    kok = ET.parse(junit).getroot()
    assert [s.get("tests") for s in kok.iter("testsuite")] == ["0"] and not list(kok.iter("testcase"))
    assert "boş parça" in capsys.readouterr().out


def test_KRITIK_denetle_CLI_tam_suitte_0_ve_bozuk_girdide_2(tmp_path, capsys):
    assert cp.main(["denetle", "--toplam", "6"]) == 0
    assert "her biri tam bir parçada" in capsys.readouterr().out
    assert cp.main(["denetle", "--toplam", "6", "--kume", str(tmp_path / "yok.txt")]) == 2
    bozuk = tmp_path / "s.json"
    bozuk.write_text("{}", encoding="utf-8")
    assert cp.main(["denetle", "--toplam", "6", "--sureler", str(bozuk)]) == 2


@pytest.mark.parametrize(
    "argv",
    [
        ["denetle"],
        ["denetle", "--toplam", "0"],
        ["bol", "--toplam", "6", "--cikti", "x.txt"],
        ["bol", "--parca", "7", "--toplam", "6", "--cikti", "x.txt"],
        ["bol", "--parca", "1", "--toplam", "6"],
        ["sureler"],
    ],
)
def test_KRITIK_CLI_eksik_ya_da_gecersiz_arguman_HATA(argv):
    with pytest.raises(SystemExit) as e:
        cp.main(argv)
    assert e.value.code == 2


def test_KRITIK_sureler_JUNIT_MEDYANI_ve_dosyasi_bulunamayan_SAYILMAZ(tmp_path, capsys):
    kok = _agac(tmp_path, {"tests/test_a.py": "", "tests/alt/test_b.py": ""})

    def junit(ad, a_sn, b_sn):
        yol = tmp_path / ad
        yol.write_text(
            '<testsuites><testsuite name="pytest">'
            f'<testcase classname="tests.test_a" name="t1" time="{a_sn}"/>'
            f'<testcase classname="tests.test_a.Sinif" name="t2" time="1"/>'
            f'<testcase classname="tests.alt.test_b" name="t3" time="{b_sn}"/>'
            '<testcase classname="" name="tests.test_atlanan" time="0"/>'
            '<testcase classname="tests.test_yok" name="t" time="9"/>'
            "</testsuite></testsuites>",
            encoding="utf-8",
        )
        return yol

    yollar = [junit("1.xml", 1, 10), junit("2.xml", 3, 20), junit("3.xml", 100, 30)]
    assert cp.junit_sureleri(yollar, kok) == {"tests/alt/test_b.py": 20.0, "tests/test_a.py": 4.0}
    bu = Path(__file__).relative_to(KOK).with_suffix("").as_posix().replace("/", ".")
    gercek = [tmp_path / "g1.xml", tmp_path / "g2.xml"]
    for y, sn in zip(gercek, (2, 4)):
        y.write_text(
            f'<testsuites><testsuite><testcase classname="{bu}" name="t" time="{sn}"/></testsuite></testsuites>',
            encoding="utf-8",
        )
    cikti = tmp_path / "s.json"
    assert cp.main(["sureler", "--junit", *map(str, gercek), "--cikti", str(cikti)]) == 0
    d = json.loads(cikti.read_text(encoding="utf-8"))
    assert d["kaynak"] == ["g1.xml", "g2.xml"] and d["dosyalar"] == {Path(__file__).relative_to(KOK).as_posix(): 3.0}
    assert "süre tablosu" in capsys.readouterr().out


def test_KRITIK_depodaki_SURE_TABLOSU_gecerli_ve_kaynaksiz_yol_tasimaz():
    d = json.loads((KOK / "tools" / "ci" / "ci_parca_sureleri.json").read_text(encoding="utf-8"))
    assert d["dosyalar"] and all(
        k.startswith(tuple(f"{y}/" for y in suit_yollari())) and k.endswith(".py") and v >= 0
        for k, v in d["dosyalar"].items()
    )
    # anahtarlar bugünkü yolla yazılı olmalı: bayat yol sessizce "bilinmeyen dosya" (1 sn) sayılır → parçalar dengesizleşir
    assert len(set(d["dosyalar"]) & set(TUM)) > 0.9 * len(d["dosyalar"]), "süre tablosunun yolları bayat"
    assert all("/" not in k and "\\" not in k for k in d["kaynak"]), "kaynak alanı yerel yol taşıyor"
    assert sum(d["dosyalar"].values()) > 3600, "süre tablosu boş / bayat (tam süit ≥ 1 sa)"

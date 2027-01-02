# Author: mertaygn, cglrgrkn
"""Gecelerde bir düşüp bir kalkan test adıyla listelenir; okunamayan gece yeşil sayılmaz (`tools/ci/ci_flaky.py`, Y847)."""

import json

import ci_flaky as f
import pytest

JUNIT = """<testsuites><testsuite>
<testcase classname="a.test_x" name="test_1@grup"/>
<testcase classname="a.test_x" name="test_2"><failure message="x"/></testcase>
<testcase classname="a.test_x" name="test_3"><skipped message="x"/></testcase>
<testcase classname="a.test_x" name="test_4"/><testcase classname="a.test_x" name="test_4"><error message="sökülürken"/></testcase>
</testsuite></testsuites>"""
JEST = {
    "testResults": [
        {
            "name": "/home/runner/work/pemf/pemf/frontend/ui/src/__tests__/a.test.ts",
            "assertionResults": [
                {"fullName": n, "status": s} for n, s in (("x", "passed"), ("y", "failed"), ("z", "pending"))
            ],
        }
    ]
}


def test_sonuclar_okunur_atlanan_sayilmaz_sokulurken_dusen_kirmizi(tmp_path):
    (tmp_path / "j.xml").write_text(JUNIT, encoding="utf-8")
    (tmp_path / "j.json").write_text(json.dumps(JEST), encoding="utf-8")
    assert f.python_sonuclari(tmp_path / "j.xml") == {
        "a.test_x::test_1": True,
        "a.test_x::test_2": False,
        "a.test_x::test_4": False,
    }
    assert f.arayuz_sonuclari(tmp_path / "j.json") == {
        "src/__tests__/a.test.ts::x": True,
        "src/__tests__/a.test.ts::y": False,
    }


@pytest.mark.parametrize(
    "dizi, kararsiz",
    [
        ("YKY", True),
        ("KYK", True),
        ("Y.K.Y", True),  # araya koşmadığı gece girmiş
        ("YYK", False),  # bozuldu
        ("KYY", False),  # düzeldi
        ("KKK", False),
        ("Y.Y", False),
    ],
)
def test_KRITIK_kararsiz_en_az_iki_degisim(dizi, kararsiz):
    geceler = [{} if h == "." else {"t": h == "Y"} for h in dizi]
    assert ("t" in f.kararsizlar(geceler)) is kararsiz


@pytest.fixture
def gh(monkeypatch):
    """Üç gece: 1. ve 3. yeşil, 2. kırmızı; arayüz eseri hiçbirinde yok. 3. gece sürüyor. 42 ile 43 arasındaki gece atlandı (no 142)."""
    sonuc = {"11": True, "12": False, "13": True}
    geceler = [(99, 142, "success"), (12, 42, "failure"), (11, 41, "success")]

    def sahte(args, ikili=False):
        if "/workflows/" in args[1]:
            return json.dumps({"workflow_runs": [{"id": i, "run_number": n, "conclusion": s} for i, n, s in geceler]})
        if "/jobs" in args[1]:
            bitis = "skipped" if "/99/" in args[1] else "success"
            return json.dumps(
                {
                    "jobs": [
                        {"name": "uç zaten yeşil mi", "conclusion": "success"},
                        {"name": f.KOSUL_ISI, "conclusion": bitis},
                    ]
                }
            )
        return json.dumps({"run_number": 43})

    def junit(kosu, depo, hedef):
        if kosu not in sonuc:
            raise RuntimeError("eser yok")
        icerik = "" if sonuc[kosu] else '<failure message="x"/>'
        (hedef / "j.xml").write_text(f'<a><testcase classname="m" name="t|1">{icerik}</testcase></a>', encoding="utf-8")
        return hedef / "j.xml"

    def eser(*a):
        raise RuntimeError("koşuda istemci-jest-sonuc eseri yok")

    for ad, sahtesi in (("_gh", sahte), ("junit_indir", junit), ("eser_indir", eser)):
        monkeypatch.setattr(f, ad, sahtesi)
    return sonuc


def test_KRITIK_ozette_adi_gecesi_ve_tohumu_yazar_okunamayani_soyler(gh, tmp_path):
    hedef = tmp_path / "ozet.md"
    assert f.main(["--depo", "a/b", "--bu", "13", "--ozet", str(hedef)]) == 0
    metin = hedef.read_text(encoding="utf-8")
    assert r"| `m::t\|1` | 🟢🔴🟢 | 42 |" in metin
    assert metin.count("Okunamadı, gece") == 3 and "gece 41: arayüz" in metin


def test_KRITIK_atlanan_gece_sayilmaz_ve_yerine_eskisi_gelir(gh):
    """Ucu zaten yeşil gece süit koşturmaz (ci_night_no.py): «okunamadı» diye yazılmaz, istenen gece sayısından da yemez."""
    assert f.geceleri_bul("a/b", 2, None) == [{"id": "11", "no": 41}, {"id": "12", "no": 42}]
    assert f.geceleri_bul("a/b", 1, None) == [{"id": "12", "no": 42}]


def test_KRITIK_hicbir_gece_okunamazsa_cikis_2(gh, capsys):
    gh.clear()
    assert f.main(["--depo", "a/b"]) == 2
    assert "Okunamadı, gece 41: Python: eser yok" in capsys.readouterr().out

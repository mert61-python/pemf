# -*- coding: utf-8 -*-
"""Y877 — yerel küme ile GitHub'ın atladıkları birbirini tamamlar: hiçbir test İKİ yerde birden sessizce düşmez.

GitHub'ın atladığı her test `tools/ci/ci_skipped_ledger.json`'dadır (kapısı `ci_skipped_gate.py`: defterde olmayan atlama CI'da kırmızı).
Burada ölçülen: defterdeki her kayıt ya yayın makinesindeki kümede (`tools/release/local_suite.py`) ya da ikisinde de koşamayacağının
gerekçesi yazılı. Küme tablosu (`local_suite.json`) bayatlamaz: dosyalar var, tekrarsız ve gruplarının konusunu gerçekten ölçüyor.
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
spec = importlib.util.spec_from_file_location("local_suite_y877", KOK / "tools" / "release" / "local_suite.py")
ls = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ls)
DEFTER = json.loads((KOK / ls.DEFTER).read_text(encoding="utf-8"))[
    "kayitlar"
]  # sağlam: kaynak-metni — JSON verisi, kod değil
TABLO = json.loads((KOK / ls.TABLO).read_text(encoding="utf-8"))["gruplar"]


def _kapsanir(kimlik: str, hedefler: list[str]) -> bool:
    """junit kimliği kümede mi: düğümün kendisi ya da dosyasının tamamı."""
    modul, _, ad = kimlik.partition("::")
    return any(
        modul == h.split("::")[0].removesuffix(".py").replace("/", ".") and h.partition("::")[2] in ("", ad)
        for h in hedefler
    )


def test_KRITIK_GitHubin_atladigi_her_test_YA_kumede_YA_gerekceli():
    hedefler, kosmayan = ls.hedefler(), ls.kosmayanlar()
    acik = [k["test"] for k in DEFTER if not _kapsanir(k["test"], hedefler) and k not in kosmayan]
    assert not acik, f"ne GitHub'da ne yayın makinesinde koşan, gerekçesiz test: {acik}"
    assert all(k["sinif"] == "P" and k["gerekce"].startswith(("TASARIM: ", "ORTAM: ")) for k in kosmayan), kosmayan
    assert {k["sinif"] for k in DEFTER if _kapsanir(k["test"], hedefler)} >= {"Y", "P"}, "ölçü boşa koşuyor"


def test_KRITIK_yayin_makinesi_eseri_isteyen_HER_kayit_kumede():
    """Y sınıfı "yayın makinesinde mutlaka koşar" sözüdür: gerekçe onu kümeden çıkaramaz."""
    hedefler = ls.hedefler()
    disarida = [k["test"] for k in DEFTER if k["sinif"] == "Y" and not _kapsanir(k["test"], hedefler)]
    assert not disarida, disarida
    assert not [k for k in ls.kosmayanlar() if k["sinif"] == "Y"]


#: grup → dosyanın o konuyu ölçtüğünün izi (biri yeter). Konusu değişen ya da yanlış gruba yazılan dosya burada düşer.
IZLER = {
    "paket": ("base-app", "base_zip", "base-deps", "package_secrets", "ai-hub", "ai_hub"),
    "kurucu": ("makensis", "iscc", "ISCC", "nsis", "NSIS"),
    "guvenlik_duvari": ("firewall", "Firewall", "netsh"),
    "kimlik_kasasi": ("cmdkey", "keyring", "kasa"),
}


def test_kume_tablosu_BAYAT_DEGIL():
    assert set(TABLO) == set(IZLER)
    dosyalar = [d for g in TABLO.values() for d in g]
    assert len(dosyalar) == len(set(dosyalar)), "dosya iki grupta"
    for grup, liste in TABLO.items():
        assert liste, grup
        for d in liste:
            metin = (KOK / d).read_text(encoding="utf-8")
            assert any(iz in metin for iz in IZLER[grup]), f"{d} «{grup}» konusunu ölçmüyor"


def test_kume_tekrarsiz_ve_komut_satirina_uygun():
    h = ls.hedefler()
    assert len(h) == len(set(h)) and all(x.isascii() and " " not in x for x in h)
    dosyalar = {x for x in h if "::" not in x}
    assert not [x for x in h if "::" in x and x.split("::")[0] in dosyalar], "dosyası tam koşan düğüm yineleniyor"


# ── türetme kuralları (sahte depo) ──────────────────────────────────────────


@pytest.fixture
def depo(tmp_path):
    (tmp_path / "tools" / "release").mkdir(parents=True)
    (tmp_path / "tools" / "ci").mkdir(parents=True)
    (tmp_path / "t").mkdir()
    for ad in "abc":
        (tmp_path / "t" / f"test_{ad}.py").write_text("", encoding="utf-8")

    def yaz(gruplar: dict, *kayitlar: dict) -> Path:
        (tmp_path / ls.TABLO).write_text(json.dumps({"gruplar": gruplar}), encoding="utf-8")
        (tmp_path / ls.DEFTER).write_text(json.dumps({"kayitlar": kayitlar}), encoding="utf-8")
        return tmp_path

    return yaz


def _k(test: str, sinif: str = "Y", **ek) -> dict:
    return {"test": test, "sinif": sinif, "gerekce": "ORTAM: x", **ek}


def test_defter_kayitlari_dugum_sinif_ve_modul_olarak_turetilir(depo):
    k = depo(
        {"paket": ["t/test_a.py"]},
        _k("t.test_a::test_1"),  # dosyası grupta → yinelenmez
        _k("t.test_b.Sinif::test_2[x-1]"),
        _k("t.test_b::test_3", "P", ortamda_kosabilir=True),
        _k("t.test_b::test_4", "P"),
        _k("t.test_c"),  # modülün tamamı
    )
    assert ls.hedefler(k) == [
        "t/test_a.py",
        "t/test_b.py::Sinif::test_2[x-1]",
        "t/test_b.py::test_3",
        "t/test_c.py",
    ]
    assert [x["test"] for x in ls.kosmayanlar(k)] == ["t.test_b::test_4"]


@pytest.mark.parametrize("ad", ["test_x[iki kelime]", "test_x[ğ]"])
def test_komut_satirinda_bozulacak_ad_DOSYANIN_TAMAMINI_kosturur(depo, ad):
    k = depo({"paket": []}, _k(f"t.test_b::{ad}"), _k("t.test_b::test_3"))
    assert ls.hedefler(k) == ["t/test_b.py"]


@pytest.mark.parametrize(
    "gruplar, kayit, iz",
    [
        ({"paket": ["t/test_yok.py"]}, [], "dosya yok: t/test_yok.py"),
        ({"paket": ["t/test_a.py"]}, [_k("t.test_silindi::test_1")], "test_silindi"),
        ({"paket": []}, [_k("t.test_a::test_1", "P")], "BOŞ"),
    ],
    ids=["tabloda_olmayan_dosya", "defterde_olmayan_dosya", "bos_kume"],
)
def test_KRITIK_eksik_ya_da_bos_kume_HATA(depo, monkeypatch, capsys, gruplar, kayit, iz):
    k = depo(gruplar, *kayit)
    with pytest.raises(ValueError, match=iz):
        ls.hedefler(k)
    monkeypatch.setattr(ls, "hedefler", lambda: (_ for _ in ()).throw(ValueError(iz)))
    assert ls.main() == 2
    cikti = capsys.readouterr()
    assert cikti.out == "" and "kume kurulamadi" in cikti.err and cikti.err.isascii()


def test_komut_satiri_hedefleri_satir_satir_yazar():
    r = subprocess.run(
        [sys.executable, str(KOK / "tools" / "release" / "local_suite.py")],
        capture_output=True,
        encoding="utf-8",
        timeout=60,
    )
    assert r.returncode == 0 and r.stdout.split("\n")[:-1] == ls.hedefler(), r.stderr

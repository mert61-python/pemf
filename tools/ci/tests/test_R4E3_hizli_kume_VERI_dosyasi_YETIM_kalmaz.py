# -*- coding: utf-8 -*-
"""R4-E.3 (istem 120 R2 · 2.4.1 R4 mercek E) — HIZLI KİPTE VERİ DOSYASI YETİM KALMAZ.

KUSUR: `tools/ci/ci_hizli_kume.py` değişen dosyanın ADINI test metinlerinde arar; `tools/release/rust_crate_lisanslari.json` (Rust crate lisans
envanteri — `tools/release/lisans_envanteri_uret.py` okur) adı hiçbir testte geçmiyordu → yalnız bu envanteri bozan (Cargo.lock'a dokunmayan)
bir push'ta hızlı küme `test_TA_T6_rust_crate_ve_LGPL_lisanslari.py`yi (envanter ↔ NOTICE ↔ Cargo.lock) KOŞTURMAZDI.
SÖZLEŞME: CT eşleme tablosu envanteri T6'ya bağlar. KALICI KAPI: izlenen her `tools/` / `docs/` JSON veri dosyası
(GENIS → tam kip olanlar hariç) hızlı kümede SABİT kapılar DIŞINDA en az bir teste bağlanır.
"""

from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import gecici_depo, kok

KOK = kok()
_spec = importlib.util.spec_from_file_location("ci_hizli_kume_r4e3", KOK / "tools" / "ci" / "ci_hizli_kume.py")
hk = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(hk)

T6 = "tools/build/tests/test_TA_T6_rust_crate_ve_LGPL_lisanslari.py"
#: Bu kapı dosya adlarını kendisi andığı için kendini SAYMAZ (yoksa her veri dosyası bu teste "bağlı" görünürdü).
BU = Path(__file__).relative_to(KOK).as_posix()


def _sabit(kok: Path) -> set[str]:
    out: set[str] = set()
    for d in hk.SABIT:
        out.update(str(p.relative_to(kok)).replace("\\", "/") for p in kok.glob(d))
    return out


def _veri_dosyalari() -> list[str]:
    r = subprocess.run(
        ["git", "ls-files", "tools/*.json", "docs/*.json"],
        cwd=KOK,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    return [f for f in r.stdout.split() if not hk.genis_mi(f)]


def test_KRITIK_rust_crate_envanteri_tek_basina_degisince_T6_KOSAR():
    k = hk.kume(["tools/release/rust_crate_lisanslari.json"], KOK)
    assert T6 in k, (
        f"envanter değişince T6 (Cargo.lock ↔ NOTICE ↔ envanter) hızlı kümede yok: {sorted(set(k) - _sabit(KOK) - {BU})}"
    )


def test_KAPI_veri_dosyasi_listesi_bos_degil():
    assert len(_veri_dosyalari()) >= 4, "izlenen veri dosyası bulunamadı — tarama kör"


@pytest.mark.parametrize("dosya", _veri_dosyalari())
def test_KAPI_izlenen_veri_dosyasi_hizli_kumede_YETIM_kalmaz(dosya):
    k = set(hk.kume([dosya], KOK)) - _sabit(KOK) - {BU}
    assert k, (
        f"{dosya} tek başına değişince hızlı kipte hiçbir test koşmaz — ESLEME tablosuna bağlayın ya da GENIS'e alın"
    )


def test_KARSIT_kimsenin_okumadigi_veri_dosyasi_YETIM_gorunur(tmp_path):
    gecici_depo.suit_kur(tmp_path, "tests")
    (tmp_path / "tests" / "test_a.py").write_text("def test_a():\n    assert True\n", encoding="utf-8")
    (tmp_path / "tools" / "ci").mkdir(parents=True)
    (tmp_path / "tools" / "ci" / "kimsesiz_veri.json").write_text("{}", encoding="utf-8")
    assert set(hk.kume(["tools/ci/kimsesiz_veri.json"], tmp_path)) - _sabit(tmp_path) == set()

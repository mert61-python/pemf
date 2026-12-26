# -*- coding: utf-8 -*-
"""CY2 (istem 70; koordinatör 01-12 — CT2 b'nin "CI ürünün sevk ettiği sürümle koşar" ilkesi Rust'a): CI'ın başlatıcı işi ÜRÜNÜN
derlendiği rustc ile koşar.

ÖLÇÜLDÜ (CY2 a): GitHub `dtolnay/rust-toolchain` `toolchain: stable` = rustc 1.100.1 (KAYAN), yayın makinesi 1.99.1. 1.100'ün kapsam
satır eşlemesi else'siz `if` / `if let`in örtük kolunu, `?` hata kolunu ve çağrılmayan kapanım tanımı satırını AYRI sayar → AYNI kod
GitHub'da %95,87, yerelde %96,23 idi (Y345-1'in "koşucu tabanı" aslında DERLEYİCİ farkıydı; 1.100.1 yan yana kurulup aynı koşum
takımıyla ölçülünce yerel = GitHub ±2 satır). Kayan `stable` her yeni Rust sürümünde kapsamı kod değişmeden kaydırıp CI'ı kırmızıya
çevirebilirdi. Sözleşme: `tools/ci/ci_sozlesmesi.json` `urun_rust` = tests.yml launcher işinin AÇIK derleyici sürümü (tam SHA'lı eylem)
→ GitHub ölçümü = yerel ölçüm = sahaya giden derleme; başlatıcı kapsam tabanı TEK değer (`ci_satir` = `satir`, CY2 c).
Ürünün kendi derleyicisi (yayın makinesi; `launcher.yml`) bu kapının konusu DEĞİL — CI ürüne uydurulur; yükseltme AYRI karar.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
SOZ = json.loads((KOK / "tools" / "ci" / "ci_sozlesmesi.json").read_text(encoding="utf-8"))
TESTS = (KOK / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8")
TABAN = json.loads((KOK / "tests" / "kapsam_tabani.json").read_text(encoding="utf-8"))["paketler"]["baslatici_cargo"]
_ADIM = re.compile(
    r"- uses: dtolnay/rust-toolchain@([0-9a-f]+)[^\n]*\n(?:[ \t]+if:[^\n]*\n)?[ \t]+with:\n[ \t]+toolchain: ([^\s#]+)"
)


def _launcher_isi() -> str:
    bas = TESTS.index("\n  launcher:\n")
    son = re.search(r"\n  [a-z][a-z0-9_-]*:\n", TESTS[bas + 1 :])
    return TESTS[bas : bas + 1 + son.start()] if son else TESTS[bas:]


def test_KRITIK_sozlesmede_URUN_rust_TAM_surum():
    v = SOZ.get("urun_rust")
    assert v and re.fullmatch(r"\d+\.\d+\.\d+", v), (
        f"tools/ci/ci_sozlesmesi.json `urun_rust` yok ya da tam sürüm değil: {v!r}"
    )


def test_KRITIK_launcher_isi_URUN_derleyicisiyle_kosar_KAYAN_stable_DEGIL():
    adimlar = _ADIM.findall(_launcher_isi())
    assert len(adimlar) == 1, f"launcher işinde TEK derleyici kurulum adımı bekleniyordu: {adimlar}"
    sha, surum = adimlar[0]
    assert re.fullmatch(r"[0-9a-f]{40}", sha), f"derleyici eylemi tam SHA'ya sabit değil: {sha}"
    assert surum == SOZ.get("urun_rust"), (
        f"launcher işi rustc {surum!r} ile koşuyor, ürün {SOZ.get('urun_rust')!r} ile derleniyor — kayan `stable` kapsam satır "
        "eşlemesini her Rust sürümünde değiştirir (CY2 a: 1.100 ↔ 1.99 aynı kodda %0,36 fark)"
    )


def test_KRITIK_baslatici_kapsam_tabani_URUN_derleyicisiyle_TEK_deger():
    assert TABAN["ci_satir"] == TABAN["satir"], (
        f"CI ürün derleyicisiyle koşarken koşucu tabanı ({TABAN['ci_satir']}) yerel tabanla ({TABAN['satir']}) TEK değer olmalı (CY2 c)"
    )
    assert SOZ.get("urun_rust", "-") in TABAN["ci_olcum"]["kosu"], (
        "kapsam ölçüm kaydı hangi derleyiciyle ölçüldüğünü söylemiyor"
    )

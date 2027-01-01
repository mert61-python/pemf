# -*- coding: utf-8 -*-
"""R4-E.2 (istem 120 R2 · 2.4.1 R4 mercek E) — GECE ATLAMASI UÇTA BİTEN SON KOŞUYA DA BAKAR.

KUSUR: karar yalnız son BAŞARILI gece koşusuna bakıyordu. Gece 1 S'de yeşil → sonra S'de elle KIRMIZI koşu (kararsız test / koşucu imajı /
model paketi) → gece 2 ATLAR, koşu YEŞİL biter → `ci_state.py` gece uyarısı (son tamamlanan koşu = bu yeşil atlama) kırmızıyı göstermez.
SÖZLEŞME: uçta yeşil tam koşudan SONRA biten koşu kırmızı / iptal / zaman aşımıysa gece KOŞAR. Ağ yok, GitHub sahte.
"""

from __future__ import annotations

import ci_night_no as ga
import ci_state
import pytest

from pemf_testkit.shared.fake_github import biten, sahte_gh

UC = "a" * 40
GECE, KOSULLU = "nightly.yml", "nightly-conditions.yml"


@pytest.fixture
def github(monkeypatch):
    tablo = {"kosular": {}, "eserler": {"1": ["ci-kip-tam"], "2": ["ci-kip-tam"]}}
    monkeypatch.setattr(ci_state, "_gh", sahte_gh(ci_state, tablo))
    return tablo


@pytest.mark.parametrize("sonuc", ["failure", "cancelled", "timed_out", "startup_failure"])
@pytest.mark.parametrize(
    "gece,yesil,kirmizi", [(GECE, GECE, GECE), (GECE, GECE, "tests.yml"), (GECE, "tests.yml", GECE), (KOSULLU,) * 3]
)
def test_KRITIK_ayni_ucta_yesilden_sonra_kirmizi_bittiyse_KOSAR(github, gece, yesil, kirmizi, sonuc):
    github["kosular"] = {yesil: [biten(1, UC, saat=1)]}
    github["kosular"].setdefault(kirmizi, []).append(biten(2, UC, sonuc, saat=3))
    kos, neden = ga.karar("schedule", UC, "s/d", gece)
    assert kos is True and f"yeşil değil (2 {sonuc})" in neden and "not green" in neden, neden


@pytest.mark.parametrize("gece", [GECE, KOSULLU])
def test_KRITIK_kirmizidan_sonra_yesil_tam_kosu_geceyi_atlatir(github, gece):
    github["kosular"] = {gece: [biten(1, UC, "failure", saat=1), biten(2, UC, saat=3)]}
    assert ga.karar("schedule", UC, "s/d", gece) == (False, "atlandı, zaten yeşil: 2 / skipped, already green: 2")


def test_KRITIK_sira_bitise_gore_gec_biten_kirmizi_kucuk_numarali_olsa_da_sayilir(github):
    """Önce başlayan (küçük numaralı) itme koşusu, elle koşu yeşil bittikten sonra kırmızı bitti."""
    github["kosular"] = {
        "tests.yml": [biten(2, UC, olay="workflow_dispatch", saat=2), biten(1, UC, "failure", olay="push", saat=4)]
    }
    assert ga.karar("schedule", UC, "s/d", GECE)[0] is True


def test_KRITIK_baska_ucun_kirmizisi_bu_ucu_etkilemez(github):
    github["kosular"] = {GECE: [biten(1, UC, saat=1), biten(2, "b" * 40, "failure", saat=3)]}
    assert ga.karar("schedule", UC, "s/d", GECE)[0] is False


def test_KRITIK_main_R4_senaryosu(github, capsys):
    github["kosular"] = {GECE: [biten(1, UC, saat=1), biten(2, UC, "failure", olay="workflow_dispatch", saat=3)]}
    assert ga.main(["--olay", "schedule", "--sha", UC, "--depo", "s/d"]) == 0
    assert capsys.readouterr().out.startswith("kos=true\n")

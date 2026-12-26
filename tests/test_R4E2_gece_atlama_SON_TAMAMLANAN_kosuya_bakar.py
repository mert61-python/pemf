# -*- coding: utf-8 -*-
"""R4-E.2 (istem 120 R2 · 2.4.1 R4 mercek E) — GECE ATLAMASI SON TAMAMLANAN KOŞUYA DA BAKAR.

KUSUR: `tools/ci/ci_gece_atla.py` yalnız son BAŞARILI gece koşusunun sha'sına bakıyordu. Gece 1 S'de yeşil → sonra S'de elle (dispatch)
KIRMIZI koşu (kararsız test / runner imajı / model paketi) → gece 2 "son başarılı == S" → ATLAR, koşu YEŞİL biter → `ci_durum.py` gece
uyarısı (son tamamlanan koşu = bu yeşil atlama) kırmızıyı göstermez. Modül belgesi "son koşu KIRMIZIYSA o sha başarılı sayılmaz"
diyordu; kod bunu yapmıyordu.
SÖZLEŞME: zamanlanmış koşu ATLAR yalnız uç == son başarılı sha VE iş akışının SON TAMAMLANAN koşusu yeşilse; son tamamlanan yeşil
değilse / sorulamazsa KOŞAR (fail-safe). Ağ yok — `gh` sahte.
"""

from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("ci_gece_atla_r4e2", KOK / "tools" / "ci" / "ci_gece_atla.py")
ga = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ga)

UC = "a" * 40


@pytest.mark.parametrize(
    ("son_kosu", "kos"),
    [
        ((UC, "success"), False),  # uç aynı ve son tamamlanan yeşil → atla
        ((UC, "failure"), True),  # R4 senaryosu: aynı sha'da sonradan KIRMIZI → yeniden koşar
        ((UC, "cancelled"), True),
        ((UC, "timed_out"), True),
        (None, True),  # son tamamlanan sorulamadı → koşar (fail-safe)
    ],
)
def test_KRITIK_ayni_ucta_son_tamamlanan_YESIL_degilse_KOSAR(son_kosu, kos):
    k, neden = ga.karar("schedule", UC, UC, son_kosu)
    assert k is kos, (son_kosu, neden)
    assert " / " in neden, "gerekçe TR + EN olmalı"
    if kos:
        assert "yeşil değil" in neden and "not green" in neden, neden


class _Sonuc:
    def __init__(self, rc: int, out):
        self.returncode, self.stdout = rc, out


def _sahte_gh(monkeypatch, *, sonuc=None, hata=None, var=True):
    cagri = []
    monkeypatch.setattr(ga.shutil, "which", lambda ad: "C:/gh/gh.exe" if var else None)

    def calistir(args, **kw):
        cagri.append(args)
        if hata:
            raise hata
        return sonuc

    monkeypatch.setattr(ga.subprocess, "run", calistir)
    return cagri


def test_son_tamamlanan_sorgusu_ve_ayristirma(monkeypatch):
    cagri = _sahte_gh(monkeypatch, sonuc=_Sonuc(0, f"{UC} failure\n"))
    assert ga.son_tamamlanan("sahip/depo", "gece.yml") == (UC, "failure")
    assert cagri[0][1:3] == ["api", "repos/sahip/depo/actions/workflows/gece.yml/runs?status=completed&per_page=1"]


@pytest.mark.parametrize(
    "kur",
    [
        {"var": False},
        {"sonuc": _Sonuc(1, f"{UC} success")},
        {"sonuc": _Sonuc(0, "\n")},
        {"sonuc": _Sonuc(0, UC)},  # sonuç alanı yok (koşu hâlâ sürüyor / eksik yanıt)
        {"sonuc": _Sonuc(0, None)},
        {"hata": OSError("yok")},
        {"hata": subprocess.TimeoutExpired("gh", 120)},
    ],
)
def test_son_tamamlanan_sorulamazsa_None_ve_KOSAR(monkeypatch, kur):
    _sahte_gh(monkeypatch, **kur)
    son = ga.son_tamamlanan("sahip/depo", "gece.yml")
    assert son is None, f"sorulamayan son koşu None olmalı: {son!r}"
    assert ga.karar("schedule", UC, UC, son)[0] is True, "son koşu bilinmiyorken atlandı (fail-safe değil)"


def test_KRITIK_main_R4_senaryosu_ayni_shada_sonradan_KIRMIZI_kosu_GECEYI_atlatmaz(monkeypatch, capsys):
    monkeypatch.setattr(ga, "son_basarili_sha", lambda depo, dosya: UC)
    monkeypatch.setattr(ga, "son_tamamlanan", lambda depo, dosya: (UC, "failure"))
    assert ga.main(["--olay", "schedule", "--sha", UC, "--depo", "s/d"]) == 0
    assert capsys.readouterr().out.startswith("kos=true\n")


def test_main_dal_ilerlediyse_son_tamamlanan_SORULMAZ(monkeypatch, capsys):
    def sorma(depo, dosya):
        raise AssertionError("uç farklıyken son tamamlanan koşu sorulmamalı (gereksiz API)")

    monkeypatch.setattr(ga, "son_basarili_sha", lambda depo, dosya: "b" * 40)
    monkeypatch.setattr(ga, "son_tamamlanan", sorma)
    assert ga.main(["--olay", "schedule", "--sha", UC, "--depo", "s/d"]) == 0
    assert capsys.readouterr().out.startswith("kos=true\n")

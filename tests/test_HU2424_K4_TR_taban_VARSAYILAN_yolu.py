# -*- coding: utf-8 -*-
"""HU-242.4 (istem 120 R2 · Y538; kaynak HD p11, hafıza `kapi-tr-taban-K4-verilmezse-sessiz-atlar`) — K4 TR TABANI VARSAYILAN YOLU.

KUSUR: `scripts/i18n/ortak.py::varsayilan_taban()` hâlâ `~/Desktop/DENETIM/I18N/…` gösteriyordu (DENETIM 01-12'de TK ile depo köküne
taşındı) → `PEMF_I18N_TABAN` verilmeyen HER yerel koşuda `test_i18n_tr_taban` SESSİZCE atlıyordu ("N passed, 1 skipped" — TR gerilemesi
kaçar; 14-11'de bir taban kırmızısı günlerce böyle sızdı).
SÖZLEŞME: `PEMF_I18N_TABAN` > deponun ÜST dizinlerinde (en çok 4 düzey: guii, `is\\<worktree>`) `DENETIM/I18N/taban-tr-metinler.json` >
eski Masaüstü yolu (bulunamazsa K4 gerekçesini söyleyerek atlar — CI'da DENETIM yoktur). Kullanıcı adı / mutlak yol GÖMÜLMEZ.
"""

from __future__ import annotations

import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
if str(KOK) not in sys.path:
    sys.path.insert(0, str(KOK))

from scripts.i18n import ortak  # noqa: E402

TABAN = Path("DENETIM") / "I18N" / "taban-tr-metinler.json"


def _agac(tmp_path: Path, *duzey: str) -> Path:
    """tmp/<duzey…>/depo — depo kökünü döndürür; DENETIM tmp kökünde."""
    depo = tmp_path.joinpath(*duzey, "depo")
    depo.mkdir(parents=True)
    (tmp_path / TABAN).parent.mkdir(parents=True)
    (tmp_path / TABAN).write_text("{}", encoding="utf-8")
    return depo


def test_KRITIK_ortam_degiskeni_yokken_deponun_UST_dizinindeki_DENETIM_bulunur(tmp_path, monkeypatch):
    monkeypatch.delenv("PEMF_I18N_TABAN", raising=False)
    monkeypatch.setattr(ortak.Path, "home", classmethod(lambda cls: tmp_path / "ev"))
    assert ortak.varsayilan_taban(_agac(tmp_path)) == tmp_path / TABAN  # guii düzeni: KÖK\guii


def test_KRITIK_worktree_duzeni_iki_duzey_yukarida_bulunur(tmp_path, monkeypatch):
    monkeypatch.delenv("PEMF_I18N_TABAN", raising=False)
    monkeypatch.setattr(ortak.Path, "home", classmethod(lambda cls: tmp_path / "ev"))
    assert ortak.varsayilan_taban(_agac(tmp_path, "is")) == tmp_path / TABAN  # KÖK\is\<worktree>


def test_ortam_degiskeni_HER_ZAMAN_once(tmp_path, monkeypatch):
    acik = tmp_path / "baska" / "taban.json"
    monkeypatch.setenv("PEMF_I18N_TABAN", str(acik))
    assert ortak.varsayilan_taban(_agac(tmp_path)) == acik


def test_KARSIT_hicbir_ustte_yoksa_eski_MASAUSTU_yolu_ve_4_duzeyden_otesine_bakilmaz(tmp_path, monkeypatch):
    monkeypatch.delenv("PEMF_I18N_TABAN", raising=False)
    ev = tmp_path / "ev"
    monkeypatch.setattr(ortak.Path, "home", classmethod(lambda cls: ev))
    depo = _agac(tmp_path, "a", "b", "c", "d")  # DENETIM 5 düzey yukarıda
    assert ortak.varsayilan_taban(depo) == ev / "Desktop" / TABAN


def test_varsayilan_cagri_DEPO_kokunden_arar(monkeypatch):
    monkeypatch.delenv("PEMF_I18N_TABAN", raising=False)
    beklenen = next(
        (p / TABAN for p in list(KOK.parents)[:4] if (p / TABAN).is_file()), Path.home() / "Desktop" / TABAN
    )
    assert ortak.varsayilan_taban() == beklenen

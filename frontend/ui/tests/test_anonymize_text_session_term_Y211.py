# -*- coding: utf-8 -*-
"""Y211 · S-D67.2 (sahip, 2026-10-28) — Ayarlar anonimleştirme metinleri "Tedavi → Seans" kararına (2026-08-08) uyar: "tedavi görmeyen"
→ "seans yapılmayan" (TR DEĞİŞTİ ×4; `_one` / `_other` cümlesinde dilbilgisi gereği "seans yapılmadığı için"), EN "not treated" → "with no
session". Hukuki sorumluluk metni (kararın tek istisnası) bu anahtarlarda değildir. Anahtarlar TR + EN birlikte tutulur (2.4.4 DS-10:
`kapaliAnonim` ekranla birlikte kalktı → üç anahtar; kalan bütün saklama metinleri ayrıca taranır).
"""

from __future__ import annotations

import json

import pytest

from pemf_testkit import kok

KOK = kok()
ANAHTARLAR = ("anonimBekleyen_one", "anonimBekleyen_other", "anonimOnayli")


def _saklama(dil: str) -> dict:
    veri = json.loads((KOK / "frontend" / "ui" / "src" / "i18n" / dil / "settings.json").read_text(encoding="utf-8"))
    return veri["saklama"]


@pytest.mark.parametrize("anahtar", ANAHTARLAR)
def test_TR_seans_terimi_tedavi_gormeyen_YOK(anahtar):
    metin = _saklama("tr")[anahtar]
    assert "tedavi gör" not in metin, (
        f"ayarlar.saklama.{anahtar} hâlâ 'tedavi gör…' diyor (Y211 · S-D67.2): {metin[:120]}"
    )
    assert "seans yapılma" in metin, f"ayarlar.saklama.{anahtar} 'seans yapılma…' terimini taşımıyor: {metin[:120]}"


def test_saklama_kartinin_HICBIR_metni_tedavi_gormeyen_demez():
    """Yeni eklenen saklama metni de aynı karara uyar (anahtar listesi elle tutulduğu için)."""
    tr = {a: m for a, m in _saklama("tr").items() if "tedavi gör" in str(m)}
    en = {a: m for a, m in _saklama("en").items() if "not treated" in str(m)}
    assert not tr and not en, (tr, en)


@pytest.mark.parametrize("anahtar", ANAHTARLAR)
def test_EN_with_no_session_not_treated_YOK(anahtar):
    metin = _saklama("en")[anahtar]
    assert "treated" not in metin, f"EN ayarlar.saklama.{anahtar} hâlâ 'treated' diyor: {metin[:120]}"
    assert "with no session" in metin, f"EN ayarlar.saklama.{anahtar} 'with no session' taşımıyor: {metin[:120]}"

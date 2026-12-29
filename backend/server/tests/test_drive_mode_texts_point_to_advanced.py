# -*- coding: utf-8 -*-
"""DA-10'un sunucu eşi (2.4.4) — Sürüş Kipi artık Manuel sekmesinde "Gelişmiş ▸" altında; ODAK nedenleri operatörü oraya gönderir."""

from __future__ import annotations

import pytest
from pemf_backend.common import translate as ceviri

KEYS = ["modelKipUyumsuz", "surusKipiDegisti", "surusKipiKarma", "tekYonluEgriBozuk", "tekYonluEgriYok"]


@pytest.mark.parametrize("key", KEYS)
def test_the_text_names_the_place_in_both_languages(key):
    tr, en = (ceviri.t(f"ai.pro.odak.engel.{key}", dil=d) for d in ("tr", "en"))
    assert 'Manuel sekmesinde "Gelişmiş ▸" altındaki Sürüş Kipi' in tr, tr
    assert 'Drive Mode under "Advanced ▸" on the Manual tab' in en, en


@pytest.mark.parametrize("key", [*(f"ai.pro.odak.engel.{k}" for k in KEYS), "bildirim.dutyReddi.secenek"])
def test_the_text_spells_the_section_name_as_the_screen_does(key):
    """Ekrandaki bölümün adında simge yok; iletideki "⚡" operatöre ekranda olmayan bir işareti arattırıyordu."""
    for d in ("tr", "en"):
        assert "⚡" not in ceviri.t(key, dil=d), ceviri.t(key, dil=d)

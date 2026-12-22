# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-061 — LISTE-243-TAMAM (Y562, sahip "hepsi önerilen"): profil kartı açıklamaları içerikle uyuşmuyordu — Evcil Hayvan Sahibi
"Kedi teşhis modelleri — hastalık, ORGAN, görüntü, ses" (o profilde organ modeli yok), Veteriner "Klinik teşhis + seans". Önerilen
(sahip onaylı): Ev sahibi "Telefonla kedinizin yüzünden / sesinden ön değerlendirme", Veteriner "Cihazla seans + klinik analizler"
(terim UX-078 / A:G5-K: "ön değerlendirme" ↔ "preliminary assessment")."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]


def _ui(dil: str) -> dict:
    return json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]


def _degerler(d, yol=""):
    if isinstance(d, dict):
        for k, v in d.items():
            yield from _degerler(v, f"{yol}.{k}" if yol else k)
    else:
        yield yol, str(d)


# ── UX-061 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────


def test_KRITIK_UX061_profil_aciklamalari_ICERIKLE_uyusur_TR():
    m = _ui("tr")["profilMeta"]
    assert m["home"]["aciklama"] == "Telefonla kedinizin yüzünden / sesinden ön değerlendirme", m["home"]
    assert m["vet"]["aciklama"] == "Cihazla seans + klinik analizler", m["vet"]
    assert "organ" not in m["home"]["aciklama"].lower(), "UX-061: ev sahibi profilinde organ modeli yok"


def test_KRITIK_UX061_profil_aciklamalari_ICERIKLE_uyusur_EN():
    m = _ui("en")["profilMeta"]
    assert "preliminary assessment" in m["home"]["aciklama"].lower() and "phone" in m["home"]["aciklama"], m["home"]
    assert "organ" not in m["home"]["aciklama"].lower() and "diagnos" not in m["home"]["aciklama"].lower(), m["home"]
    assert "session" in m["vet"]["aciklama"].lower() and "clinical" in m["vet"]["aciklama"].lower(), m["vet"]
    assert "diagnos" not in m["vet"]["aciklama"].lower(), m["vet"]

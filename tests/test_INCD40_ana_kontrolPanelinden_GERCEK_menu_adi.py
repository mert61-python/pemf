# -*- coding: utf-8 -*-
"""INC-D-40 (Y646 → Y663, D:G6a) — KRİTİK (K-5) `ana.kontrolPanelinden` olmayan "Kontrol paneli"ni anıyordu; menüdeki gerçek ad "Seans"
(`kabuk.menu.seans`; EN "Session"). Anahtar ÖLÜ DEĞİL (A:G5b-1b [▶ Yeni seans] ipucu + Geçmiş boş durumu) → SİLİNMEZ, K-5 listesinde
KALIR; yalnız değer menüdeki adı söyler: TR "Seans ekranından …", EN "… from the Session screen".
"""

from __future__ import annotations

import json
from pathlib import Path

_KOK = Path(__file__).resolve().parents[1]
_UI = _KOK / "frontend" / "ui" / "src" / "i18n"


def _oku(dil: str, ad: str) -> dict:
    return json.loads((_UI / dil / f"{ad}.json").read_text(encoding="utf-8"))


def test_KRITIK_INCD40_deger_menudeki_GERCEK_adi_soyler_TR_EN():
    for dil, ek in (("tr", "ekranından"), ("en", "screen")):
        deger = _oku(dil, "ana")["kontrolPanelinden"]
        menu = _oku(dil, "kabuk")["menu"]["seans"]
        assert "kontrol panel" not in deger.lower() and "control panel" not in deger.lower(), (dil, deger)
        assert f"{menu} {ek}" in deger, f"{dil}: değer menü adını ('{menu}') söylemeli: {deger!r}"


def test_INCD40_anahtar_K5_listesinde_KALIR_ve_iki_dilde_var():
    kritik = json.loads((_KOK / "tools" / "i18n" / "kritik-anahtarlar.json").read_text(encoding="utf-8"))["anahtarlar"]
    assert any(a.get("yuzey") == "arayuz" and a["anahtar"] == "ana.kontrolPanelinden" for a in kritik)
    assert _oku("tr", "ana")["kontrolPanelinden"].strip() and _oku("en", "ana")["kontrolPanelinden"].strip()

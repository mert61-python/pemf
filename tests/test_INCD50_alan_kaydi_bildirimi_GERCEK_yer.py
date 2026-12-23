# -*- coding: utf-8 -*-
"""INC-D-50 (1) (Y665, R4a-8 VG-1 / MET-2) — seans başlangıç bildirimi alan kaydının (PEMF_alan_seans…csv) GERÇEK yerini söyler. Eski
metin "alan kaydı Seans Detayı'nda" diyordu; Seans Detayı'nda alan kaydı YOK (oradaki "Bu seansın CSV'si" bobin koşu tablosu,
coil_runs.csv) → kullanıcı yanlış dosyayı alan kaydı sanabiliyordu. Gerçek yer: Geçmiş › Seanslar'daki «📂 Seans CSV klasörü» düğmesi.
Metin arayüzün KENDİ adlarını kullanır (menü + sekme + düğme, iki dil); dosya yolu / hasta adı YOK (UX-009 / INC-A-10 / BLD-K aynen).
"""

from __future__ import annotations

import json
from pathlib import Path

_KOK = Path(__file__).resolve().parents[1]


def _ui(dil: str, ad: str) -> dict:
    return json.loads((_KOK / "apps" / "ui" / "src" / "i18n" / dil / f"{ad}.json").read_text(encoding="utf-8"))


def test_KRITIK_INCD50_baslangic_bildirimi_alan_kaydinin_GERCEK_yerini_soyler_TR_EN():
    from utils import ceviri

    for dil in ("tr", "en"):
        m = ceviri.t("bildirim.alanKaydiBasladi", dil=dil, bitis="23:38")
        kabuk, seans = _ui(dil, "kabuk"), _ui(dil, "seans")
        yer = f"{kabuk['menu']['gecmis']} › {kabuk['gecmis']['seanslar']}"
        assert yer in m, f"{dil}: menü yolu ({yer}) yok: {m!r}"
        assert seans["gecmis"]["csvKlasoru"] in m, f"{dil}: düğme adı yok: {m!r}"
        assert "Seans Detayı" not in m and "Session Details" not in m, (
            f"{dil}: alan kaydı Seans Detayı'nda DEĞİL: {m!r}"
        )
        assert "23:38" in m and "\\" not in m and "/" not in m.replace("23:38", ""), (
            f"{dil}: bitiş saati var, yol yok: {m!r}"
        )

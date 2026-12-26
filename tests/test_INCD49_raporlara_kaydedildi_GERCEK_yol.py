# -*- coding: utf-8 -*-
"""INC-D-49 (Y663, A:G5b-1b KAPANIŞ DG-3) — bilgisayarda Raporlar klasörüne yazılan dosyanın iletisi (`seans.indir.raporlaraKaydedildi`,
varsayılan ileti — Seans Detayı'nın "Bu seansın CSV'si" düğmesi kullanır) ESKİ menü adını ("Seans Geçmişi" / "Session History") anıyordu;
UX-072 sonrası menüde o ad YOK. SHP-10 (R243 D:G5b-4b) sonrası klasör satırı Geçmiş › Seanslar'ın «Dışa aktar ▾» menüsünde → ileti
arayüzün KENDİ adlarıyla (menü + sekme + menü düğmesi + satır, iki dil) gerçek yolu söyler.
"""

from __future__ import annotations

import json
from pathlib import Path

_KOK = Path(__file__).resolve().parents[1]


def _ui(dil: str, ad: str) -> dict:
    return json.loads((_KOK / "frontend" / "ui" / "src" / "i18n" / dil / f"{ad}.json").read_text(encoding="utf-8"))


def test_KRITIK_INCD49_raporlara_kaydedildi_iletisi_GERCEK_yolu_soyler_TR_EN():
    for dil in ("tr", "en"):
        kabuk, seans = _ui(dil, "kabuk"), _ui(dil, "seans")
        m = seans["indir"]["raporlaraKaydedildi"]
        yer = f"{kabuk['menu']['gecmis']} › {kabuk['gecmis']['seanslar']}"
        assert yer in m, f"{dil}: menü yolu ({yer}) yok: {m!r}"
        assert seans["gecmis"]["disaAktar"] in m, f"{dil}: menü düğmesi ({seans['gecmis']['disaAktar']}) yok: {m!r}"
        assert seans["gecmis"]["raporKlasoru"] in m, f"{dil}: klasör satırı yok: {m!r}"
        assert "{{ad}}" in m, f"{dil}: dosya adı yer tutucusu yok: {m!r}"
        for eski in ("Seans Geçmişi", "Session History"):
            assert eski not in m, f"{dil}: eski menü adı ({eski}) duruyor: {m!r}"

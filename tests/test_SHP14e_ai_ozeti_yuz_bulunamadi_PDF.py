# -*- coding: utf-8 -*-
"""SHP-14 e (istem 136B G5b-4a) — AI analiz PDF'inin "Sonuç" satırı yüz bulunamayan FGS kaydında "FGS null/10 (Kedi yüzü tespit
edilemedi)" yazmaz: eski kayıt özeti ve yeni TR veri özeti ("Kedi yüzü bulunamadı") istek dilindeki tek iletiye çevrilir; öteki özetler
AYNEN (veri). Arayüz eşi `frontend/ui/src/utils/aiOzetGosterimi.ts` (AI Geçmişi + son analiz şeridi).
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
for _p in (KOK, KOK / "apps" / "backend"):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

from utils import ai_rapor_ogeleri as aro  # noqa: E402
from utils import ceviri  # noqa: E402


@pytest.fixture
def dil():
    jetonlar = []

    def kur(d):
        jetonlar.append(ceviri.istek_dili_var.set(d))

    yield kur
    for j in reversed(jetonlar):
        ceviri.istek_dili_var.reset(j)


def _sonuc(ozet):
    ogeler = aro.analiz_pdf_ogeleri({"result_summary": ozet, "module_label": "Ağrı Analizi (FGS)"})
    etiket = ceviri.t("ai.rapor.sonuc")
    return [o.get("aciklama") for o in ogeler if o.get("etiket") == etiket]


@pytest.mark.parametrize("ozet", ["FGS null/10 (Kedi yüzü tespit edilemedi)", "FGS -1/10", "Kedi yüzü bulunamadı"])
def test_KRITIK_yuz_bulunamadi_ozeti_istek_dilinde_TEK_ileti(dil, ozet):
    dil("tr")
    assert _sonuc(ozet) == ["Kedi yüzü bulunamadı"]
    dil("en")
    assert _sonuc(ozet) == ["Cat face not found"]


def test_KARSIT_oteki_ozetler_AYNEN(dil):
    dil("en")
    assert _sonuc("FGS 1/10 (Ağrı yok)") == ["FGS 1/10 (Ağrı yok)"]
    assert _sonuc("FGS 10/10 (Şiddetli)") == ["FGS 10/10 (Şiddetli)"]
    assert _sonuc(None) == []

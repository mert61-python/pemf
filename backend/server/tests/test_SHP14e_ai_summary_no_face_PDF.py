# -*- coding: utf-8 -*-
"""SHP-14 e (istem 136B G5b-4a) — AI analiz PDF'inin "Sonuç" satırı yüz bulunamayan FGS kaydında "FGS null/10 (Kedi yüzü tespit
edilemedi)" yazmaz: eski kayıt özeti ve yeni TR veri özeti ("Kedi yüzü bulunamadı") istek dilindeki tek iletiye çevrilir; öteki özetler
AYNEN (veri). Arayüz eşi `frontend/ui/src/utils/aiSummaryView.ts` (AI Geçmişi + son analiz şeridi).
"""

from __future__ import annotations

import pytest

from pemf_testkit import kok

KOK = kok()

from pemf_backend.common import translate as ceviri  # noqa: E402
from pemf_backend.reports import ai_report_items as aro  # noqa: E402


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
    # 0–1 puanda yüz doğrulanmadıysa söz değişir (H4-D.3): `test_ai_report_pdf_unverified_face.py`.
    assert _sonuc("FGS 5/10 (Orta ağrı)") == ["FGS 5/10 (Orta ağrı)"]
    assert _sonuc("FGS 10/10 (Şiddetli)") == ["FGS 10/10 (Şiddetli)"]
    assert _sonuc(None) == []

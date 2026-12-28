# Author: mertaygn, cglrgrkn
"""INC-B-34 (5) DOG-1 (erken inceleme B:G5b-4a; istem 136B G5b-4a2 — Y688) — METİN kolu.

ÖLÇÜLEN (r243/b f977c242): INC-D-20 ile Yara Kapanma modülü açılınca model ısınır; ısıtma tek-iş kilidini (`_KILIT`) model yüklenene dek
tutar, analiz kilidi 5 sn bekler → ısıtma sürerken ilk analiz 429 alır ve `ai.hata.scratchMesgul` "Şu anda başka bir yara-kapanma analizi
sürüyor" der — sürmekte olan başka analiz YOKTUR (yanlış neden). Isıtmayı beklemek ScratchMesgul dersini (to_thread kilit beklemesi
yürütücüyü doldurur, ACİL DURDUR gecikir) zayıflatırdı; ayrı neden kodu `ai_router.py`'den geçer (zincir D:G6b → [KOORDİNATÖR]).
SÖZLEŞME: 429 iletisi İKİ gerçek nedeni de söyler (model hazırlanıyor YA DA başka analiz sürüyor) + eylem "yeniden deneyin" — TR + EN.
"""

from __future__ import annotations

from pemf_backend.common import translate as ceviri


def test_KRITIK_mesgul_iletisi_model_hazirlaniyor_nedenini_de_soyler_TR():
    m = ceviri.t("ai.hata.scratchMesgul", dil="tr")
    assert "hazırlanıyor" in m
    assert "başka bir analiz sürüyor" in m
    assert "yeniden deneyin" in m  # test_scratch_endpoint 429 sözleşmesi
    assert "Şu anda başka bir yara-kapanma analizi sürüyor" not in m  # tek (yanlış olabilen) neden iddiası YOK


def test_KRITIK_mesgul_iletisi_iki_neden_EN():
    m = ceviri.t("ai.hata.scratchMesgul", dil="en")
    assert "loading" in m and "another analysis is running" in m and "try again" in m

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""WS2 (istem 141 · Y764) — sitenin AI Pro ve petri sözü ürünün BUGÜNKÜ davranışıyla aynı.

🔴 ÖLÇÜLEN (86a796c46): site AI Pro'yu "sensörden gelen ölçümlere göre seansı kendi kendine ayarlayan" diye anlatıyordu; ürün hedefin yerini YALNIZ
kamerayla bulur, sıcaklık ve alan ölçümü bobin ayarını değiştirmez. Petride programın önerisiyle deney 2.4.5'ten beri yeni kurulumda da açıktır (Y805).

ÖLÇÜT: açık / kapalı bilgisi ürünün KENDİ işlevinden okunur (ortam değişkeni verilmemişken). Ürün varsayılanı değişir de site metni değişmezse KIRMIZI.
"""

from __future__ import annotations

import re

import pytest

from pemf_testkit import kok

KOK = kok()

from tools.i18n import common as ortak  # noqa: E402

#: AI Pro'nun uzun uzun anlatıldığı yerler: her biri neyin DENENMEDİĞİNİ de söyler.
ANLATIMLAR = ("icerik.sss.aiPro.a", "icerik.surum.n3", "ozellikler.bolum.aiPro.metin")
DENENMEDI = {
    "tr": "gerçek kart ve gerçek hayvanla henüz denenmedi",
    "en": re.compile(r"not yet (?:been )?tested with a real board or a real animal"),
}
#: "AI Pro … sensöre / ölçümlere göre ayarlar" sözü (aynı cümlede).
SENSOR_SOZU = {
    "tr": re.compile(r"AI Pro[^.!?]*(?:sensör|ölçümlere)", re.I),
    "en": re.compile(r"AI Pro[^.!?]*(?:sensor|measurements)", re.I),
}
PETRI = ("ana.kisi.arastirmaci.metin", "ozellikler.bolum.deney.metin")
#: Petride de öneriyle deney: "petri plakasını kabine koy … öneri … onay" aynı metinde; "elle girersiniz" sözü kalkar.
PETRI_ONERI = {
    "tr": ("petri plakasını kabine koy", "öneri", "onayla"),
    "en": ("the well plate in the cabin", "suggestion", "approve"),
}
PETRI_ELLE = {"tr": "elle gir", "en": "by hand"}


def _site(dil: str) -> dict[str, str]:
    return ortak.duzlestir(ortak.katalog_yukle("site", dil))


@pytest.fixture
def urun(monkeypatch):
    """Yeni kurulum: iki bayrak da verilmemiş."""
    from pemf_backend.api import ai_router

    monkeypatch.delenv(ai_router.KEDI_AIPRO_SURUS_BAYRAGI, raising=False)
    monkeypatch.delenv(ai_router.ARASTIRMA_AIPRO_BAYRAGI, raising=False)
    return ai_router


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_kedi_AI_Pro_urunde_ACIK_ve_site_neyin_denenmedigini_soyler(urun, dil):
    assert urun._kedi_aipro_surus_acik(), "kedi AI Pro sürüşü üründe kapandı: site onu açık diye anlatamaz"
    k = _site(dil)
    for anahtar in ANLATIMLAR:
        assert re.search(DENENMEDI[dil], k[anahtar]), f"[{dil}] {anahtar}: denenmeyen açıkça yazmıyor: {k[anahtar]!r}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_AI_Pro_sensor_olcumuyle_ayarlanir_DENMEZ(dil):
    bulunan = {a: d for a, d in _site(dil).items() if SENSOR_SOZU[dil].search(d)}
    assert not bulunan, f"[{dil}] AI Pro'yu kamera yönlendirir, sensör ölçümü değil: {bulunan}"


def test_sensor_deseni_ESKI_yanlis_metinleri_yakalar():
    """aparat: desen, düzeltilen metinlerin hepsini görüyor (kapı kör değil)."""
    for eski in (
        "AI Pro — sensörden gelen ölçümlere göre seansı kendi kendine ayarlayan otomatik mod.",
        "AI Pro: ölçümlere göre kendini ayarlayan otomatik seans",
        "Yapay Zekâ Merkezi + AI Pro (sensöre göre otomatik seans)",
    ):
        assert SENSOR_SOZU["tr"].search(eski), eski
    assert SENSOR_SOZU["en"].search("AI Hub + AI Pro (automatic session based on the sensor)")


def test_AI_Pro_yalniz_veteriner_profilinde_ve_yalniz_kedi():
    """Site "yalnız kediler, yalnız Veteriner Hekim profili" diyor → uygulamanın profil tablosu da öyle."""
    kaynak = (KOK / "frontend/ui/src/components/domain/aiProProfiles.ts").read_text(encoding="utf-8")
    assert re.search(r'^\s*veterinarian: \["kedi"\],$', kaynak, re.M)
    assert re.search(r"^\s*pet_owner: \[\],$", kaynak, re.M)
    assert "Yalnız Veteriner Hekim profilinde, yalnız kediler için" in _site("tr")["icerik.sss.aiPro.a"]
    assert "only in the Veterinarian profile, only for cats" in _site("en")["icerik.sss.aiPro.a"]


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_petri_onerisi_yeni_kurulumda_ACIK_ve_site_oyle_soyler(urun, dil):
    assert urun._arastirma_aipro_acik(), "petri AI Pro üründe kapandı: site onu açık diye anlatamaz"
    k = _site(dil)
    for anahtar in PETRI:
        assert all(p in k[anahtar] for p in PETRI_ONERI[dil]), f"[{dil}] {anahtar}: {k[anahtar]!r}"
        assert PETRI_ELLE[dil] not in k[anahtar], f"[{dil}] {anahtar}: {k[anahtar]!r}"

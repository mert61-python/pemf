# Author: mertaygn, cglrgrkn
"""ERİŞİM SÖZLÜĞÜ (2.4.5 · Y839) — modül, parça ve izin kodlarının sunucudaki TEK kaynağı.

Kodlar değişmez; ekrandaki ad değişebilir. Aynı kodlar veri tabanında (`infra/supabase/`) ve arayüzde (`frontend/ui/src/config/moduleCatalog.ts`)
de durur; eşlik `backend/server/tests/test_access_catalog.py`. Hangi rolün hangi izne sahip olduğu BURADA YAZMAZ: yalnız veri tabanındadır."""

from __future__ import annotations

#: Kliniğin satın aldığı paketler (gösterim sırasıyla).
MODULES = (
    "seans",
    "ai-pro-kedi",
    "on-degerlendirme",
    "klinik-goruntu",
    "petri-fantom",
    "bobrek",
    "yara",
    "simulasyon",
)
#: Herkese açık modül: modül ve parça sorulmaz, giriş yapmamış kişi de kullanır.
OPEN_TO_ALL = frozenset({"seans"})

#: Parça (paketin içindeki tek analiz) → modülü. Kod bütün paketlerde tektir. Burada adı geçmeyen modül tek parçadır.
PARTS = {
    "landmark": "on-degerlendirme",
    "disease": "on-degerlendirme",
    "cat_sound": "on-degerlendirme",
    "thermal": "klinik-goruntu",
    "reticulocytes": "klinik-goruntu",
    "cat_organ": "klinik-goruntu",
    "segmentation": "klinik-goruntu",
    "em_petri": "petri-fantom",
    "em_fantom": "petri-fantom",
    "aipro_petri": "petri-fantom",
    "aipro_fantom": "petri-fantom",
    "kidney_ct": "bobrek",
    "histopath": "bobrek",
    "kidney_rna": "bobrek",
    "kidney_disease": "bobrek",
    "cell_scratch": "yara",
}

#: İşlem izinleri → iznin sorulduğu modül (None = izin tek başına sorulur). Okumanın izni YOKTUR: geçmiş, PDF, CSV ve yedek kilitlenmez.
PERMISSIONS = {
    "patient.write": None,
    "record.delete": None,
    "session.start": "seans",
    "aipro.start": "ai-pro-kedi",
    "analysis.run": "on-degerlendirme",
    "simulation.run": "simulasyon",
    "team.manage": None,
}

#: AI Pro uçları tek adrestir; modül ve parça seçilen hedeften çıkar (`ai_pro_target.saglayici_al` adları).
AI_PRO_TARGETS = {
    "kedi": ("ai-pro-kedi", None),
    "petri": ("petri-fantom", "aipro_petri"),
    "fantom": ("petri-fantom", "aipro_fantom"),
}


def ai_pro_target(model: str | None) -> tuple[str | None, str | None]:
    """Hedef modelinin (modül, parça) ikilisi. Tanınmayan ad → (None, None); uç onu kapıdan önce 422 ile
    geri çevirir."""
    return AI_PRO_TARGETS.get((model or "kedi").strip().lower(), (None, None))

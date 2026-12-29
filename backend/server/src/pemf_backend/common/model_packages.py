# -*- coding: utf-8 -*-
"""Bir analizin modeli başlatıcının HANGİ bölümüyle gelir ve o bölüm bu bilgisayarda kurulu mu (2.4.4 GK6c YENİ-C1).

Modeli eksik analizde "ilgili profili kurun; kuruluysa onarın" yazıyordu: hangi bölüm olduğu yazmıyor, onarım da kurulu olmayan bölümü
getirmiyordu. Her bölüm kendi ekranının bütün modellerini taşır (Y791), modelin birden çok bölümü olabilir. Tablo `tools/build/make_model_zip.py`'nin (paketlerin içeriği) aynasıdır, başlatıcının bölüm adları
kendi kataloğundakilerdir. Kapı: backend/server/tests/test_errors_the_user_can_fix_are_named.py"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from pemf_backend.common import translate as ceviri
from pemf_backend.common.package_paths import MODEL_KOD_KLASORU

#: Model klasörü (`ai_hub/<modül>/…`) → onu taşıyan bölümler; boş = çekirdek kurulumla gelir.
MODULE_SECTIONS: dict[str, tuple[str, ...]] = {
    "inference_cat_organ": (),
    "cat_landmark": ("home", "vet"),
    "cat_segmentation": ("home", "vet"),
    "cat_disease": ("home", "vet"),
    "inference_cat_sound": ("home", "vet"),
    "cat_thermal": ("vet",),
    "odak": ("vet", "research"),
    "feline_reticulocytes": ("vet", "research"),
    "inference_petri_dish": ("research",),
    "inference_human_kidney_ct": ("research",),
    "inference_human_kidney_rna": ("research",),
    "inference_renal_histopath_kmc": ("research",),
    "inference_paper_dilek_hoca": ("research",),
}
#: Kod klasörü (`focus`, `inference_scratch_assay`) → model klasörü: ağırlık modülün yanında da aranır.
_DATA_NAME = {code.split("/")[0]: name.split("/")[0] for name, code in MODEL_KOD_KLASORU.items()}


def section_name(section: str, dil: str | None = None) -> str:
    if section == "home":
        return ceviri.t("ai.bolum.evSahibi", dil=dil)
    if section == "vet":
        return ceviri.t("ai.bolum.veteriner", dil=dil)
    return ceviri.t("ai.bolum.arastirma", dil=dil)


def module_of(text: str) -> str | None:
    """Hata metnindeki dosya yolundan modül klasörü; tanınmıyorsa None."""
    for part in re.split(r"[\\/]+", text):
        name = _DATA_NAME.get(part, part)
        if name in MODULE_SECTIONS:
            return name
    return None


def installed_sections() -> set[str]:
    """Başlatıcının kurduğu bölümler (`<kök>/installed_profiles.json`; modeller `<kök>/ai_models`'tadır). Liste yoksa ya da bozuksa boş."""
    models = os.environ.get("PEMF_AI_MODELS_DIR", "").strip()
    if not models:
        return set()
    try:
        listed = json.loads((Path(models).parent / "installed_profiles.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return set()
    return {str(name) for name in listed} if isinstance(listed, list) else set()


def missing_message(module: str | None) -> str:
    """Modeli bulunamayan analizin iletisi. Onarım yalnız kurulu bölümleri yeniler → yalnız modelin bölümü kuruluyken önerilir."""
    if module is None:
        return ceviri.t("ai.hata.modelPaketiYok")
    sections = MODULE_SECTIONS[module]
    if not sections or installed_sections().intersection(sections):
        return ceviri.t("ai.hata.modelPaketiEksik")
    return ceviri.t("ai.hata.modelPaketiBolum", bolum=section_name(sections[0]))

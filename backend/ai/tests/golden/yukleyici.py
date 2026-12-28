# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Tahminci yükleyici — `sys.path`i KİRLETMEDEN.

⚠️ NEDEN importlib: `pemf_ai/` dizinini `sys.path`e eklemek `inference_em_petri` adını
**pakete** çözer (`pemf_ai/inference_em_petri/__init__.py`, `PetriPredictor` YOK). Oysa üretim
yolu — `backend/ai/src/pemf_ai/inference_petri_dish/petri_cv/pipeline.py` — aynı adın **modül dosyasına**
çözülmesine dayanır ve kendi `sys.path` girdisini ekler. Testte `pemf_ai`yi öne almak bu ad
çakışmasını tersine çevirir ve `test_petri_plausibility.py`nin 11 testini kırar (ölçüldü,
2026-08-10). Bu yüzden burada dosyadan BENZERSİZ adla yüklenir; `sys.modules`taki gerçek adlar
hiç dokunulmaz.

AI-2 C6 (2026-10-12): o üretim yolu (v1 `petri_cv`) emekli; hocanın v2'si (`petri_cv_v2`) `PetriPredictor`'ı PAKET yolundan
alır ve `sys.path`e dokunmaz (`backend/ai/tests/test_petri_cv_v2_KAHIN_MAKULLIK_ONNX_AI2_C1.py` yapısal kapısı). Çakışmanın kaynağı
kalktı; bu yükleyicinin `sys.path` temizliği ve `test_ai_golden_values` kapısı yine de korunur (ucuz sigorta).
Y369 (sahip 04-12): hocanın EM doz modelleri (em_fantom / em_petri / em_kedi) SİLİNDİ — EM tahminci yükleyicisi kalktı.
"""

import importlib.util
import sys


def ckd_modulu():
    """CKD paketi `__init__.py`den `predict_one` ihraç eder → normal import yeterli."""
    from pemf_ai.inference_human_kidney_disease import inference_human_kidney_disease as m

    return m


def rna_tahminci():
    """RNA paketi `__init__.py`den `KidneyRnaPredictor` ihraç eder → normal import yeterli."""
    from pemf_ai.inference_human_kidney_rna import KidneyRnaPredictor

    return KidneyRnaPredictor()

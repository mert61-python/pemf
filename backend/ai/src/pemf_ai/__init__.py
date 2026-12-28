# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""
pemf_ai — Unified AI Model Registry
====================================
Tüm inference modülleri bu paket altında toplanmıştır.

Yapı (Y369, sahip 04-12: hocanın EM doz modelleri em_kedi / em_kedi_legacy / em_petri / em_phantom / inference_em_* SİLİNDİ;
AI Pro sürüşü ve canlı E `focus/` modellerinden):
  focus/            → ODAK alan modeli (KNN + yerel alan, CST)
  cat_disease/      → XGBoost hastalık tahmini
  cat_landmark/     → YOLO-pose (FGS)
  cat_segmentation/ → YOLOv8m-seg
  cat_thermal/      → GhostNetV2 binary sınıflandırma
  cat_sound/        → Ses modeli (hazır slot)
  feline_reticulocytes/ → YOLOv8s
  petri_dish/       → YOLO11m-seg

NOT: ONNX model dosyaları exe'ye dahil edilmez.
     Runtime'da pemf_backend.ai.model_downloader üzerinden Hugging Face'den indirilir.
"""

# ── ÇALIŞMA-ANI PİP YASAĞI (denetim 2026-08-28 #10) ──────────────────────────
# pemf_ai altındaki modüllerin çoğu ultralytics import eder; AUTOINSTALL bayrağı ultralytics
# import ANINDA okunduğu için yasak buradan da kurulur. Backend ve AI mikroservis kendi giriş
# noktalarında zaten çağırıyor — bu üçüncü kilit, pemf_ai'yi DOĞRUDAN import eden yolları
# (testler, XAI CLI, scratch ısıtma) kapsar. Idempotent; hiçbir yan etkisi yok.
try:
    from pemf_backend.common.runtime_guards import pip_kurulumunu_yasakla as _pip_yasakla

    _pip_yasakla()
except Exception:  # utils yolu yoksa (izole kullanım) asgari kilit
    import os as _os

    _os.environ.setdefault("YOLO_AUTOINSTALL", "false")
# DIŞARIYA KULLANIM VERİSİ YOK (18K K3 · D3.13) — ultralytics DNS / Analytics / Sentry, albumentations pypi sorgusu; aynı üç kilit yeri.
try:
    from pemf_backend.common.runtime_guards import dis_ag_cagrilarini_kapat as _dis_ag_kapat

    _dis_ag_kapat()
except Exception:
    import os as _os

    _os.environ["YOLO_OFFLINE"] = "true"
    _os.environ["NO_ALBUMENTATIONS_UPDATE"] = "1"

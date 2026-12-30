# -*- coding: utf-8 -*-
"""`test_model_artifact_drift` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

# `tools/python/pins/requirements.txt` içindeki sabit. Değişirse baseline yeniden ölçülmelidir.
BEKLENEN_RUNTIME_SKLEARN = "1.7.2"
# ── BASELINE ────────────────────────────────────────────────────────────────
# `pemf_ai/` altındaki (canlı çıkarım ağacı) her .pkl için serileştirme sürümü.
# "-" = pickle'da `_sklearn_version` alanı yok (ör. XGBoost native booster) → sapma konusu değil.
BASELINE = {
    "cat_disease/XGBoost.pkl": "-",
    "cat_disease/label_encoder.pkl": "1.7.2",
    "cat_disease/scaler_X.pkl": "1.7.2",
    # Y369 (sahip 04-12): em_kedi / inference_em_fantom ölçekleyicileri modellerle SİLİNDİ. inference_em_petri ×3: CI model paketi
    # YC1 1b'de (Y401) EM'siz yeniden üretildi → artık pakette YOK; yalnız eski geliştirici ağaçlarında diskte kalabilir (ürün kodu
    # okumaz). Kayıt durur: diskteyse sürümü bilinen eser sayılır (yeni sürüm uyuşmazlığı kapısı sessiz yanlış kırmızı vermesin).
    "inference_em_petri/scaler_X.pkl": "1.8.0",
    "inference_em_petri/scaler_extra.pkl": "1.8.0",
    "inference_em_petri/scaler_y.pkl": "1.8.0",
    "inference_human_kidney_disease/preprocessor.pkl": "1.8.0",
    "inference_human_kidney_rna/scaler.pkl": "1.8.0",
}

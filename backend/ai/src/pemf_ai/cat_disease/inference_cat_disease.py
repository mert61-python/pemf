#!/usr/bin/env python3
# Author: mertaygn, cglrgrkn
"""
inference_cat_disease.py — Kedi Hastaligi Tahmin (XGBoost ONNX)
================================================================
18 kedi hastaligi siniflandirmasi.
Top-3 tahmin dondurur.

Kullanim:
  # Interaktif mod
  python inference_cat_disease.py

  # Arguman ile
  python inference_cat_disease.py --age 2 --weight 3.0 --hr 155 --temp 40.2 --duration 5 --symptoms 1,3,6,11

  # CSV toplu
  python inference_cat_disease.py --csv input.csv --output results.csv
"""

import argparse
import os

import joblib
import numpy as np
import pandas as pd

# NOT (2026-08-26): 'import onnxruntime' KALDIRILDI — guii surumu pkl+predict_proba ile
# tahmin eder, ort hicbir yerde kullanilmiyordu (olu import) ve onnxruntime'siz ortamda
# (CI test seti) modulu bosuna kilitliyordu (kosu 71c19a8 dersi).

# ============================================================
# CONFIG
# ============================================================
_DIR = os.path.dirname(os.path.abspath(__file__))
# KI G5: modul YANINDAKI agirlik (yalniz kaynaktan kosu — XGBoost.pkl git'te izlenir; donmusta modul yaninda degil) de butunluk
# denetiminden gecer: ozet tutmazsa YUKLENMEZ (ModelButunlukHatasi), ozet yoksa acik uyari. Donmusta davranis degismez.
try:
    from pemf_backend.ai.model_downloader import modul_yani_agirlik as _modul_yani
except Exception:  # utils yolu yoksa (izole kullanim) eski davranis
    def _modul_yani(yerel, _repo):
        return yerel
MODEL_PATH = os.path.join(_DIR, "XGBoost.pkl")
if not os.path.exists(MODEL_PATH):
    try:
        from pemf_backend.ai.model_downloader import download_model_sync
        MODEL_PATH = download_model_sync("ai_hub/cat_disease/XGBoost.pkl")
    except Exception:
        pass
else:
    MODEL_PATH = _modul_yani(MODEL_PATH, "ai_hub/cat_disease/XGBoost.pkl")
# Denetim 2026-08-28 #09: yan dosyalar da /models'e duser (Docker imajinda
# modul yanindaki *.pkl elenir; klinik frozen EXE'de dosya modul yaninda oldugu icin
# ilk kosul tutar ve cozucuye hic girilmez).
try:
    from pemf_backend.ai.model_downloader import yan_dosya_coz as _yan
except Exception:  # utils yolu yoksa (izole kullanim) eski davranis
    def _yan(yerel, _repo):
        return yerel
SCALER_PATH = _yan(os.path.join(_DIR, "scaler_X.pkl"), "ai_hub/cat_disease/scaler_X.pkl")
ENCODER_PATH = _yan(os.path.join(_DIR, "label_encoder.pkl"), "ai_hub/cat_disease/label_encoder.pkl")

SYMPTOM_LIST = [
    "Appetite Loss",       # 1
    "Vomiting",            # 2
    "Diarrhea",            # 3
    "Coughing",            # 4
    "Labored Breathing",   # 5
    "Lameness",            # 6
    "Skin Lesions",        # 7
    "Nasal Discharge",     # 8
    "Eye Discharge",       # 9
    "Lethargy",            # 10
    "Weight Loss",         # 11
    "Sneezing",            # 12
    "Dehydration",         # 13
    "Fever",               # 14
]

# Feature order (must match training)
FEATURE_NAMES = [
    "Age", "Weight", "Heart_Rate", "Body_Temperature", "Duration_days",
    "Appetite_Loss_bin", "Vomiting_bin", "Diarrhea_bin", "Coughing_bin",
    "Labored_Breathing_bin", "Lameness_bin", "Skin_Lesions_bin",
    "Nasal_Discharge_bin", "Eye_Discharge_bin",
    "has_Lethargy", "has_Weight_Loss", "has_Sneezing",
    "has_Dehydration", "has_Fever",
]


# ============================================================
# PREDICTOR
# ============================================================
class CatDiseasePredictor:
    def __init__(self):
        self.scaler = joblib.load(SCALER_PATH)
        self.label_encoder = joblib.load(ENCODER_PATH)
        self.diseases = list(self.label_encoder.classes_)

        self.model = joblib.load(MODEL_PATH)
        self.model.set_params(device='cpu')

        # Warmup
        dummy = np.zeros((1, 19), dtype=np.float32)
        self.model.predict_proba(self.scaler.transform(dummy))

    def _encode(self, age, weight, hr, temp, duration, symptom_indices):
        """Build 19-dim feature vector from raw inputs."""
        features = np.zeros(19, dtype=np.float32)
        features[0] = age
        features[1] = weight
        features[2] = hr
        features[3] = temp
        features[4] = duration

        # Binary symptoms (index 5-13 = 9 binary, 14-18 = 5 extracted)
        symptom_map = {
            1: 5,   # Appetite Loss -> idx 5
            2: 6,   # Vomiting -> idx 6
            3: 7,   # Diarrhea -> idx 7
            4: 8,   # Coughing -> idx 8
            5: 9,   # Labored Breathing -> idx 9
            6: 10,  # Lameness -> idx 10
            7: 11,  # Skin Lesions -> idx 11
            8: 12,  # Nasal Discharge -> idx 12
            9: 13,  # Eye Discharge -> idx 13
            10: 14, # Lethargy -> idx 14
            11: 15, # Weight Loss -> idx 15
            12: 16, # Sneezing -> idx 16
            13: 17, # Dehydration -> idx 17
            14: 18, # Fever -> idx 18
        }
        for s in symptom_indices:
            if s in symptom_map:
                features[symptom_map[s]] = 1.0

        return features.reshape(1, -1)

    def predict(self, age, weight, hr, temp, duration, symptom_indices, top_n=3):
        """Predict disease. Returns list of (disease_name, probability) tuples."""
        X_raw = self._encode(age, weight, hr, temp, duration, symptom_indices)
        X_scaled = self.scaler.transform(X_raw).astype(np.float32)

        probs = self.model.predict_proba(X_scaled)[0]

        top_idx = probs.argsort()[::-1][:top_n]
        results = [(self.diseases[i], float(probs[i])) for i in top_idx]
        return results

    def predict_batch(self, df):
        """Predict from DataFrame. Returns DataFrame with top-3 predictions."""
        X_raw = df[FEATURE_NAMES].values.astype(np.float32)
        X_scaled = self.scaler.transform(X_raw).astype(np.float32)

        all_probs = self.model.predict_proba(X_scaled)

        result_df = df.copy()
        for rank in range(3):
            idx = all_probs.argsort(axis=1)[:, -(rank+1)]
            result_df[f"Pred_{rank+1}"] = [self.diseases[i] for i in idx]
            result_df[f"Prob_{rank+1}"] = [f"{all_probs[row, idx[row]]*100:.1f}%" for row in range(len(idx))]
        return result_df


# ============================================================
# XAI — sunum-katmani (2026-08-26, docs/xai-entegrasyon-plani.md Faz 1.3)
# ============================================================
def xai_top_features(predictor, age, weight, hr, temp, duration, symptom_indices, top_n=7):
    """Tek hasta icin SHAP TreeExplainer top-N ozellik katkisi.

    XGBoost.pkl guii'de ANA model — ek agirlik/GPU gerekmez; TreeExplainer ms
    mertebesindedir (KernelExplainer'a gore ~100x). Tahmin edilen SINIFIN katmani
    raporlanir. TEK-KAYNAK: hem router in-process yolu hem pemf_ai_service /infer/disease
    bu fonksiyonu cagirir (kapi-paritesi dersi — 2026-08-17).

    Doner: {"disease": <top-1 sinif>, "top_features": [{"feature", "attribution"}, ...]}
    (attribution isaretli: pozitif -> bu sinif lehine katki).

    ⚠️ XGBoost'ta YERLESIK TreeSHAP kullanilir (`pred_contribs`), shap.TreeExplainer DEGIL.
    OLCULDU (saha dogrulamasi 2026-08-27): shap 0.49 + xgboost 3.2 UYUMSUZ —
    `shap.TreeExplainer(model)` kurulumda
    `ValueError: could not convert string to float: '[1.25e-4,...]'` ile patliyor
    (xgboost 2+ base_score'u DIZI olarak saklıyor, shap'in XGBTreeModelLoader'i skaler
    bekliyor). Sonuc: cat_disease aciklamasi URETIMDE SESSIZCE olusmuyordu (zarif dusus
    "Aciklama uretilemedi" deyip geciyordu). XGBoost'un kendi C++ TreeSHAP'i AYNI
    matematiktir (exact Tree SHAP), surum-uyumludur ve daha hizlidir.
    Diger agac modelleri (sklearn RF vb.) icin shap.TreeExplainer yolu KORUNUR.
    """
    X_raw = predictor._encode(age, weight, hr, temp, duration, symptom_indices)
    X_scaled = predictor.scaler.transform(X_raw).astype(np.float32)
    probs = predictor.model.predict_proba(X_scaled)[0]
    cls = int(np.argmax(probs))

    booster = getattr(predictor.model, "get_booster", None)
    if callable(booster):
        import xgboost as _xgb

        katki = np.asarray(booster().predict(_xgb.DMatrix(X_scaled), pred_contribs=True))
        # (N, sinif, F+1) cok-sinifli | (N, F+1) ikili — SON kolon taban degeri (bias)
        if katki.ndim == 3:
            attr = katki[0, cls if cls < katki.shape[1] else 0, :-1]
        else:
            attr = katki[0, :-1]
    else:
        import shap

        # Explainer'i predictor uzerinde cache'le (istek basina yeniden kurulmasin).
        expl = getattr(predictor, "_shap_explainer", None)
        if expl is None:
            expl = shap.TreeExplainer(predictor.model)
            try:
                predictor._shap_explainer = expl
            except Exception:
                pass  # cache'lenemezse her cagri yeniden kurar (davranis ayni)

        sv = expl.shap_values(X_scaled)
        sv_arr = np.stack(sv, axis=-1) if isinstance(sv, list) else np.asarray(sv)
        if sv_arr.ndim == 2:
            sv_arr = sv_arr[..., None]                              # (N, F, 1)
        attr = sv_arr[0, :, cls if cls < sv_arr.shape[-1] else 0]   # (F,)

    order = np.argsort(-np.abs(attr))[: int(top_n)]
    return {
        "disease": predictor.diseases[cls],
        "top_features": [
            {"feature": FEATURE_NAMES[int(i)], "attribution": round(float(attr[int(i)]), 4)}
            for i in order
        ],
    }


# ============================================================
# CLI
# ============================================================
def print_symptom_menu():
    print("\n  Semptom listesi:")
    for i, s in enumerate(SYMPTOM_LIST, 1):
        print(f"    {i:2d}. {s}")


def main():
    parser = argparse.ArgumentParser(
        description="Kedi Hastaligi Tahmin — XGBoost (Acc=%92.3)",
        formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--age", type=int, help="Yas (1-15)")
    parser.add_argument("--weight", type=float, help="Kilo (kg)")
    parser.add_argument("--hr", type=int, help="Nabiz (bpm)")
    parser.add_argument("--temp", type=float, help="Ates (°C)")
    parser.add_argument("--duration", type=int, help="Sure (gun)")
    parser.add_argument("--symptoms", type=str, help="Semptom numaralari (virgülle: 1,3,10)")
    parser.add_argument("--csv", type=str, help="Input CSV")
    parser.add_argument("--output", type=str, default="predictions.csv")
    args = parser.parse_args()

    print("=" * 60)
    print("Kedi Hastaligi Tahmin Sistemi")
    print("XGBoost — 18 hastalik, %92.3 accuracy")
    print("=" * 60)

    predictor = CatDiseasePredictor()

    if args.csv:
        # Toplu tahmin
        df = pd.read_csv(args.csv)
        result = predictor.predict_batch(df)
        result.to_csv(args.output, index=False)
        print(f"\nSonuclar: {args.output}")
        print(result[["Pred_1", "Prob_1", "Pred_2", "Prob_2", "Pred_3", "Prob_3"]].head())

    elif args.age is not None:
        # Arguman ile
        sym_idx = [int(x) for x in args.symptoms.split(",")] if args.symptoms else []
        results = predictor.predict(args.age, args.weight, args.hr, args.temp, args.duration, sym_idx)
        print("\nTahmin:")
        for rank, (disease, prob) in enumerate(results, 1):
            bar = "█" * int(prob * 50)
            print(f"  {rank}. {disease:35s} %{prob*100:.1f}  {bar}")

    else:
        # Interaktif mod
        print_symptom_menu()
        print("\n  Interaktif mod (cikmak icin 'q')")
        print("-" * 60)

        while True:
            try:
                print()
                age = input("  Yas (1-15): ").strip()
                if age.lower() in ('q', 'quit', 'exit', ''):
                    break
                age = int(age)

                weight = float(input("  Kilo (kg): ").strip())
                hr = int(input("  Nabiz (bpm): ").strip())
                temp = float(input("  Ates (°C): ").strip())
                duration = int(input("  Sure (gun): ").strip())

                print_symptom_menu()
                sym_str = input("  Semptom numaralari (virgülle, ornek: 1,3,10): ").strip()
                sym_idx = [int(x.strip()) for x in sym_str.split(",") if x.strip()] if sym_str else []

                results = predictor.predict(age, weight, hr, temp, duration, sym_idx)

                print(f"\n  {'='*50}")
                print("  TAHMIN:")
                print(f"  {'='*50}")
                for rank, (disease, prob) in enumerate(results, 1):
                    bar = "█" * int(prob * 40)
                    print(f"  {rank}. {disease:35s} %{prob*100:.1f}  {bar}")

            except KeyboardInterrupt:
                print("\n  Cikis.")
                break
            except Exception as e:
                print(f"  Hata: {e}")


if __name__ == "__main__":
    main()

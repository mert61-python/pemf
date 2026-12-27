#!/usr/bin/env python3
# Author: mertaygn, cglrgrkn
"""inference_human_kidney_disease.py — single-sample (or batch) inference for
the UCI-CKD classifier.

The training pipeline exports several ONNX checkpoints under this directory
together with a fitted preprocessor and the canonical feature-name list:

    CatBoost.onnx           best by bootstrap LogLoss; CatBoost-native ONNX
    ExtraTrees.onnx         best by aggregate CV LogLoss; skl2onnx export
    RandomForest.onnx       sklearn alternative
    LogisticRegression.onnx tiny baseline
    preprocessor.pkl        fitted ColumnTransformer
    feature_names.json      24 input feature names (numeric + categorical)
    best_model.txt          name of the default model

`predict_one(features)` accepts a raw dict whose keys match UCI CKD column
names (age, bp, sg, al, su, rbc, pc, pcc, ba, bgr, bu, sc, sod, pot, hemo,
pcv, wc, rc, htn, dm, cad, appet, pe, ane) and returns a {prob_ckd, label}
dict. Missing values (None / '' / '?' / NaN / '—') are normalised to np.nan and
imputed by the preprocessor — numerics by median, categoricals by most-frequent
class (normal / notpresent / no / good). ⚠️ B5 (2026-09-03): they MUST reach the
preprocessor as np.nan, not None — see `_normalise_record`.

Use `predict_batch(records)` for batched inference; identical contract but
accepts a list of dicts or a pandas DataFrame.
"""
from __future__ import annotations

import json
import pickle
import threading
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterable

import numpy as np
import onnxruntime as ort
import pandas as pd

THIS_DIR = Path(__file__).resolve().parent

# İG-5.30 (D67, 2026-10-28): `xai_top_features` determinizmi KÜRESEL np.random'a dayanır (shap 0.49.1 KernelExplainer'ın seed
# parametresi yok; koalisyon örneklemesi küresel np.random.choice / permutation). Router (`asyncio.to_thread`) ve pemf_ai_service
# istekleri iş parçacıklarında koşar: kilitsiz, bir isteğin seed(0)'ı ötekinin örneklemesini ortadan kesiyor ve get_state /
# set_state sırası karışıyordu — ölçüldü: 50 eşzamanlı çağrı → 50 FARKLI açıklama, hiçbiri tek iş parçacığı sonucuna eşit değil;
# küresel durum geri yüklenmiyor. Kritik bölge (durum al → seed → açıkla → geri yükle) süreç içinde sıralanır; tek çağrının DEĞERİ
# değişmez. Not: bu kilit yalnız CKD↔CKD yarışını kapatır; aynı anda küresel np.random kullanan BAŞKA kod örneklemeyi yine bozabilir.
_SHAP_RNG_KILIDI = threading.Lock()

# UCI CKD column inventory — keep in sync with training/hkd_train_common.py.
NUMERIC = ["age", "bp", "sg", "al", "su",
           "bgr", "bu", "sc", "sod", "pot", "hemo", "pcv", "wc", "rc"]
CATEGORICAL = ["rbc", "pc", "pcc", "ba",
               "htn", "dm", "cad", "appet", "pe", "ane"]
ALL_FEATURES = NUMERIC + CATEGORICAL


# ===========================================================================
# Cached loader
# ===========================================================================
@lru_cache(maxsize=8)
def load_model(model_name: str | None = None):
    """Load preprocessor + ONNX session for `model_name`. If None, falls back
    to `best_model.txt`. Returns a tuple (preprocessor, session, input_name)."""
    if model_name is None:
        try:
            model_name = (THIS_DIR / "best_model.txt").read_text().strip()
        except FileNotFoundError as e:
            raise RuntimeError(
                f"best_model.txt missing at {THIS_DIR}. "
                "Run training/human_kidney_disease/export_onnx.py first."
            ) from e
    # ⚠️ DENETİM 2026-08-28 #09: bu modül ONNX DAHİL hiçbir dosya için `/models` mount'una
    # bakmıyordu (kardeş modüllerde en azından ana model için fallback vardı). Docker imajında
    # modül yanındaki `*.pkl|*.onnx` elendiği için `load_model` FileNotFoundError ile ölüyordu →
    # `/api/ai/disease/kidney` monolit Docker profilinde tamamen ölü. Klinik frozen EXE
    # etkilenmez: dosyalar modülün yanına gömülüdür, ilk koşul tutar.
    try:
        from pemf_backend.ai.model_downloader import yan_dosya_coz as _yan
    except Exception:  # utils yolu yoksa eski davranış

        def _yan(yerel, _repo):
            return str(yerel)

    onnx_path = Path(_yan(THIS_DIR / f"{model_name}.onnx", f"ai_hub/inference_human_kidney_disease/{model_name}.onnx"))
    pre_path = Path(_yan(THIS_DIR / "preprocessor.pkl", "ai_hub/inference_human_kidney_disease/preprocessor.pkl"))
    if not onnx_path.exists():
        raise FileNotFoundError(f"{onnx_path} missing — run export_onnx.py")
    if not pre_path.exists():
        raise FileNotFoundError(f"{pre_path} missing — run export_onnx.py")
    with open(pre_path, "rb") as f:
        pre = pickle.load(f)
    sess = ort.InferenceSession(str(onnx_path),
                                providers=["CPUExecutionProvider"])
    input_name = sess.get_inputs()[0].name
    return pre, sess, input_name


# ===========================================================================
# Public API
# ===========================================================================
def _eksik(v: Any) -> bool:
    """Eksik deger mi: None, float NaN (pandas/CSV/predict_batch yolu) ya da bos/placeholder metin."""
    if v is None:
        return True
    if isinstance(v, float) and v != v:  # float('nan') — isinstance(v, str) DEGIL, ayri ele alinmali
        return True
    return isinstance(v, str) and v.strip() in ("", "?", "NA", "NaN", "nan", "—", "-")


def _normalise_record(rec: dict[str, Any]) -> dict[str, Any]:
    """Lowercase + strip categorical strings; cast numeric to float; eksik degerleri
    (None / '' / '?' / NaN / '—') **np.nan** olarak gecir.

    ⚠️ B5 (denetim 2026-09-03, OLCULDU): eskiden eksik deger `None` olarak geciyordu. Sayisal
    kolonlarda pandas None→NaN yaptigi icin sorun yoktu; ama KATEGORIK (object-dtype) kolonda
    pickled `SimpleImputer(strategy='most_frequent')` `None`'i EKSIK SAYMIYOR (maske `X != X`,
    None == None), `OneHotEncoder(drop='first', handle_unknown='ignore')` ise bilinmeyen degeri
    tum-sifir = DUSURULEN kategori (rbc/pc icin 'abnormal') olarak kodluyordu → hicbir bulgu
    secmemis SAGLIKLI hasta %6 yerine %60 CKD aliyordu. Docstring'in "None is imputed" vaadi
    kategorikler icin YANLISTI. Artik np.nan → preprocessor GERCEKTEN impute eder (en sik sinif:
    normal / notpresent / no / good). Ayni islev `float('nan')` icin de gecerli (predict_batch,
    CSV/_smoke yolu — `str(nan).lower()`='nan' METNI de unknown'a dusuyordu).
    Kilit: backend/server/tests/test_ckd_min_input.py::test_KATEGORIK_EKSIKKEN_impute_edilir_abnormal_SAYILMAZ"""
    out: dict[str, Any] = {}
    for k in ALL_FEATURES:
        v = rec.get(k, None)
        if _eksik(v):
            out[k] = np.nan  # None DEGIL (yukaridaki not)
            continue
        if k in NUMERIC:
            try:
                out[k] = float(v.replace(",", ".")) if isinstance(v, str) else float(v)
            except (TypeError, ValueError):
                out[k] = np.nan
        else:
            s = str(v).strip().lower()
            out[k] = s if s else np.nan
    return out


def _predict_onnx(sess: ort.InferenceSession, input_name: str,
                  Xp: np.ndarray) -> np.ndarray:
    outs = sess.run(None, {input_name: Xp.astype(np.float32)})
    probs = outs[-1]
    # Variant 1: list of {label: prob} dicts (CatBoost ONNX).
    if isinstance(probs, list) and probs and isinstance(probs[0], dict):
        return np.asarray([float(d.get(1, list(d.values())[-1])) for d in probs])
    arr = np.asarray(probs)
    if arr.ndim == 2 and arr.shape[1] == 2:
        return arr[:, 1]
    return arr.flatten()


def predict_one(features: dict[str, Any],
                model_name: str | None = None,
                threshold: float = 0.5) -> dict[str, Any]:
    """Single-patient inference.

    Parameters
    ----------
    features
        Mapping with keys among ALL_FEATURES. Missing keys are imputed by the
        training preprocessor.
    model_name
        ONNX checkpoint stem to use; defaults to best_model.txt.
    threshold
        Probability cut-off for the binary label.

    Returns
    -------
    dict
        {"prob_ckd": float, "label": "ckd"|"notckd", "model": str}
    """
    pre, sess, input_name = load_model(model_name)
    rec = _normalise_record(features)
    df = pd.DataFrame([rec], columns=ALL_FEATURES)
    Xp = pre.transform(df).astype(np.float32)
    prob = float(_predict_onnx(sess, input_name, Xp)[0])
    return {
        "prob_ckd": prob,
        "label": "ckd" if prob >= threshold else "notckd",
        "model": model_name or (THIS_DIR / "best_model.txt").read_text().strip(),
    }


def predict_batch(records: Iterable[dict[str, Any]] | pd.DataFrame,
                  model_name: str | None = None,
                  threshold: float = 0.5) -> pd.DataFrame:
    pre, sess, input_name = load_model(model_name)
    if isinstance(records, pd.DataFrame):
        recs = records[ALL_FEATURES].to_dict(orient="records")
    else:
        recs = list(records)
    df = pd.DataFrame([_normalise_record(r) for r in recs], columns=ALL_FEATURES)
    Xp = pre.transform(df).astype(np.float32)
    probs = _predict_onnx(sess, input_name, Xp)
    out = pd.DataFrame({"prob_ckd": probs})
    out["label"] = np.where(probs >= threshold, "ckd", "notckd")
    return out


def available_models() -> list[str]:
    return sorted(p.stem for p in THIS_DIR.glob("*.onnx"))


# ===========================================================================
# CLI smoke test
# ===========================================================================
# ===========================================================================
# XAI — sunum-katmani (Faz 1.4, 2026-08-26)
# ===========================================================================
def _preprocessor_feature_names(pre) -> list[str]:
    """ColumnTransformer'dan post-transform feature isimlerini cikart."""
    try:
        return list(pre.get_feature_names_out())
    except Exception:
        return [f"f{i}" for i in range(pre.transform(
            pd.DataFrame([{k: (0 if k in NUMERIC else "normal") for k in ALL_FEATURES}],
                          columns=ALL_FEATURES)).shape[1])]


def _aggregate_to_raw(shap_row: np.ndarray, post_names: list[str]) -> dict[str, float]:
    """Post-transform katkilari 24 HAM klinik ozellige topla.

    ColumnTransformer isim formati: numeric 'num__<col>', categorical 'cat__<col>_<val>'.
    """
    raw = {f: 0.0 for f in ALL_FEATURES}
    for name, val in zip(post_names, shap_row):
        if name.startswith("num__"):
            base = name[len("num__"):]
            if base in raw:
                raw[base] += float(val)
        elif name.startswith("cat__"):
            rest = name[len("cat__"):]
            for cand in ALL_FEATURES:
                if rest.startswith(cand + "_") or rest == cand:
                    raw[cand] += float(val)
                    break
        else:  # bilinmeyen format — kaba eslesme
            for cand in ALL_FEATURES:
                if cand in name:
                    raw[cand] += float(val)
                    break
    return raw


def _referans_background(post_names: list[str]) -> np.ndarray:
    """(1, F_post) 'ORTALAMA-HASTA' baseline'i.

    ⚠️ Gelen kodda tek-hasta DEJENERASYONU vardi (EM'dekiyle ayni sinif): background=
    kaydin KENDISI -> f(x)-E[f(bg)]=0 -> tum SHAP ~0. Burada referans egitim-oncesi
    donusum uzayindan turetilir: numeric kolonlar standardize (num__* -> 0.0 = egitim
    ortalamasi), one-hot kolonlar bilgisiz 0.5. Katkilar 'ortalama hastaya gore' okunur;
    deterministik, ek veri dosyasi gerektirmez.
    """
    return np.array([[0.0 if ad.startswith("num__") else 0.5 for ad in post_names]],
                     dtype=np.float32)


# ⚠️ DENETİM 2026-08-28 #04 — KLİNİK-NORMAL REFERANS HASTA.
# `_referans_background` (num=0, one-hot=0.5) sentetik "ortalama hasta"sını model %98,99996
# CKD sanıyor (ÖLÇÜLDÜ). Efficiency gereği açıklanabilecek toplam kütle f(x)−f(bg) = 0,0100'e
# düşüyor: yani POZİTİF bir hastada, yani en kritik yerde, gürültü/sinyal oranı en kötü.
# Aşağıdaki klinik-normal referansla aynı ölçümde bg prob_ckd = 0,0125 → kütle 0,9875 (~100×).
# Katkılar artık "sağlıklı bir referansa göre" okunur. Eğitim veri seti GEREKTİRMEZ
# (dataset/ sevk edilmiyor) ve deterministiktir.
# ⚠️ AI1.X4 (2026-10-11): xai_top_features ARTIK BUNU KULLANMIYOR (aşağıdaki eğitim arka planı) — sağlıklı hasta referansa
# yakın olduğu için açıklama kütlesi ~0,026'ya düşüyordu (ölçüldü, 20/20 notckd). Karşıt-kanıt testleri için duruyor.
NORMAL_REFERANS: dict = {
    # Sayısal: erişkin sağlıklı aralık ortası (UCI-CKD notckd sınıfının tipik değerleri).
    "age": 45, "bp": 80, "sg": 1.020, "al": 0, "su": 0,
    "bgr": 100, "bu": 30, "sc": 1.0, "sod": 140, "pot": 4.5,
    "hemo": 15.0, "pcv": 45, "wc": 8000, "rc": 5.0,
    # Kategorik: normal/yokluk.
    "rbc": "normal", "pc": "normal", "pcc": "notpresent", "ba": "notpresent",
    "htn": "no", "dm": "no", "cad": "no", "appet": "good", "pe": "no", "ane": "no",
}


# ⚠️ AI1.X4 (hoca XAI v3 `xai_kidney_disease_v2.py`, 2026-10) — EĞİTİM ARKA PLANI.
# Tek bir referans hasta, ona benzeyen hastanın açıklamasını sıfırlar (ölçüldü, 40 hasta): gelen kodun arka planı
# hastanın kendisiydi → 40/40 TAM SIFIR; Faz 1 "ortalama hasta"sı CKD hastalarında kütleyi 0,026'ya, klinik-normal
# referans sağlıklı hastalarda kütleyi 0,026'ya düşürüyordu. Arka plan = eğitim verisinin (UCI-CKD, n=400, aynı
# preprocessor) k-means özeti: 30 merkez + küme payları (AĞIRLIKLI — hocanın kodu `shap.common` yoksa payları
# düşürüyordu; shap 0.49.1'de yok). Taban = ağırlıklı eğitim ortalaması (prob_ckd 0,643); ölçüm: CKD kütlesi ort.
# 0,34, sağlıklı 0,62, verimlilik hatası 0. Dosya hocanınkiyle dizi-aynı, kişisel kaynak yolu (`source`) atıldı.
XAI_EGITIM_REFERANSI = THIS_DIR / "xai_train_ref_v2.npz"


def xai_egitim_arka_plani(n_ozellik: int):
    """(merkezler (k, n_ozellik) float32, ağırlıklar (k,) float64). Yoksa / bozuksa AÇIK hata — başka bir referansa
    SESSİZ düşüş YOK (açıklamanın anlamı değişirdi); çağıran router/pemf_ai_service bunu "Açıklama üretilemedi"ye çevirir."""
    if not XAI_EGITIM_REFERANSI.exists():
        raise FileNotFoundError(
            f"CKD açıklama referansı yok ({XAI_EGITIM_REFERANSI.name}) — kurulum eksik; açıklama üretilmedi, analiz etkilenmedi"
        )
    with np.load(XAI_EGITIM_REFERANSI, allow_pickle=False) as d:
        merkez = np.asarray(d["background"], dtype=np.float32)
        agirlik = np.asarray(d["weights"], dtype=np.float64)
    if (
        merkez.ndim != 2
        or merkez.shape[1] != int(n_ozellik)
        or agirlik.shape != (merkez.shape[0],)
        or not (np.isfinite(merkez).all() and np.isfinite(agirlik).all())
        or (agirlik < 0).any()
        or abs(float(agirlik.sum()) - 1.0) > 1e-6
    ):
        raise ValueError(
            f"CKD açıklama referansı bozuk ({XAI_EGITIM_REFERANSI.name}: merkez {merkez.shape}, ağırlık {agirlik.shape}, "
            f"beklenen {n_ozellik} özellik) — dosyayı kurulum paketinden yeniden alın"
        )
    return merkez, agirlik


def xai_arka_plan_verisi(ozellik_adlari):
    """Kernel SHAP arka planı (ağırlıklı DenseData) — TEK kurucu: `xai_top_features` ve `/api/ai/hazirlik` aynı yolu ölçer.

    ⚠️ AII-3.5: `shap.utils._legacy.DenseData` shap'ın ÖZEL API'si (0.49.1'de ağırlık 4. konumsal argüman). shap yükseltmesinde ad ya da
    imza değişirse burada AÇIK hata — hazırlık bunu "eksik" görür (eskiden yalnız npz ölçülüyordu, özellik ölüyken hazırlık "ok" diyordu)."""
    from shap.utils._legacy import DenseData

    merkez, agirlik = xai_egitim_arka_plani(len(ozellik_adlari))
    return DenseData(merkez, list(ozellik_adlari), None, agirlik)


def xai_top_features(features: dict, top_n: int = 7,
                      model_name: str | None = None,
                      n_kernel_samples: int = 8000) -> dict:
    """Tek hasta icin SHAP KernelExplainer top-N klinik ozellik katkisi (ONNX uzerinde).

    PT'siz XAI yolu: KernelExplainer model-agnostik predict-callable sarar (GPU gerekmez).
    Determinizm: koalisyon orneklemesi np.random kullanir -> cagri suresince seed(0),
    sonra GLOBAL DURUM GERI YUKLENIR; bu kritik bolge `_SHAP_RNG_KILIDI` ile sıralanır
    (İG-5.30: eşzamanlı istekte de aynı açıklama). TEK-KAYNAK: router in-process + pemf_ai_service ayni
    fonksiyonu cagirir (kapi-paritesi dersi).

    Doner: {"prob_ckd", "top_features": [{"feature","attribution"}...], "baseline"}.
    """
    import shap

    pre, sess, input_name = load_model(model_name)
    df = pd.DataFrame([_normalise_record(features)], columns=ALL_FEATURES)
    Xp = pre.transform(df).astype(np.float32)

    def _proba(x):
        p = _predict_onnx(sess, input_name, x)
        return np.stack([1 - p, p], axis=1)

    post_names = _preprocessor_feature_names(pre)
    # AI1.X4: arka plan = eğitim verisinin AĞIRLIKLI k-means özeti (ölçüm gerekçesi XAI_EGITIM_REFERANSI'nın üstünde).
    # Eski `_referans_background` ve `NORMAL_REFERANS` karşıt-kanıt testleri için DURUYOR ama artık kullanılmıyor.
    bg = xai_arka_plan_verisi(post_names)

    with _SHAP_RNG_KILIDI:
        _rng_durum = np.random.get_state()
        try:
            np.random.seed(0)
            expl = shap.KernelExplainer(_proba, bg)
            # ⚠️ DENETİM 2026-08-28 #04 — İKİ AYAR DA ZORUNLU, ÖLÇÜLDÜ:
            #
            # (1) `l1_reg=False`. Verilmezse shap 0.49.1 varsayılanı `"num_features(10)"` devreye
            #     girer (`_kernel.py:51`). Dönüşüm sonrası uzay tam 24 kolon olduğu için
            #     24 özelliğin 14'ü TAM SIFIRA zorlanıyordu — ve sıfırlananların arasında `sc`
            #     (KREATİNİN) vardı. Böbrek hastalığı açıklamasında kreatininin katkısı "0.0"
            #     olarak raporlanıyordu; `l1_reg=False` ile aynı hastada `sc = +0.0221`.
            #
            # (2) `nsamples` 60 → 8000. 60 koalisyon, 24 özellikli bir modelde Monte-Carlo
            #     gürültüsünün içinde kalıyordu; `np.random.seed(0)` bunu tekrarlanabilir yapıyor
            #     ama YAKINSAMIŞ yapmıyor — deterministik biçimde yanlış. Ölçüm: yalnız seed'i
            #     değiştirince ilk-5 kümesi TAMAMEN değişiyordu (seed 0/1/2 → ayrık kümeler).
            #     8000'de 6 farklı seed ilk-5'i BİREBİR aynı veriyor: {htn, sg, dm, al, appet}.
            #     Bedel ölçüldü: 0,009 s → 0,175 s/çağrı; AI_TIMEOUT_MS bütçesinde önemsiz.
            sv = expl.shap_values(Xp, nsamples=n_kernel_samples, silent=True, l1_reg=False)
        finally:
            np.random.set_state(_rng_durum)

    # ckd sinifinin katmani: List[(N,F)x2] (eski shap) veya (N,F,2) (yeni shap)
    if isinstance(sv, list):
        sv_ckd = np.asarray(sv[1])
    else:
        sv = np.asarray(sv)
        sv_ckd = sv[..., 1] if sv.ndim == 3 else sv

    raw = _aggregate_to_raw(sv_ckd[0], post_names)
    sirali = sorted(raw.items(), key=lambda kv: -abs(kv[1]))[: int(top_n)]
    return {
        "prob_ckd": float(_predict_onnx(sess, input_name, Xp)[0]),
        "top_features": [{"feature": f, "attribution": round(v, 4)} for f, v in sirali],
        # Tüketiciler hangi referansa göre okuduklarını bilmeli (AI1.X4: eğitim ortalamasına göre; ↑ = CKD lehine).
        "baseline": "egitim_verisi_ozeti",
    }


def _smoke() -> None:
    """Sanity check: pull 5 rows from the cleaned dataset, run inference on
    each available ONNX, compare to the ground truth."""
    DATA = (THIS_DIR.parent.parent
            / "dataset/human_kidney_disease/processed/ckd_clean.csv")
    if not DATA.exists():
        print(f"[skip] {DATA} missing"); return
    df = pd.read_csv(DATA).dropna(subset=["class"]).reset_index(drop=True)
    rng = np.random.default_rng(0)
    idx = rng.choice(len(df), size=5, replace=False)
    print(f"[info] available ONNX models: {available_models()}")
    for model_name in available_models():
        sub = df.iloc[idx].copy()
        out = predict_batch(sub[ALL_FEATURES], model_name=model_name)
        out["true"] = sub["class"].values
        print(f"\n--- {model_name} ---")
        print(out.to_string(index=False))


if __name__ == "__main__":
    print("[demo] Single patient")
    sample = {
        "age": 48, "bp": 80, "sg": 1.020, "al": 1, "su": 0,
        "rbc": "normal", "pc": "normal", "pcc": "notpresent", "ba": "notpresent",
        "bgr": 121, "bu": 36, "sc": 1.2, "sod": None, "pot": None,
        "hemo": 15.4, "pcv": 44, "wc": 7800, "rc": 5.2,
        "htn": "yes", "dm": "yes", "cad": "no",
        "appet": "good", "pe": "no", "ane": "no",
    }
    print(predict_one(sample))
    print("\n[demo] Batch + cross-model smoke test")
    _smoke()

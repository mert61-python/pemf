# pemf_ai_service/ — Bağımsız GPU (CUDA) Inference Mikroservisi

`pemf_ai` inference kodunu **GPU'da** servis eden ayrı bir FastAPI uygulaması. `onnxruntime-CUDA` +
otomatik **CPU fallback**. Çekirdek backend bunu içeriden çağırır (core→GPU çağrıları auth-muaf;
ör. GPU varsa analiz uçları). ⚠️ AI Pro **sürüşü** artık bu servisten gelmez: faz / duty backend içindeki ODAK'tan (`backend/ai/src/pemf_ai/odak/`); `em_fantom` / `em_petri` uçları (CV tespiti; `em_kedi` Y369 ile silindi) yalnız analiz / karşılaştırma içindir. İstemci tarafı: [`../backend/server/src/pemf_backend/ai/ai_client.py`](../../../server/src/pemf_backend/api/README.md).

## Dosyalar
| Dosya | Görev |
|---|---|
| `app.py` | FastAPI `PEMF AI Service (GPU) v0.3.0` — tüm uçlar, upload-boyut + eşzamanlılık DoS middleware, sertleştirilmiş ffmpeg (ses), genel hata yakalayıcı |
| `predictors.py` | Lazy-yükle + thread-safe `REGISTRY` (12 predictor); her birini `pemf_ai` sınıfına ve `MODELS_DIR` altındaki ağırlığına bağlar |
| `gpu.py` | Tek-kaynak GPU algılama: torch-CUDA + **ayrı** onnxruntime-CUDA probe (Blackwell/sm_120 farkında); `torch_device()`/`yolo_device()`/`onnx_providers()`, hepsi cache'li, hata→CPU |
| `requirements-ai.txt` | Kendi bağımlılıkları: `onnxruntime-gpu==1.19.2`, `ultralytics`, `librosa`, `xgboost`, `fastapi`… (torch/torchvision **cu128** burada DEĞİL — ayrı index'ten kurulurdu; Dockerfile Y344 ile emekli) |

## Çalıştırma / dağıtım
- **Docker:** EMEKLİ (Y344, 2026-11-27) — `docker/Dockerfile.ai` + `docker-compose.ai.yml` kaldırıldı (git geçmişinde).
  Elle: `uvicorn pemf_ai_service.app:app --app-dir backend/ai/src --host 0.0.0.0 --port 8100` (depo kökünden).
- Temel imaj `nvidia/cuda:12.8.1-cudnn-runtime-ubuntu22.04`, torch 2.7.1 **cu128**, `--gpus all`,
  ağırlıklar salt-okunur mount: `../assets/models/ai_models:/models` (`PEMF_AI_MODELS_DIR=/models`).

## Uçlar (port 8100)
- Keşif/sağlık: `GET /health`, `/models`, `/infer/models`, `/benchmark`.
- **14 `POST /infer/*`**: `histopath`, `sound`, `kidney_ct`, `segmentation`, `landmark`, `thermal`,
  `cat_organ`, `disease`, `kidney_disease`, `rna`, `reticulocytes`, `em_fantom`, `em_petri` (Y369 / KU2 04-12: `em_kedi` ucu silindi; `em_fantom` / `em_petri` yalnız CV),
  `scratch` (Yara Kapanma — CPN + closure metrikleri; startup'ta warmup, `PEMF_SCRATCH_WARMUP=0` kapatır).
  (`kidney_disease` ve `scratch` uçları `REGISTRY` dışıdır: kidney_disease gömülü ONNX'i `predict_one` ile,
  scratch TEK-KAYNAK `scratch_analiz`'i kendi kilit/cache'iyle çağırır → `predictors.py` 12 predictor + bu 2 uç = 14.)

## ⚠️ Dikkat
- **GPU = RTX 5090 (Blackwell)** → CUDA **12.8 + PyTorch cu128 ŞART**; eski sürüm Docker AI'yı çökertir.
- ⚠️ **GÖMÜLÜ İLE ALAN PARİTESİ ŞART.** `backend/server/src/pemf_backend/ai/ai_client.py` bu servisin JSON'unu **AYNEN**
  geçirir: `backend/server/src/pemf_backend/api/ai_router.py`'ye eklenip buraya eklenmeyen her alan GPU dağıtımında
  **sessizce kaybolur** (hata çıkmaz, alan yoktur). Bu sınıf 2026-08/09'da yedi kez ölçüldü —
  `image_w`/`image_h` (oran kilidi), `pnp_residual_px` ("PnP undefinedpx"), `paneller`, `image_findings` (numaralı bulgular)
  (çok-panelli galeri) ve fantom/petri kök görselinin **kapağı** (burada `_jpg_b64` ile HAM
  mozaik gidiyordu; gömülü yol 1600 px'e indiriyordu).
  Kapılar: `backend/server/tests/test_ai_gomulu_gpu_paritesi.py` · `backend/server/tests/test_ai_panel_yayini.py` ·
  `backend/server/tests/test_xai_kalan_a_grubu.py`. **Yeni alan eklerken İKİ dosyayı da aynı commit'te değiştir.**
- Bu servis opsiyoneldir: tek-EXE backend AI'yı gömülü çalıştırabilir; mikroservis GPU ölçekleme içindir (Docker dağıtımı Y344 ile emekli).

---
İlgili: [pemf_ai/ (model kodu)](../pemf_ai/README.md) · [assets/models/ (ağırlıklar)](../../../../assets/models/ai_models/) · [backend/server/src/pemf_backend/ai/ai_client](../../../server/src/pemf_backend/api/README.md)

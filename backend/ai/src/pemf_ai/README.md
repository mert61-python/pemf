# pemf_ai/ — Teşhis Modeli Kayıt Defteri (inference KODU + gömülü küçük ağırlıklar + test girdileri)

Her teşhis modelinin **inference kodunun** evi. **Küçük** modeller (tabular/ONNX/scaler) buraya gömülüdür;
**büyük** görüntü/YOLO/histopatoloji ağırlıkları burada YOKtur → `/models` mount'undan
([`assets/models/ai_models`](../../../../assets/models/ai_models/)) çözülür. Runtime çözümü
[`backend/server/src/pemf_backend/ai/model_downloader.py`](../../../server/src/pemf_backend/common/README.md) ile **yalnız yerel** (Hugging Face indirme yok).

> ⚠️ **Model adı ≠ paket adı.** Ağırlıkların adı `ai_hub/<modül>/<dosya>` olarak kalır (`assets/models/ai_models/ai_hub/…`, model zipleri,
> `ai_models_sha256.json`): değişseydi kliniklerdeki modeller yeniden inerdi. Kod paketinin adı `pemf_ai`dir (2.4.x'e dek `ai_hub`).

## Bu klasördeki mevcut kılavuzlar
| Dosya | İçerik |
|---|---|
| `CABIN_SETUP_GUIDE.md` | Kabin / ArUco koordinat-kalibrasyon kurulumu — bugün **kedi** AI Pro hattı (petri / fantom için kabin konumu artık **sabit düzlem kalibrasyonundan**, aşağıda `cv_common/`) |
| `PEMF_ArUco_Marker_5X5_50_ID0_10cm_A4.png` (`.pdf` kardeşi `tools/dev/cabin_marker_a4.py` ile üretilir; `*.pdf` gitignore'lu — git'te yalnız `.png` izlenir) | Yazdırılabilir ArUco fiducial (kabin kalibrasyonu) — kenar **10,0 cm** (saha ölçüsü 2026-10-14), `aruco.real_cm` ile AYNI olmak ZORUNDA (yanlış kenar = sessiz ölçek hatası); üretim: `python tools/dev/cabin_marker_a4.py` (2026-09-09 – 10-14 arası üretilen 15 cm sayfa kaldırıldı) |
| `PEMF_AI_Test_Girdileri/00_README_OKU.txt` (dizin git-DIŞI, yalnız yayın makinesinde — `.gitignore`) | Her model için **gerçek test girdisi** + beklenen çıktı haritası (E2E test) |
| `inference_human_kidney_disease/README.md` | CKD (24 klinik özellik) modeli notu |
| `inference_em_phantom/phantom_cv_v3/`, `inference_petri_dish/petri_cv_v2/` | Klasik-CV pipeline paketleri — Çağlar Hoca'nın fantom v3 / petri v2'si (AI-2, 2026-10-12; v1 `phantom_cv` / `petri_cv` emekli) |

## Model alt-klasörleri (her birinde `inference_*.py`)
| Klasör | Model / rol |
|---|---|
| `cat_landmark/` | YOLO-pose FGS ağrı skoru (`compute_fgs`); `face_crop.py` puanın verildiği yüzün önizlemesini keser |
| `cat_segmentation/` | YOLOv8m-seg kedi segmentasyonu |
| `cat_thermal/` | GhostNetV2 ONNX termal ikili sağlık |
| `cat_disease/` | Semptom→hastalık; **`XGBoost.pkl` (53 MB, gömülü)** + encoder/scaler |
| `feline_reticulocytes/` | YOLOv8s hücre sayımı; `cell_boxes.py` kutuları sınıf renginde, yazısız çizer |
| `inference_cat_sound/` | librosa mel + EfficientNet_Lite0 ONNX (10 sınıf) |
| `inference_cat_organ/` | **10-organ 3B lokalizasyon** (3 ONNX `/models`'ten) + `lib/` (pipeline/render/geometry/pose/qr/camera); **veteriner modu AI-Pro** hedef konumu bunu kullanır (`KediSaglayici`); sürüş faz / duty'si ODAK'tan, kedi sürüşü üründe AÇIK (Y764; kapatma bayrağı `PEMF_KEDI_AIPRO_SURUS=0`) |
| `inference_em_phantom/` | Fantom-tümör klasik-CV (`phantom_cv_v3`, tümör tespiti — AI Pro hedefi); hat yalnız CV + koordinat üretir. ⚠️ Hocanın BiLSTM doz modeli (`PhantomPredictor`) **Y369 / KU2 (04-12) ile koddan SİLİNDİ** (D / P / E alanları boş kalır) |
| `inference_petri_dish/` | Petri kuyu tespiti (YOLO11m-seg + `plate_grid` / Hough + ECC; yarı dolu plaka görülen kuyulardan oturtulur) — AI Pro hedefi. (Hocanın BaggingRegressor doz modeli `inference_em_petri` Y369 / KU2 ile **silindi**.) Kabin kamerasında YOLO aday bulamıyorsa kare toplama: `tools/dev/petri_frame_get.py` |
| `inference_human_kidney_ct/` | YOLOv8s ONNX (taş/kist/normal) |
| `inference_human_kidney_disease/` | **Gömülü ONNX zoo** (CatBoost/ExtraTrees/LogReg/RandomForest) + preprocessor — CKD |
| `inference_human_kidney_rna/` | RNA-seq KIRC MLP (`mlp_medium_kirc.onnx` gömülü) + scaler |
| `inference_renal_histopath_kmc/` | Grade 0–4 histopatoloji (ağırlık `/models`'ten) |
| `inference_scratch_assay/` | **Yara Kapanma (Scratch)**: CPN hücre segmentasyonu + TScratch closure metrikleri (872MB PT `/models`'ten; `cell/` paketi ✅ teslim alındı 2026-08-26 — `inference_scratch_assay/cell/`, modül README'sine bakın) |
| `focus/` | **ODAK — AI Pro faz + duty'si** (petri / fantom / kedi): `field.py` (kabin ↔ CST TEK dönüşüm yeri, bobin alanı, duty → tepe akım, zaman domeni doz) · `model.py` (ONNX KNN k = 1 + yerel alan; 5 kip × frekans × çift / tek yönlü; **kalibrasyon başına set** — kurulumdaki kalibrasyonun seti varsa `data/kal_<kimlik>/` (2.4.2: `backend/ai/src/pemf_ai/focus/data/kal_e6b7e5775c1ce306/`, TA2 V13 kazancı), yoksa düz `data/model_*` (önceki kalibrasyon); eşleşmeyen kalibrasyon `modelEski` → SÜRMEZ) · `recommend.py` (plan + fizik denetimi + kuyu haritası) · `well_e.py` (kuyu sıvısı içindeki E). Alan tablosu + modeller **veteriner / araştırma model paketlerinde** (açık depoda yok); kalibrasyon veri kökünde, tezgâhta MLX ile ölçülür. Fizik denetimi karar vermez, denetler: doz sapması > %10, kalibrasyon yok / eski, hedef kabin dışı → SÜRMEZ |
| `cv_common/` | Ortak görüntü katmanı: `fixed_plane.py` (**ArUco'suz sabit düzlem kalibrasyonu** — üst kapakta sabit kamera, iki konumlu ortak çözüm, piksel → kabin mm), `coord_transform.py` / `cabin_config.py` (ArUco yolu, kedi hattı), `pemf_gate.py` (sürüş kapısı nedenleri), `image_findings.py` (sonuç görüntüsünün numaralı bulgu listesi: yazısız görüntü + kutu / merkez), `mask_outline.py` (segmentasyon maskesi → fotoğraf üstünde tek renk sınır çizgisi), kamera iç parametreleri `calibration/` |
| `loading_gc.py` (tek dosya) | Ağır model yüklenirken Python bellek temizliğinin sunucuyu (ACİL DURDUR yanıtı dahil) duraklatmasını önler |
| `model_thread.py` (tek dosya) | Ağır torch modelinin kendi iş parçacığı: yükleme, analiz ve bırakma orada koşar; torch belleği ancak onu ayıran iş parçacığına geri verdirir (yara modeli bırakılınca 3,5 GB → 0,7 GB, eskiden 2,9) |

## Gömme deseni
- **Gömülü** (kaynakta): küçük tabular/ONNX (kidney_disease, kidney_rna, cat_disease XGBoost) + tüm `scaler_*.pkl`.
- **Mount'tan** (`/models`): büyük görüntü/YOLO/histopatoloji/ses ağırlıkları.

## Sistemdeki yeri
- Backend içi: [`backend/server/src/pemf_backend/api/ai_router.py`](../../../server/src/pemf_backend/api/README.md) bu sınıfları lazy yükler (tek-EXE, offline).
- Ayrı GPU: [`../pemf_ai_service/`](../pemf_ai_service/README.md) aynı `pemf_ai.*` kodunu import edip CUDA'da servis eder.

---
İlgili: [pemf_ai_service/ (GPU)](../pemf_ai_service/README.md) · [assets/models/ (ağırlıklar)](../../../../assets/models/ai_models/) · [recommendation/ (öneri katmanı)](recommendation/README.md)

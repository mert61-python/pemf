# Author: mertaygn, cglrgrkn
"""make_model_zip.py — Profil model paketlerini (`home/vet/research.zip`) üretir.

NEDEN VAR (2026-08-10). Bu paketler daha önce ELLE üretiliyordu; içerikleri hiçbir yerde
yazılı değildi. `inference_cat_organ` modellerinin `home.zip` içinde olduğu ancak yayındaki
zip'in merkezî dizini uzaktan okunarak keşfedildi ve "Veteriner profili Ev Sahibi'ne
bağımlı" hatasının kaynağı buydu. İçerik artık KODDA tek-kaynak.

ÇEKİRDEK MODEL KURALI. `inference_cat_organ` (AI Pro organ lokalizasyonu) ÇEKİRDEĞE alındı
(`make_base_zip.py::CORE_MODELS` → deps katmanı → frozen bundle). Bu yüzden profil
paketlerinde YER ALMAZ — aksi hâlde ev sahibi kullanıcı aynı ~209 MB'ı İKİ KEZ indirir.
Çözüm sırası dosya-başınadır (`backend/server/src/pemf_backend/ai/model_downloader.find_installed_model`), yani paketten
çıkarmak hiçbir profilde özelliği bozmaz; bkz. `backend/ai/tests/test_cekirdek_model_cozumu.py`.

Kullanım:  python tools/build/make_model_zip.py [home|vet|research] ...
           (argümansız → hepsi)
"""

from __future__ import annotations

import hashlib
import os
import sys
import zipfile
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
KAYNAK = KOK / "assets" / "models" / "ai_models"
# ⚠️ DENETİM 2026-08-17 (`make_base_zip.py` ile AYNI gerekçe ve AYNI değişken adı): çıktı dizini
# SABİTTİ, bu yüzden bu betiği test etmek GERÇEK yayın varlığını ezerdi — 318 MB'lık
# `assets/release/home.zip`, manifest'te `client-app-v1.9.11` etiketine PİNLİ. Ezilen/sha'sı
# değişen dosyada `make_manifest.py` URL'yi YENİ etikete taşır, ama BUILD.md yükleme listesinde
# `home.zip` YOK → "Ev Sahibi" profilinde deterministik 404.
# `PEMF_PKG_OUT` ile testler tmp'ye yazar, yayın dosyalarına HİÇ dokunmaz.
# ⚠️ VARSAYILAN DAVRANIŞ DEĞİŞMEDİ: env yoksa bugünkü dizin (boş string de varsayılana düşer).
# ⚠️ `mkdir` BİLEREK `zip_yaz` İÇİNDE kalıyor; `make_base_zip.py`nin modül-seviyesi `makedirs`i
# KOPYALANMAZ — `backend/ai/tests/test_cekirdek_model_cozumu.py` bu modülü düz import ediyor ve import'un
# dosya sistemi yan etkisi OLMAMALI.
CIKTI = Path(os.environ.get("PEMF_PKG_OUT") or (KOK / "assets" / "release"))

# Deterministik zip: aynı girdi → aynı sha256. make_base_zip.py ile AYNI sabit.
SABIT_TARIH = (1980, 1, 1, 0, 0, 0)

# ⚠️ ÇEKİRDEKTE olan modeller — hiçbir profil paketine GİRMEZ (bkz. modül docstring'i).
CEKIRDEK_HARIC = ("ai_hub/inference_cat_organ/",)

# Profil → paket içeriği. Yollar `assets/models/ai_models` köküne GÖRELİ ve zip içinde
# `ai_models/<yol>` olarak yer alır (launcher `install_root/ai_models` altına açar;
# bkz. launcher/core/src/install.rs::models_dir).
#: R1d (istem 120 · Y529-1): kalibrasyon başına ODAK model seti — `veri/kal_<kalibrasyon kimliği>/` (ad kuralı `pemf_ai.odak.model.SET_ONEKI`
#: + `model_koku`); vet ve research paketlerinde düz setin YANINDA (aynı yola aynı bayt — profiller bağımsız kurulabilir).
ODAK_R1D_KALIBRASYONU = "e6b7e5775c1ce306"
_ODAK_R1D_SETI = tuple(
    f"ai_hub/odak/veri/kal_{ODAK_R1D_KALIBRASYONU}/model_{kip}{yon}{frek}.onnx"
    for yon in ("", "_tek")
    for frek in ("", "_76Hz", "_107Hz", "_147Hz")
    for kip in ("TUM_PETRI", "KUYUCUK", "FANTOM", "KEDI_TV", "KEDI_ORGAN")
)

PROFILLER: dict[str, tuple[str, ...]] = {
    # 2026-08-10 öncesi yayındaki home.zip 11 dosyaydı; 3 cat_organ ONNX'i ÇEKİRDEĞE taşındı.
    # 2026-08-26 (XAI Faz 2): EfficientNet_Lite0.pt eklendi — ses Grad-CAM ısı haritası
    # PT ikizi ister (Faz-0 karar #2: klinik makinelerde de; download_model_sync YEREL çözer).
    "home": (
        "ai_hub/cat_landmark/thresholds_calibrated.json",
        "ai_hub/cat_landmark/yolo26m-pose.onnx",
        "ai_hub/cat_segmentation/yolov8m-seg.onnx",
        "ai_hub/inference_cat_sound/EfficientNet_Lite0.onnx",
        "ai_hub/inference_cat_sound/EfficientNet_Lite0.pt",
        "ai_hub/cat_disease/label_encoder.pkl",
        "ai_hub/cat_disease/scaler_X.pkl",
        "ai_hub/cat_disease/XGBoost.onnx",
        "ai_hub/cat_disease/XGBoost.pkl",
    ),
    # 2026-08-26: vet/research listeleri YAYINDAKİ zip merkez-dizinlerinden keşfedilip koda
    # alındı (home ile AYNI gerekçe — içerik elle/yazısızdı, v1.8.0'a pinliydi) + XAI PT
    # ikizleri eklendi. Sıra ve mevcut girdiler BİREBİR korunmuştur.
    "vet": (
        # Y369 (sahip 01-12 / 04-12): hocanın EM doz modelleri (em_kedi, em_kedi_legacy) ÇIKARILDI — ürün kodu okumuyor; sahaya
        # bir SONRAKİ model paketiyle (EM'siz uygulama ÖNCE, EM'siz paket SONRA). Diskteki kopyalar → aşağıdaki PAKET_DISI (Y369).
        "ai_hub/cat_thermal/GhostNetV2.onnx",
        # XAI Faz 2: termal Grad-CAM PT ikizi. (xai_ref_stats.npz'ler BİLEREK YOK:
        # modül dizinlerinde commit'li → app katmanıyla/EXE-gömülü giderler.)
        "ai_hub/cat_thermal/GhostNetV2.pt",
        # Y282 · ODK (istem 45, 12 Kasım 2026): ODAK alan tablosu + KNN modelleri (CST'den türetilmiş) AÇIK DEPODA YOK — AI model
        # katmanında. AI Pro önerisi / onayı bunlarla (vet: kedi · research: petri / fantom); yoksa ODAK `modelYok` der (sürmez).
        # İki pakette de: profiller bağımsız kurulabilir; aynı yola aynı bayt açılır.
        "ai_hub/odak/veri/alan_tablosu.npz",
        "ai_hub/odak/veri/e_tablosu.npz",
        # FT1 (istem 92 · Y418, sahip 04-12): frekans başına CST alan tabloları (100 Hz tablosu + CST frekans farkı) — yoksa ODAK
        # 100 Hz tablo × RL akım oranıyla sürer (bugünkü davranış); aynı yola aynı bayt (iki pakette de).
        "ai_hub/odak/veri/alan_tablosu_f76.npz",
        "ai_hub/odak/veri/alan_tablosu_f107.npz",
        "ai_hub/odak/veri/alan_tablosu_f147.npz",
        "ai_hub/odak/veri/model_TUM_PETRI.onnx",
        "ai_hub/odak/veri/model_KUYUCUK.onnx",
        "ai_hub/odak/veri/model_FANTOM.onnx",
        "ai_hub/odak/veri/model_KEDI_TV.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN.onnx",
        # ODK8 (sahip 13-11): 76 / 107 / 147 Hz modelleri (100 Hz yukarıda)
        "ai_hub/odak/veri/model_TUM_PETRI_76Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_76Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_76Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_76Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_76Hz.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_107Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_107Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_107Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_107Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_107Hz.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_147Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_147Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_147Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_147Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_147Hz.onnx",
        # TY2 (istem 85 · Y384): TEK YÖNLÜ sürüş kipi modelleri (kip maskesi 0x7F; 100 / 76 / 107 / 147 Hz) — tek yönlü kip seçiliyken ODAK
        # yalnız bunlarla plan yapar; yoksa modelYok engeli (çift yönlü modele DÜŞMEZ).
        "ai_hub/odak/veri/model_TUM_PETRI_tek.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_tek.onnx",
        "ai_hub/odak/veri/model_FANTOM_tek.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_tek.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_tek.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_tek_147Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_tek_147Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_tek_147Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_tek_147Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_tek_147Hz.onnx",
        # R1d (istem 120 · Y529-1, 2.4.2): TA2 V13 alan kalibrasyonuyla yeniden eğitilmiş ODAK SETİ (aynı 40 model) — düz set önceki
        # kalibrasyonun (5a248f7d), KK1 paketi uygulanmamış makine onunla sürer; kurulumun kalibrasyonuna göre seçim `pemf_ai.odak.model`
        *_ODAK_R1D_SETI,
    ),
    "research": (
        "ai_hub/inference_renal_histopath_kmc/v22_kmc_classictrio_kmc.onnx",
        # ⚠️ RENAL PT (v22_...pt ~858MB) BILEREK LISTEDE DEGIL (2026-08-26, OLCULDU):
        # GitHub release asset siniri 2 GiB (2147483648 B) — PT'li research.zip 2.51GB
        # HTTP 422 'size must be less than 2147483648' ile REDDEDILDI. PT assets/models
        # tek-kaynaginda durur: GPU mikroservis (/models mount) renal XAI'yi CALISTIRIR;
        # klinik tek-EXE'de PT yoksa zarif 'Aciklama uretilemedi' dususu. Sahaya inis
        # LAUNCHER COKLU-MODEL-ZIP destegi (research'u bolme) isine bagli — plan notu.
        # ⚠️ SCRATCH PT (ginoro ~872MB) da ayni sebeple ana listede DEGIL.
        # FAZ 4.5 COZUMU (2026-08-26): iki buyuk PT artik `PARCALAR['research-2']`
        # ile AYRI zip'te gider (launcher 1.9.39 model_parts destegi); eski
        # launcher'larda davranis degismez (PT'siz research, zarif dusus).
        # Y369 (sahip 01-12 / 04-12): hocanın EM doz modelleri (inference_em_petri, em_petri, em_phantom, inference_em_fantom)
        # ÇIKARILDI — ürün kodu okumuyor; sahaya bir SONRAKİ model paketiyle. Diskteki kopyalar → aşağıdaki PAKET_DISI (Y369).
        "ai_hub/inference_human_kidney_ct/yolov8s.onnx",
        # ai_hub/petri_dish/yolo11m-seg.onnx ÇIKARILDI — sahip 28-11 (istem 61 DK [SAHİBE] a): alttaki inference_petri_dish
        # ikiziyle BAYT BAYT aynı (~85,5 MB); kod yalnız ikizi okur → PAKET_DISI.
        "ai_hub/inference_petri_dish/yolo11m-seg.onnx",
        "ai_hub/feline_reticulocytes/yolov8s.onnx",
        # XAI Faz 2 kuyruğu: EigenCAM PT ikizleri (CT — Faz-0 #4 AGPL onaylı; feline).
        # (xai_ref_stats.npz'ler app katmanında — bkz. vet notu.)
        "ai_hub/inference_human_kidney_ct/yolov8s.pt",
        "ai_hub/feline_reticulocytes/yolov8s.pt",
        # ⚠️ D4.27 (B-9.9): böbrek-RNA gen-katkısı açıklamasının (Integrated Gradients) PT ikizi (~1,2 MB). HİÇBİR pakette
        # yoktu: app katmanı spec'in pemf_ai süzgecinde .pt ALMAZ, `_internal/ai_models` katmanlı pakette HARİÇ → launcher
        # kurulumunda `explain=1` RNA analizi "Açıklama üretilemedi" ile düşüyordu (sahadaki 1.9.50'de canlı). RNA ucu
        # `require_research` → yeri araştırma profili (ONNX çıkarımı app katmanında, açıklama araştırmayla). Yayınlanınca
        # bu ağırlığın da makine dışı ilk yedeği olur (restore_assets research.zip'ten geri getirir).
        "ai_hub/inference_human_kidney_rna/mlp_medium_kirc.pt",
        # Y282 · ODK (istem 45, 12 Kasım 2026): ODAK alan tablosu + KNN modelleri (CST'den türetilmiş) AÇIK DEPODA YOK — AI model
        # katmanında. AI Pro önerisi / onayı bunlarla (vet: kedi · research: petri / fantom); yoksa ODAK `modelYok` der (sürmez).
        # İki pakette de: profiller bağımsız kurulabilir; aynı yola aynı bayt açılır.
        "ai_hub/odak/veri/alan_tablosu.npz",
        "ai_hub/odak/veri/e_tablosu.npz",
        # FT1 (istem 92 · Y418, sahip 04-12): frekans başına CST alan tabloları (100 Hz tablosu + CST frekans farkı) — yoksa ODAK
        # 100 Hz tablo × RL akım oranıyla sürer (bugünkü davranış); aynı yola aynı bayt (iki pakette de).
        "ai_hub/odak/veri/alan_tablosu_f76.npz",
        "ai_hub/odak/veri/alan_tablosu_f107.npz",
        "ai_hub/odak/veri/alan_tablosu_f147.npz",
        "ai_hub/odak/veri/model_TUM_PETRI.onnx",
        "ai_hub/odak/veri/model_KUYUCUK.onnx",
        "ai_hub/odak/veri/model_FANTOM.onnx",
        "ai_hub/odak/veri/model_KEDI_TV.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN.onnx",
        # ODK8 (sahip 13-11): 76 / 107 / 147 Hz modelleri (100 Hz yukarıda)
        "ai_hub/odak/veri/model_TUM_PETRI_76Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_76Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_76Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_76Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_76Hz.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_107Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_107Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_107Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_107Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_107Hz.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_147Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_147Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_147Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_147Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_147Hz.onnx",
        # TY2 (istem 85 · Y384): TEK YÖNLÜ sürüş kipi modelleri (kip maskesi 0x7F; 100 / 76 / 107 / 147 Hz) — tek yönlü kip seçiliyken ODAK
        # yalnız bunlarla plan yapar; yoksa modelYok engeli (çift yönlü modele DÜŞMEZ).
        "ai_hub/odak/veri/model_TUM_PETRI_tek.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_tek.onnx",
        "ai_hub/odak/veri/model_FANTOM_tek.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_tek.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_tek.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_tek_76Hz.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_tek_107Hz.onnx",
        "ai_hub/odak/veri/model_TUM_PETRI_tek_147Hz.onnx",
        "ai_hub/odak/veri/model_KUYUCUK_tek_147Hz.onnx",
        "ai_hub/odak/veri/model_FANTOM_tek_147Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_TV_tek_147Hz.onnx",
        "ai_hub/odak/veri/model_KEDI_ORGAN_tek_147Hz.onnx",
        # R1d (istem 120 · Y529-1, 2.4.2): TA2 V13 alan kalibrasyonuyla yeniden eğitilmiş ODAK SETİ (aynı 40 model) — düz set önceki
        # kalibrasyonun (5a248f7d), KK1 paketi uygulanmamış makine onunla sürer; kurulumun kalibrasyonuna göre seçim `pemf_ai.odak.model`
        *_ODAK_R1D_SETI,
    ),
}


# ── FAZ 4.5 (2026-08-26, docs/scratch-entegrasyon-plani.md): PROFIL EK PARCALARI ─────
# GitHub release asset siniri 2 GiB (OLCULDU: HTTP 422 'size must be less than
# 2147483648'). research'un iki buyuk PT'si (renal 858MB + scratch CPN 872MB) ana
# zip'e SIGMAZ → ayri parca zip'i. Manifest'te OPSIYONEL `model_parts` alaninda
# gider (launcher 1.9.39): eski launcher'lar alani gormez → bugunku davranislari
# (PT'siz research, zarif dusus) bit degismeden surer; yeni launcher ana zip'ten
# SONRA parcalari da indirir/acar. Ad sozlesmesi: `<profil>-<n>.zip` (n>=2).
PARCALAR: dict[str, tuple[str, ...]] = {
    "research-2": (
        "ai_hub/inference_renal_histopath_kmc/v22_kmc_classictrio_kmc.pt",
        "ai_hub/inference_paper_dilek_hoca/ginoro_CpnResNeXt101UNet-fbe875f1a3e5ce2c.pt",
    ),
}

# ── BİLİNÇLİ PAKET DIŞI (sahip 28-11 · istem 61 DK [SAHİBE] a / b — "önerdiğinle devam") ──────────────────────────
# `assets/models/ai_models`'ta DURAN (arşiv / kaynak) ama HİÇBİR profil paketine girmeyen ağırlıklar:
# yol → (bu yolu taşıyan SON paketin profili, gerekçe). Eski kurulumun diskinde kalmış modül dizininden profil çıkarımı
# için launcher `install.rs::PROFIL_MODULLERI` bu modülleri KORUR (`launcher/tests/test_profil_modul_haritasi.py`). Yeni pakette
# olmadıkları için kurulu istemcide DK yetim temizliği (`model_listesi::yetimleri_sil`) bir sonraki model
# güncellemesinde siler. Kapılar: D427 (her ağırlık bir pakete düşer — bunlar gerekçeli hariç) ·
# `backend/ai/tests/test_DK_paket_disi_ARSIV_ve_IKIZ_modeller.py` (pakette YOK · arşiv kaydında VAR · ürün kodu OKUMAZ · ikizi pakette ve
# bayt aynı).
# Y369 (sahip 01-12 / 04-12): hocanın EM doz modelleri projeden SİLİNİR (ARŞİVSİZ). Kod + paket tarifi KU2'de çıktı; diskteki
# kopyalar (`assets/models`, CI model paketi) KU2b'de / CI paketi EM'siz yeniden üretilince kalkar — o güne dek D427 kapısı onları
# "pakete düşmeyen ağırlık" saymasın diye burada GEREKÇELİ durur; dosyalar kalkınca bu blok ve manifest satırları da silinir.
_Y369 = "Y369: hoca EM doz modeli SILINDI (sahip 04-12) — urun kodu okumuyor; KU2b'de diskten kalkar"
_Y369_VET = (
    "ai_hub/em_kedi/BiLSTM_XXL_Raw.onnx",
    "ai_hub/em_kedi/scaler_X.pkl",
    "ai_hub/em_kedi/scaler_extra.pkl",
    "ai_hub/em_kedi/scaler_y.pkl",
    "ai_hub/em_kedi_legacy/ResNet_kedi_v2.onnx",
    "ai_hub/em_kedi_legacy/scaler_X_kedi_v2.pkl",
    "ai_hub/em_kedi_legacy/scaler_extra_kedi.pkl",
    "ai_hub/em_kedi_legacy/scaler_y_kedi_v2.pkl",
)
_Y369_RESEARCH = (
    "ai_hub/em_petri/PetriNet_v3.onnx",
    "ai_hub/em_petri/scaler_D_petri_v3.pkl",
    "ai_hub/em_petri/scaler_E_petri_v3.pkl",
    "ai_hub/em_petri/scaler_X_petri_v3.pkl",
    "ai_hub/em_petri/scaler_extra_petri_v3.pkl",
    "ai_hub/em_phantom/PhantomNet_v3.onnx",
    "ai_hub/em_phantom/scaler_D_phantom_v3.pkl",
    "ai_hub/em_phantom/scaler_E_phantom_v3.pkl",
    "ai_hub/em_phantom/scaler_X_phantom_v3.pkl",
    "ai_hub/em_phantom/scaler_extra_phantom_v3.pkl",
    "ai_hub/inference_em_fantom/BiLSTM_XXL_Raw.onnx",
    "ai_hub/inference_em_fantom/scaler_X.pkl",
    "ai_hub/inference_em_fantom/scaler_extra.pkl",
    "ai_hub/inference_em_fantom/scaler_y.pkl",
    "ai_hub/inference_em_petri/BaggingRegressor.onnx",
    "ai_hub/inference_em_petri/scaler_X.pkl",
    "ai_hub/inference_em_petri/scaler_extra.pkl",
    "ai_hub/inference_em_petri/scaler_y.pkl",
)
PAKET_DISI: dict[str, tuple[str, str]] = {
    "ai_hub/petri_dish/yolo11m-seg.onnx": (
        "research",
        "IKIZ: ai_hub/inference_petri_dish/yolo11m-seg.onnx ile bayt bayt ayni; kod yalniz ikizi okur",
    ),
    **{yol: ("vet", _Y369) for yol in _Y369_VET},
    **{yol: ("research", _Y369) for yol in _Y369_RESEARCH},
}
#: PAKET_DISI ikizleri: paket dışı yol → paketteki BAYT AYNI ikizi (kapı manifest sha'larını karşılaştırır).
PAKET_DISI_IKIZ: dict[str, str] = {
    "ai_hub/petri_dish/yolo11m-seg.onnx": "ai_hub/inference_petri_dish/yolo11m-seg.onnx",
}

# GitHub tek-asset ust siniri — bir paket bunu asarsa hata YAYIN ANINDA (422) degil
# URETIM ANINDA patlar (olculen tuzagi one cek; zip_yaz icinde denetlenir).
GITHUB_ASSET_SINIRI = 2_147_483_648


def dosyalari_topla(profil: str, tablo: dict[str, tuple[str, ...]] = PROFILLER) -> list[tuple[Path, str]]:
    ciftler: list[tuple[Path, str]] = []
    for rel in tablo[profil]:
        if rel.startswith(CEKIRDEK_HARIC):
            raise SystemExit(
                f"[HATA] '{rel}' CEKIRDEKTE — profil paketine konulamaz (cift indirme). "
                "Cekirdek modeller make_base_zip.py::CORE_MODELS ile paketlenir."
            )
        if rel in PAKET_DISI:
            raise SystemExit(
                f"[HATA] '{rel}' BILINCLI PAKET DISI ({PAKET_DISI[rel][1]}) — profil paketine konulamaz "
                "(once PAKET_DISI kaydini kaldir; sahip karari 28-11)."
            )
        src = KAYNAK / rel
        if not src.is_file():
            raise SystemExit(f"[HATA] kaynak yok: {src}")
        ciftler.append((src, f"ai_models/{rel}"))
    return ciftler


def zip_yaz(profil: str, tablo: dict[str, tuple[str, ...]] = PROFILLER) -> Path:
    ciftler = dosyalari_topla(profil, tablo)
    CIKTI.mkdir(parents=True, exist_ok=True)
    hedef = CIKTI / f"{profil}.zip"
    # ⚠️ ATOMİK YAZIM (DENETİM 2026-08-17; `make_base_zip.py::_yaz` ile AYNI desen). Hedef eskiden
    # DOĞRUDAN 'w' ile açılıp KIRPILIYORDU: yazım ortasında bir hata olursa (okunamayan kaynak,
    # disk dolması, Ctrl-C) `zipfile`ın `__exit__`i merkezi dizini YAZDIĞI için diskte "GEÇERLİ
    # ama EKSİK" bir `home.zip` kalıyordu — ölçüldü: 3 girdi yerine 1, `testzip()` yine None.
    # `make_manifest.py` `home.zip` için bütünlük kontrolü YAPMAZ, sha'yı MÜHÜRLER ve EXIT=0 verir.
    # ⚠️ '.tmp' UZANTISI BİLEREK: `make_manifest.py` SABİT ad tablosu kullanır ve
    # `gh release upload ... *.zip` joker'i bu adı GÖRMEZ. '.new.zip' gibi bir ad yarım dosyayı
    # yayına sokabilirdi (testle kilitli).
    gecici = str(hedef) + ".tmp"
    try:
        with open(gecici, "wb") as cikis:
            # ⚠️ BAYT BİÇİMİ AYNEN KORUNUYOR: `writestr` + `PROFILLER` BEYAN SIRASI (sorted DEĞİL)
            # + SABIT_TARIH + ZIP_STORED. Ölçüldü: `z.open(..., force_zip64=True)` akış yolu girdi
            # başına +20 bayt (zip64 ek alanı) ekliyor ve `sorted()` sırayı değiştiriyor; ikisi de
            # sha'yı kaydırır → `make_manifest` URL'yi home.zip'in YÜKLENMEDİĞİ etikete taşır → 404.
            # Bu yüzden `make_base_zip._yaz` ORTAK YARDIMCI YAPILMADI (o `sorted` + `force_zip64`
            # kullanıyor); iki paketleyici bilerek bağımsız kaldı.
            # ⚠️ Dosya nesnesine yazmak baytları DEĞİŞTİRMEZ (ölçüldü: aynı sha) — akış SEEK
            # EDİLEBİLİR olduğu için veri-tanımlayıcı biti yazılmıyor.
            with zipfile.ZipFile(cikis, "w", zipfile.ZIP_STORED, allowZip64=True) as z:
                for src, arc in ciftler:
                    zi = zipfile.ZipInfo(arc, date_time=SABIT_TARIH)
                    zi.compress_type = zipfile.ZIP_STORED
                    zi.external_attr = 0o644 << 16
                    with open(src, "rb") as fh:
                        z.writestr(zi, fh.read())
            cikis.flush()
            os.fsync(cikis.fileno())  # elektrik kesintisinde rename'den ONCE veri diskte olsun
        # FAZ 4.5 BEKCISI: 2 GiB'i asan paket yayina HIC cikmasin (research+PT'de
        # HTTP 422 OLCULDU) — hata uretim aninda, gecici dosya silinerek verilir.
        boyut = os.path.getsize(gecici)
        if boyut >= GITHUB_ASSET_SINIRI:
            raise SystemExit(
                f"[HATA] {hedef.name} {boyut} bayt — GitHub asset siniri "
                f"{GITHUB_ASSET_SINIRI} bayti asiyor; iceriği yeni bir PARCALAR "
                "girdisine bol (docs/scratch-entegrasyon-plani.md Faz 4.5)."
            )
        os.replace(gecici, hedef)
    finally:
        if os.path.exists(gecici):
            os.remove(gecici)  # basarisiz kosudan artik birakma (git status temiz kalir)
    return hedef


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def dogrula(profil: str, hedef: Path, tablo: dict[str, tuple[str, ...]] = PROFILLER) -> bool:
    with zipfile.ZipFile(hedef) as z:
        adlar = z.namelist()
    kapilar = {
        "cekirdek model YOK (cift indirme onlendi)": not any("inference_cat_organ" in n for n in adlar),
        "dosya sayisi beklenen": len(adlar) == len(tablo[profil]),
        "hepsi ai_models/ onekli": all(n.startswith("ai_models/") for n in adlar),
    }
    ok = True
    for ad, gecti in kapilar.items():
        print(f"  [{'OK' if gecti else 'HATA'}] {ad}")
        ok = ok and gecti
    return ok


def main(argv: list[str]) -> int:
    tum = {**PROFILLER, **PARCALAR}
    istenen = argv or list(tum)
    bilinmeyen = [p for p in istenen if p not in tum]
    if bilinmeyen:
        print(f"[HATA] tanimsiz profil: {', '.join(bilinmeyen)}  (var: {', '.join(tum)})")
        return 2
    tamam = True
    for profil in istenen:
        tablo = PROFILLER if profil in PROFILLER else PARCALAR
        hedef = zip_yaz(profil, tablo)
        boyut = hedef.stat().st_size
        print(f"\n{profil}.zip : {boyut} bayt ({boyut / 1e6:.1f} MB)  sha256 {sha256(hedef)}")
        tamam = dogrula(profil, hedef, tablo) and tamam
    print(f"\nVALIDATION: {'PASS' if tamam else 'FAIL'}")
    return 0 if tamam else 1


if __name__ == "__main__":
    raise SystemExit(main([a for a in sys.argv[1:] if not a.startswith("-")]))

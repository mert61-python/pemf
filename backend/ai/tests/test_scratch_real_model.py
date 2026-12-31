# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Yara Kapanma (Scratch) — GERÇEK 872MB CPN modeliyle uçtan-uca doğrulama.

Plan §6 "gerçek model" satırı: cell/ teslimi (2026-08-26 23:12, cell.zip) +
assets/models PT + celldetection==0.4.9 kuruluysa koşar; CI'da (hiçbiri yok)
sessizce atlanır. Referanslar sahibin paketinden (Linux/GPU ortamı) — bu yüzden
TOLERANSLI: hücre ±%2, kapanma ±0.5 puan, ort. gap ±%5 (plan v2 bulgu 18:
birebir-eşitlik farklı donanımda kırılgandır).

⚠️ CPU'da model yüklemesi ~30 sn + görüntü başına dakikalar sürebilir — bu dosya
yalnız model+cell mevcut makinelerde (geliştirme/GPU) koşar.
"""

from __future__ import annotations

import importlib.util

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok, time_limit

# D5-F (K5-F P5): eskiden düz `importorskip` / `pytest.skip(allow_module_level=True)` — yayın makinesinin ZORUNLU kipinde de
# modül sessizce atlanıyordu. Artık `capraz` (varsayılanda atlar, ZORUNLU=1'de toplama HATASI).
capraz.paket_yoksa_atla("torch", sebep="torch yok (CI) — gerçek-model testi atlanır")
capraz.paket_yoksa_atla("celldetection", sebep="celldetection kurulu değil — gerçek-model testi atlanır")
cv2 = capraz.paket_yoksa_atla("cv2")

KOK = kok()
GIRDI = KOK / "backend/ai/src/pemf_ai" / "PEMF_AI_Test_Girdileri"

if importlib.util.find_spec("pemf_ai.inference_scratch_assay.cell.cpn") is None:
    capraz.atla("cell/cpn.py teslim edilmemiş (İZLENİR — yokluğu taşıma/silmedir) — gerçek-model testi atlanır")

import pemf_ai.inference_scratch_assay.inference_scratch_assay as m  # noqa: E402

# PT: modül dizini → pt_coz (assets/models) — yoksa atla (sessiz değil, sebepli)
try:
    if not m.DEFAULT_MODEL.exists():
        from pemf_ai.xai_utils.pt_path import pt_coz

        pt_coz(m._PT_REL)
except Exception as _e:  # pragma: no cover - ortam koşulu
    capraz.atla(f"CPN PT bulunamadı ({_e}) — gerçek-model testi atlanır")

# Referanslar (4× objektif, pixel_mm=0.0016, scratch_yonu='dikey')
#
# ⚠️ `mean_gap_um` YENİDEN TEMELLENDİ (2026-09-09): eski değerler 1053,0 / 428,0 idi ve
# HATALI eksenle üretilmişti — gap KOLON başına DİKEY run olarak ölçülüyordu, yani dikey
# yarada yaranın GENİŞLİĞİ değil (kolon başına en uzun arka-plan koşusu) ölçülüyordu.
# Sentetik doğrulama: 40 px genişliğinde dikey yara → eski kod 400 px, doğrusu 40 px.
#
# ⚠️ DEĞİŞMEYENLER SAHİBİN PAKETİYLE HÂLÂ UYUŞUYOR — düzeltmenin boru hattının GERİSİNİ
# bozmadığının kanıtı: `n_cells` 1494→1495 ve 2085→2083 (±%2 içinde), `closure_pct`
# 4,3→4,29 ve 29,3→29,36 (±0,5 puan içinde). YALNIZ gap genişliği değişti çünkü artık
# gerçekten GENİŞLİK ölçülüyor: 0H 539,6 µm (337 px) → 24H 240,8 µm; kapanma %4,3'ten
# %29,4'e çıkarken yara daralıyor (fiziksel olarak tutarlı).
#
# ⚠️ SAHA ETKİSİ: bu düzeltmeden ÖNCE kaydedilmiş analizlerin µm cinsinden gap değerleri
# yenileriyle KIYASLANAMAZ (kapanma yüzdeleri kıyaslanabilir).
REFERANSLAR = {
    "12a_YaraKapanma_0H.tif": {"n_cells": 1495, "closure_pct": 4.29, "mean_gap_um": 539.6},
    "12b_YaraKapanma_24H.tif": {"n_cells": 2083, "closure_pct": 29.36, "mean_gap_um": 240.8},
}


# CY1 a (istem 70 · Y345-2): AYRI ZAMAN SINIRI. GitHub'da (istem 66 CT3) bu fikstür normalde 112–113 sn sürdü; bir turda 36 dk
# bitmedi ve backend işi 120 dk'da İPTAL oldu (biten 13 001 testin sonucu da kayboldu). Sınır aşılırsa YALNIZ bu dosyanın testleri
# kırmızı, ileti asılmanın yığınlarını + bellek + kilit durumunu taşır. 2.4.5: hesap taze bir süreçte koşar, sınırda süreç öldürülür (uzun
# yaşayan işçide aynı hesap bazı CI koşularında 96 sn yerine 600 sn'yi aşıyordu). Kapı: tools/ci/tests/test_CY1a_real_model_time_limit.py
GERCEK_MODEL_SURE_SINIRI_SN = 600


def _analizler():
    """Model BİR KEZ yüklenir (isit → modül cache'i); iki görüntü tam yoldan geçer — hepsi tek süre sınırı içinde."""
    cihaz = m.isit()
    assert cihaz is not None, "warmup model yükleyemedi (cell/PT mevcutken)"
    cikti = {}
    for ad in REFERANSLAR:
        yol = GIRDI / ad
        assert yol.exists(), f"test girdisi eksik: {yol}"
        cikti[ad] = m.scratch_analiz(str(yol), scratch_yonu="dikey", pixel_mm=0.0016)
    cikti["kalan_asiri_kucuk_agirlik"] = m._zero_subnormal_weights(m._PREDICTOR_CACHE["cpn"].cpn.model)
    return cikti


@pytest.fixture(scope="module")
def sonuclar():
    return time_limit.taze_surecte(
        _analizler, sinir_sn=GERCEK_MODEL_SURE_SINIRI_SN, ad="Scratch gerçek model (isit + 2 görüntü)"
    )


def test_KRITIK_gercek_model_referans_TOLERANSLI(sonuclar):
    for ad, ref in REFERANSLAR.items():
        y = sonuclar[ad]
        assert "uyari" not in y, f"{ad}: gerçek görüntüde 'hücre yok' uyarısı: {y.get('uyari')}"
        n, cp, mg = y["n_cells"], y["closure"]["closure_pct"], y["closure"]["mean_gap_um"]
        assert abs(n - ref["n_cells"]) <= ref["n_cells"] * 0.02, (
            f"{ad}: hücre {n} — referans {ref['n_cells']} ±%2 dışında"
        )
        assert abs(cp - ref["closure_pct"]) <= 0.5, (
            f"{ad}: kapanma %{cp} — referans %{ref['closure_pct']} ±0.5 puan dışında"
        )
        assert abs(mg - ref["mean_gap_um"]) <= ref["mean_gap_um"] * 0.05, (
            f"{ad}: ort. gap {mg}µm — referans {ref['mean_gap_um']}µm ±%5 dışında"
        )


def test_loaded_model_has_no_subnormal_weight_left(sonuclar):
    """Dosyada 99 milyon tane var; biri bile kalırsa Intel işlemcide analiz kat kat yavaşlar."""
    assert sonuclar["kalan_asiri_kucuk_agirlik"] == 0


def test_KRITIK_gercek_model_24h_daha_kapali(sonuclar):
    """Çalışmanın asıl sorusu ölçülür: 24H kapanması 0H'den BELİRGİN yüksek (+25 puan ref)."""
    d0 = sonuclar["12a_YaraKapanma_0H.tif"]["closure"]["closure_pct"]
    d24 = sonuclar["12b_YaraKapanma_24H.tif"]["closure"]["closure_pct"]
    assert d24 - d0 > 20, f"Δkapanma {d24 - d0:.1f} puan — referans +25, yön/etki kaybolmuş"


def test_KRITIK_gercek_yol_gorselleri_ve_kucultme(sonuclar):
    """Uçtan-uca sözleşme GERÇEK yolda: 5 görsel + 1280px küçültme + input önizleme."""
    import base64

    import numpy as np

    y = sonuclar["12b_YaraKapanma_24H.tif"]
    for alan in (
        "input_image_base64",
        "seg_image_base64",
        "overlay_image_base64",
        "analysis_image_base64",
        "closure_image_base64",
    ):
        assert y.get(alan), f"gerçek yolda eksik görsel: {alan}"
        img = cv2.imdecode(np.frombuffer(base64.b64decode(y[alan]), np.uint8), cv2.IMREAD_COLOR)
        assert img is not None and img.shape[1] <= 1280, f"{alan}: küçültme kaçmış ({img.shape})"
    assert y["device"] in ("cpu", "cuda:0")

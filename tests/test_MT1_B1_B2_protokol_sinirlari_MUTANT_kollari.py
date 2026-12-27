# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""MT1 (istem 67 · Y326) B1 / B2 — PROTOKOL-GEÇERLİLİK sınırları (`device/stm32_protocol_limits`, iki tür clamp'in TAŞIYICI olanı —
hafıza "Clamp İKİ TÜR") ve START parametre hazırlığı (`device/hardware_controller`) mutasyon testinde HAYATTA KALAN gerçek
test açıkları (cosmic-ray 8.9.0, `DENETIM\\araclar\\mutasyon`).

🔴 ÖLÇÜLEN (28-11):
  · B1 `PHASE_MAX_DEG = 360.0` → 359 ve `DURATION_MAX_MINUTES = 9999` → 10000 / 9998 YAŞADI: tavanların KENDİSİ (sınır değeri
    dahil, üstü kırpılır) hiçbir testte yoktu. Faz 360 komutu 359'a çekilir, 10 000 dk'lık süre protokole sızardı.
  · B2 `sifir_hz_durdurma_mi` okunamayan değer kolu (None / metin → durdurma SAYILMAZ) KAPSAMSIZDI — `except` türü / `return False`
    → `True` mutantları hiç koşmadı: okunamayan frekans "0 Hz = STOP" sayılırsa START sessizce STOP'a dönerdi (A-05).
  · B1 DDS sabitleri (`DDS_ISR_HZ`, `DDS_MIN_TICKS_PER_PERIOD`) → 25 000 Hz STM tavanını türetir; mutantları tavanı kaydırıyordu ve
    `clamp_float(default=0.0)` +1 mutantı geçersiz duty / fazı 1,0'a (duty %100) çeviriyordu — ikisi de sabit değildi.
Eşdeğerler `esdeger.json`'da: `*` → `/` (anahtar sözcükle `percent=` / `ratio=` çağıran YOK) · tip ek açıklaması · `FREQ_MAX_HZ`'de
`/` → `//` (50000,0 // 2,0 = 25000,0) · süre `< 1.0` → `<= 1.0` / `< 2.0` (1–2 dk arası `int()` ile de 1) · `clamp_float` sınırda
`<` → `<=` / `>` → `>=` (sınırda dönen minimum / maksimum değerin kendisi, hepsi float) · `default` −1 (duty / faz alt sınırı 0'a
kırpılır) · `ESP_NUM_COILS` / `ESP_LIVE_DUTY_MAX_RATIO` (ürün kodunda okuyan YOK — `git grep -w` 0).
⚠️ TEDAVİ sınırı YOK kalır (Ö.4-Y9): bu dosya yalnız protokol-geçerlilik tavanlarını SABİTLER, yeni sınır eklemez.
"""

from __future__ import annotations

import pytest
from pemf_backend.device import stm32_protocol_limits as L
from pemf_backend.device.hardware_controller import sifir_hz_durdurma_mi


@pytest.mark.parametrize("faz,beklenen", [(360.0, 360.0), (359.5, 359.5), (360.01, 360.0), (720.0, 360.0), (-5.0, 0.0)])
def test_MT1_B1_faz_tavani_360_DAHIL_ustu_kirpilir(faz, beklenen):
    assert L.PHASE_MAX_DEG == 360.0
    assert L.normalize_phase_deg(faz) == beklenen


@pytest.mark.parametrize("sure,beklenen", [(9999, 9999), (9998, 9998), (10000, 9999), (10**9, 9999), (0.5, 1), (0, 0)])
def test_MT1_B1_sure_tavani_9999_DAHIL_ustu_kirpilir(sure, beklenen):
    assert L.DURATION_MAX_MINUTES == 9999
    assert L.normalize_duration_minutes(sure) == beklenen


@pytest.mark.parametrize("freq", [None, "abc", "", object(), [0]])
def test_MT1_B2_OKUNAMAYAN_frekans_DURDURMA_sayilmaz(freq):
    assert sifir_hz_durdurma_mi(freq) is False


@pytest.mark.parametrize(
    "freq,beklenen", [(0, True), (0.0, True), ("0", True), (-0.0, True), (1e-9, False), (-1, False)]
)
def test_MT1_B2_yalniz_TAM_sifir_hz_DURDURMA(freq, beklenen):
    assert sifir_hz_durdurma_mi(freq) is beklenen


def test_MT1_B1_STM_frekans_tavani_DDS_butcesinden_25000_Hz_DAHIL():
    """`FREQ_MAX_HZ = DDS_ISR_HZ / DDS_MIN_TICKS_PER_PERIOD` (50 kHz ISR, periyot başı en az 2 tick) — DDS sabitlerinin mutantları
    (49 999 / 3) tavanı sessizce 24 999,5 / 16 666 Hz'e çekiyordu; tavan hiçbir testte sabit değildi."""
    assert L.FREQ_MAX_HZ == 25000.0
    assert L.normalize_frequency_hz(25000) == 25000.0
    assert L.normalize_frequency_hz(24999.9) == 24999.9
    assert L.normalize_frequency_hz(25000.1) == 25000.0
    assert L.normalize_esp_frequency_hz(25000) == 1000.0


@pytest.mark.parametrize("gecersiz", ["abc", None, float("nan"), float("inf"), object()])
def test_MT1_B1_GECERSIZ_duty_ve_faz_SIFIRA_duser(gecersiz):
    """`clamp_float(default=0.0)`: okunamayan / sonlu olmayan duty oranı ve faz 0'a düşer — `default` +1 mutantı geçersiz girdiyi
    %100 duty'ye (AI Pro tavanı 0,5'e) çeviriyordu."""
    assert L.normalize_duty_ratio(gecersiz) == 0.0
    assert L.normalize_ai_pro_duty_ratio(gecersiz) == 0.0
    assert L.normalize_phase_deg(gecersiz) == 0.0


def test_MT1_B2_saniye_cinsinden_sure_tavani_9999_DAKIKA():
    """`son_tarih_s = min(duration_seconds, DURATION_MAX_MINUTES * 60.0)` — 60 → 61 / 59 mutantları YAŞADI: saniyeyle verilen süre
    protokolün 9999 dk tavanını aşamaz (599 940 sn) ve tavanın altındaki süre aynen kalır."""
    from pemf_backend.device.hardware_controller import surus_parametrelerini_hazirla

    assert surus_parametrelerini_hazirla(100.0, 10.0, 0.0, 5, duration_seconds=10**9)["son_tarih_s"] == 9999 * 60.0
    assert surus_parametrelerini_hazirla(100.0, 10.0, 0.0, 5, duration_seconds=599_939.0)["son_tarih_s"] == 599_939.0
    assert surus_parametrelerini_hazirla(100.0, 10.0, 0.0, 5, duration_seconds=30)["son_tarih_s"] == 30.0


@pytest.mark.parametrize("saniye,beklenen", [(1, 1.0), (0.5, 0.5), (-0.5, 5 * 60.0), (-1, 5 * 60.0)])
def test_MT1_B2_saniye_suresi_YALNIZ_pozitifse_kullanilir(saniye, beklenen):
    """`duration_seconds > 0` → `> 1` YAŞADI (1 sn ve altı süre yok sayılıp dakika süresine düşerdi) ve `> -1` YAŞADI (−0,5 sn
    negatif son tarih olurdu → bobin anında süre dolmuş sayılır). Pozitif olmayan saniye dakika süresine (5 dk) düşer."""
    from pemf_backend.device.hardware_controller import surus_parametrelerini_hazirla

    assert surus_parametrelerini_hazirla(100.0, 10.0, 0.0, 5, duration_seconds=saniye)["son_tarih_s"] == beklenen

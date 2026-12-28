# Author: mertaygn, cglrgrkn
"""C12 (Y773) — model adı ↔ kod klasörü: kodun klasörü İngilizce oldu, model ADI (`ai_hub/odak/veri/…`) manifestte, model zip'lerinde ve sahadaki
diskte aynen kaldı. Eşleme bir yönde bozulursa ürün "model yok" der (sunucu yönü) ya da paket modeli kodun bakmadığı yere koyar (derleme yönü)."""

from __future__ import annotations

import pytest
from pemf_backend.common.package_paths import MODEL_KOD_KLASORU, kod_klasoru, model_klasoru


@pytest.mark.parametrize("ad, kod", sorted(MODEL_KOD_KLASORU.items()))
def test_KRITIK_C12_model_adi_ve_kod_klasoru_IKI_YONDE_birbirini_verir(ad, kod):
    assert ad != kod
    for son in ("", "/x.npz", "/kal/model_FANTOM.onnx"):
        assert kod_klasoru(ad + son) == kod + son
        assert model_klasoru(kod + son) == ad + son


@pytest.mark.parametrize(
    "yol", ["cat_landmark/thresholds_calibrated.json", "odak/verisi/x.npz", "focus/database/x.npz", "odak", "focus", ""]
)
def test_KRITIK_C12_esleme_YALNIZ_tam_klasor_adinda_komsu_yol_AYNEN(yol):
    assert kod_klasoru(yol) == yol
    assert model_klasoru(yol) == yol

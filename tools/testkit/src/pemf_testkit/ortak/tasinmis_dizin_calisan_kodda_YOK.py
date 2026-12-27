# -*- coding: utf-8 -*-
"""`test_tasinmis_dizin_calisan_kodda_YOK` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

# C4 (istem 91 · PLAN-C §a, 2026-12-26): model ağırlıkları, yayın hazırlığı ve görseller → `assets/`. İlk iki ad depoda benzersizdir →
# her yol biçimi aranır; `pemf_gui/resources` yalnız depo köküne göreli biçimde (`tools/pemf_gui/resources` bir aracın KENDİ hedefidir).
TASINMIS_ASSETS = {
    "release_assets": "assets/models (ağırlıklar) · assets/release (APK, kurucu EXE, stlink, stm32prog)",
    "pemf-app-packages": "assets/release",
    "pemf_gui/resources": "assets/brand",
}

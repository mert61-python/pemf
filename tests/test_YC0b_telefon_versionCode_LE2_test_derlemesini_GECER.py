# -*- coding: utf-8 -*-
"""YC0b (istem 77 · Y371, koordinatör 01-12) — yayın APK'sının `versionCode`'u sahibin telefonundaki LE2 test derlemesini GEÇER.

LE2'de (istem 68, 01-12) sahibin telefonuna 2.4.0 / versionCode 44 TEST derlemesi kuruldu; ardından eşleştirme rehberinin
kendiliğinden açılmaması düzeltildi (LE2-1 `8900fd91`, `AppShell.tsx`). Telefon güncellemeyi yalnız manifestteki `versionCode`
kendisininkinden BÜYÜKSE önerir (`frontend/ui/src/services/mobileUpdate.ts` `guncellemeVarMi`). Yayın APK'sı 44'te kalsaydı o telefon
düzeltmeyi OTA ile HİÇ almazdı (aynı numara = "güncel"). Kilit: tek kaynak `versions.json` ≥ 45 ve Android'e giden iki hedef
(`frontend/ui/app.json` + `frontend/ui/android/app/build.gradle` — gradle APK'ya UYGULANAN tek yer) aynı değeri taşır.
GERÇEK: depodaki dosyalar. Sahte yok.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
#: LE2'de sahibin telefonuna kurulan 2.4.0 test derlemesinin numarası (yayınlanmadı).
LE2_TEST_DERLEMESI_VC = 44


def _versions_vc() -> int:
    v = json.loads((KOK / "versions.json").read_text(encoding="utf-8"))
    return int(v["mobile"]["androidVersionCode"])


def test_KRITIK_yayin_versionCode_LE2_test_derlemesinden_BUYUK():
    vc = _versions_vc()
    assert vc > LE2_TEST_DERLEMESI_VC, (
        f"versionCode {vc} ≤ {LE2_TEST_DERLEMESI_VC}: LE2 test derlemesi kurulu telefon LE2-1 düzeltmesini OTA ile almaz"
    )


def test_KRITIK_android_hedefleri_tek_kaynakla_AYNI():
    vc = _versions_vc()
    app = json.loads((KOK / "frontend" / "ui" / "app.json").read_text(encoding="utf-8"))
    assert int(app["expo"]["android"]["versionCode"]) == vc
    gradle = (KOK / "frontend" / "ui" / "android" / "app" / "build.gradle").read_text(encoding="utf-8")
    m = re.search(r"^\s*versionCode\s+(\d+)\s*$", gradle, re.MULTILINE)
    assert m, "build.gradle versionCode satırı yok"
    assert int(m.group(1)) == vc, "gradle (APK'ya uygulanan) ≠ versions.json — sync_versions.ps1 koşulmadı"

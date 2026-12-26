# -*- coding: utf-8 -*-
"""TEL-1 (koordinatör, gerçek telefon 22-12) — telefonun YAZI BOYUTU / ekran yoğunluğu değişince uygulama baştan BAŞLAMAZ.

ÖLÇÜLEN (gerçek telefon): Ayarlar'dan yazı boyutu değişince uygulama profil seçimine dönüyordu (seçim / açık ekran kayboluyordu); yan
çevirmede olmuyordu. Ardından "Galeriden Seç" uygulama yeniden açılana dek SESSİZCE çalışmıyordu (seçici başlamıyordu). KÖK: Android,
etkinliğin `configChanges`'inde OLMAYAN her yapılandırma değişikliğinde etkinliği YENİDEN YARATIR; `MainActivity` (`onCreate(null)` —
expo-splash / react-native-screens gereği durum geri yüklenmez) `fontScale` / `density` taşımıyordu → JS ağacı sıfırdan, bekleyen
seçici sonucu yeni etkinliğe ulaşmıyordu. Yan çevirme (`orientation|screenSize`) listede olduğu için olmuyordu.
SÖZLEŞME: `MainActivity` `fontScale` ve `density` değişikliğini kendisi karşılar (React Native `onConfigurationChanged` ile ölçüleri
yeniler, ağaç ve gezinme durumu KALIR); var olan değişiklikler (klavye, yön, ekran boyutu / düzeni, gece kipi, en küçük ekran) AYNEN.
⚠️ Kotlin / Gradle bu depoda DERLENMEZ (APK derleme makinesinde) → kapı YAPISAL; gerçek telefon turu (adb `font_scale` / `wm density`)
`DENETIM\\ZINCIR\\R243\\TELEFONDA-BAK-b.md`'de.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from pathlib import Path

_KOK = Path(__file__).resolve().parents[1]
_ANA = _KOK / "frontend" / "ui" / "android" / "app" / "src" / "main"
_MANIFEST = _ANA / "AndroidManifest.xml"
_ETKINLIK = _ANA / "java" / "com" / "pemf" / "vet" / "MainActivity.kt"
_A = "{http://schemas.android.com/apk/res/android}"
#: Yeniden kurulmadan karşılanması ZORUNLU olanlar (TEL-1 + 2.4.2'de var olanlar).
#: INC-B-1 (erken inceleme B:G2b TEL-1 / TEL-1-a, Y643): Android 12+ "Kalın yazı" (yazı boyutuyla AYNI ayar sayfası) ve telefon dili
#: değişimi de etkinliği yeniden yaratıyordu (aynı belirti). Bayrak adı SDK `attrs_manifest.xml`'deki gibi `fontWeightAdjustment`
#: (`fontWeightAdjust` aapt2'de geçersiz değer olur, APK derlenmez).
GEREKLI = {
    "fontScale",
    "density",
    "fontWeightAdjustment",
    "locale",
    "layoutDirection",
    "keyboard",
    "keyboardHidden",
    "orientation",
    "screenSize",
    "screenLayout",
    "uiMode",
    "smallestScreenSize",
}


def _ana_etkinlik_degisiklikleri() -> set[str]:
    kok = ET.parse(_MANIFEST).getroot()
    bulunan = [e for e in kok.iter("activity") if e.get(f"{_A}name") in (".MainActivity", "com.pemf.vet.MainActivity")]
    assert len(bulunan) == 1, f"MainActivity manifestte tek kez olmalı: {len(bulunan)}"
    return {p.strip() for p in (bulunan[0].get(f"{_A}configChanges") or "").split("|") if p.strip()}


def test_KRITIK_ana_etkinlik_YAZI_BOYUTU_ve_YOGUNLUK_degisikligini_kendisi_karsilar():
    eksik = GEREKLI - _ana_etkinlik_degisiklikleri()
    assert not eksik, (
        f"configChanges'te eksik → bu değişiklikte etkinlik yeniden yaratılır, uygulama baştan başlar: {sorted(eksik)}"
    )


def test_KRITIK_ana_etkinlik_degisiklikte_KENDINI_yeniden_YARATMAZ():
    """`onConfigurationChanged` içinde `recreate()` / `finish()` olursa `configChanges` boşa çıkar (aynı belirti)."""
    kaynak = _ETKINLIK.read_text(encoding="utf-8")
    assert "class MainActivity : ReactActivity()" in kaynak, (
        "ana etkinlik ReactActivity değil — RN yapılandırma iletimi yok"
    )
    assert not re.search(r"\brecreate\s*\(", kaynak), "MainActivity recreate() çağırıyor"
    govde = re.search(r"override fun onConfigurationChanged\([^)]*\)\s*\{(.*?)\n  \}", kaynak, re.S)
    assert govde is None or "finish(" not in govde.group(1), "onConfigurationChanged finish() çağırıyor"

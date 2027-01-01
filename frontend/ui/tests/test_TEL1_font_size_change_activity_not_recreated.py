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

from pemf_testkit import kok

_KOK = kok()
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


def _degisiklik_govdesi() -> str:
    """`onConfigurationChanged` gövdesi, açıklamalar olmadan."""
    kaynak = _ETKINLIK.read_text(encoding="utf-8")
    govde = re.search(r"override fun onConfigurationChanged\([^)]*\)\s*\{(.*?)\n  \}", kaynak, re.S)
    assert govde, "onConfigurationChanged yok"
    return re.sub(r"//[^\n]*", "", govde.group(1))


def test_KRITIK_yogunluk_degisince_kok_gorunum_yeniden_OLCULUR():
    """YT-21 (gerçek telefon 01-01): yoğunluk değişince piksel boyu aynı kaldığından kök ölçülmüyor, yerleşim eski ende kalıyordu (alt sekmeler ekran
    dışında). Sıra: `super` → ölçüleri tazele → yeniden ölç; son ikisi kuyrukta (Expo `super`i eşyordamda sürdürür)."""
    govde = _degisiklik_govdesi()
    yerler = [
        govde.find(x)
        for x in (
            "super.onConfigurationChanged(newConfig)",
            "root.post {",
            "DisplayMetricsHolder.initDisplayMetrics(",
            "root.requestLayout()",
        )
    ]
    assert -1 not in yerler and yerler == sorted(yerler), yerler
    assert "val root = reactDelegate?.reactRootView" in govde, (
        "yeniden ölçülen React'in kök görünümü değil (üst görünüm istemek çocuğu ölçtürmez)"
    )
    kaynak = _ETKINLIK.read_text(encoding="utf-8")
    assert "import com.facebook.react.uimanager.DisplayMetricsHolder" in kaynak


def test_KRITIK_yogunluk_degisince_gezgin_SAYFASININ_sakli_boyu_tazelenir():
    """YT-21 ikinci yarı (gerçek telefon 01-01, 720 x 1280 / 320): kök doğru ölçülse de `react-native-screens` sayfası eski boyda kalıyordu, çünkü
    boyunu yalnız piksel değişince yazıyor. Kök yeniden ölçüldükten sonra, aynı kuyrukta, ağaçtaki HER sayfa kendi boyunu yeniden yazar."""
    kuyruk = re.search(r"root\.post \{(.*?)\n    \}", _degisiklik_govdesi(), re.S)
    assert kuyruk and "refreshScreens(root)" in kuyruk.group(1), "sayfalar kuyrukta tazelenmiyor"
    assert kuyruk.group(1).find("root.requestLayout()") < kuyruk.group(1).find("refreshScreens(root)")
    kaynak = _ETKINLIK.read_text(encoding="utf-8")
    assert "import com.swmansion.rnscreens.Screen" in kaynak
    govde = re.search(r"private fun refreshScreens\(view: View\) \{(.*?)\n  \}", kaynak, re.S)
    assert govde, "refreshScreens yok"
    assert re.search(
        r"view is Screen && view\.width > 0\) view\.updateState\(view\.width, view\.height, view\.top\)", govde.group(1)
    )
    assert re.search(r"0 until view\.childCount\) refreshScreens\(view\.getChildAt\(i\)\)", govde.group(1)), (
        "alt görünümlere inilmiyor"
    )


def test_KRITIK_yogunluk_degisince_ACIK_pencerenin_boyu_da_tazelenir():
    """GE-8: React Native penceresi (`Modal`) boyunu yalnız piksel değişince yazar; yoğunluk değişirken açık duran pencere eski boyda kalıyordu.
    Pencere yeniden kurulmaz (yazılanlar ve ACİL DURDUR yerinde kalır), kökünün `updateState`'i çağrılır. Kökü ağaçta görünmez, çocuğundan bulunur."""
    kaynak = _ETKINLIK.read_text(encoding="utf-8")
    assert "import com.facebook.react.views.modal.ReactModalHostView" in kaynak
    govde = re.search(r"private fun refreshScreens\(view: View\) \{(.*?)\n  \}", kaynak, re.S)
    assert govde, "refreshScreens yok"
    pencere = re.search(r"if \(view is ReactModalHostView\) \{(.*?)\n    \}", govde.group(1), re.S)
    assert pencere, "pencereye uğranmıyor"
    assert "view.getChildAt(0)?.parent as? ReactModalHostView.DialogRootViewGroup" in pencere.group(1)
    assert "dialog.updateState(dialog.width, dialog.height)" in pencere.group(1)


def test_KRITIK_ana_etkinlik_degisiklikte_KENDINI_yeniden_YARATMAZ():
    """`onConfigurationChanged` içinde `recreate()` / `finish()` olursa `configChanges` boşa çıkar (aynı belirti)."""
    kaynak = _ETKINLIK.read_text(encoding="utf-8")
    assert "class MainActivity : ReactActivity()" in kaynak, (
        "ana etkinlik ReactActivity değil — RN yapılandırma iletimi yok"
    )
    assert not re.search(r"\brecreate\s*\(", kaynak), "MainActivity recreate() çağırıyor"
    assert "finish(" not in _degisiklik_govdesi(), "onConfigurationChanged finish() çağırıyor"

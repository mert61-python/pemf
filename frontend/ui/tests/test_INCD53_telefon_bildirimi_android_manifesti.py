# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-D-53 (PLT-6) + K-d39 — telefon bildiriminin ANDROID bildirimi: simge, vurgu rengi, izin, bulut push hizmeti.

KUSUR: `expo-notifications` varsayılan küçük simge meta-data'sı olmadan uygulama simgesine düşüyordu. O simge opaktır; Android durum
çubuğunda yalnız saydamlığı çizdiği için güvenlik bildirimi tanınmaz bir dolu kare görünüyordu. `POST_NOTIFICATIONS` yalnız paketin manifest
birleştirmesinden geliyordu ve aynı birleştirme kullanılmayan Firebase ileti hizmetini de getiriyordu (Y566: bulut push YOK).

ÖLÇÜLEN: işlenmiş `android/` ağacı (bu depoda prebuild yok) — adlar paketin KENDİ kaynağındaki sabitlerle değil, burada yazılı sözleşmeyle
karşılaştırılır; kaynak dosyalar gerçekten vardır ve simge gerçekten tek renk + saydam zemindir. Gerçek çizim: TELEFONDA-BAK-d.
"""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET

from pemf_testkit import kok

_UI = kok() / "frontend" / "ui"
_ANA = _UI / "android" / "app" / "src" / "main"
_A = "{http://schemas.android.com/apk/res/android}"
_T = "{http://schemas.android.com/tools}"


def _manifest() -> ET.Element:
    return ET.parse(_ANA / "AndroidManifest.xml").getroot()


def _meta(ad: str) -> str:
    uygulama = _manifest().find("application")
    assert uygulama is not None
    bulunan = [m.get(f"{_A}resource") for m in uygulama.findall("meta-data") if m.get(f"{_A}name") == ad]
    assert len(bulunan) == 1, f"{ad}: {bulunan}"
    return str(bulunan[0])


def test_durum_cubugu_simgesi_TEK_RENK_ve_SAYDAM_zeminli():
    kaynak = _meta("expo.modules.notifications.default_notification_icon")
    tur, ad = kaynak.lstrip("@").split("/")
    simge = ET.parse(_ANA / "res" / tur / f"{ad}.xml").getroot()
    assert simge.tag == "vector"
    yollar = simge.findall("path")
    assert yollar, "simge boş"
    for y in yollar:
        renkler = {v for k, v in y.attrib.items() if k in (f"{_A}strokeColor", f"{_A}fillColor")}
        assert renkler == {"#FFFFFFFF"}, renkler
        # zemini kaplayan dolgu yok: dolu kare olarak çizilmez
        assert y.get(f"{_A}fillColor") is None


def test_vurgu_rengi_uygulamanin_ana_rengi():
    ad = _meta("expo.modules.notifications.default_notification_color").removeprefix("@color/")
    renkler = {
        c.get("name"): (c.text or "").upper() for c in ET.parse(_ANA / "res" / "values" / "colors.xml").getroot()
    }
    ana = re.search(
        r'\bprimary: "(#[0-9A-Fa-f]{6})"', (_UI / "src" / "theme" / "tokens.ts").read_text(encoding="utf-8")
    )
    assert ana is not None
    assert renkler[ad] == ana.group(1).upper()


def test_bildirim_izni_manifestte_ve_app_json_da_ACIK():
    izinler = [i.get(f"{_A}name") for i in _manifest().findall("uses-permission")]
    assert izinler.count("android.permission.POST_NOTIFICATIONS") == 1
    android = json.loads((_UI / "app.json").read_text(encoding="utf-8"))["expo"]["android"]
    assert "android.permission.POST_NOTIFICATIONS" in android["permissions"]
    assert "android.permission.POST_NOTIFICATIONS" not in android["blockedPermissions"]


def test_bulut_push_hizmeti_CIKARILIR_Y566():
    uygulama = _manifest().find("application")
    assert uygulama is not None
    hizmetler = {s.get(f"{_A}name"): s.get(f"{_T}node") for s in uygulama.findall("service")}
    assert hizmetler.get("expo.modules.notifications.service.ExpoFirebaseMessagingService") == "remove"
    # Yerel bildirimi gösteren alıcı ÇIKARILMAZ (paketten gelir; `remove` yazılırsa bildirim hiç düşmez)
    cikarilan = [e.get(f"{_A}name") for e in uygulama.iter() if e.get(f"{_T}node") == "remove"]
    assert cikarilan == ["expo.modules.notifications.service.ExpoFirebaseMessagingService"]


def test_KULLANILMAYAN_bulut_ve_simge_sayaci_izinleri_CIKARILIR_DA29():
    """DA-29 (K-d71): bildirim paketi Firebase iletisi ve ShortcutBadger kitaplıklarını getirir; ikisi de kullanılmıyor (Y566,
    `shouldSetBadge: false`) ama izinleri birleşik manifeste giriyordu. Çıkarma `tools:node="remove"` ile; uygulamanın kendi izinleri kalır."""
    izinler = {i.get(f"{_A}name"): i.get(f"{_T}node") for i in _manifest().findall("uses-permission")}
    cikan = {ad for ad, dugum in izinler.items() if dugum == "remove"}
    assert "com.google.android.c2dm.permission.RECEIVE" in cikan
    assert "android.permission.READ_APP_BADGE" in cikan
    # ShortcutBadger 1.1.22 manifestindeki başlatıcı izinleri (Samsung · HTC · Sony · Huawei · Oppo …)
    assert len([ad for ad in cikan if ad and not ad.startswith("android.")]) == 16
    for kalan in ("POST_NOTIFICATIONS", "VIBRATE", "CAMERA", "INTERNET", "REQUEST_INSTALL_PACKAGES"):
        assert izinler[f"android.permission.{kalan}"] is None
    kopru = (_UI / "src" / "services" / "bildirimKoprusu.ts").read_text(encoding="utf-8")
    assert "shouldSetBadge: false" in kopru and "setBadgeCount" not in kopru

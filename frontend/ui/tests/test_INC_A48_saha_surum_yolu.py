# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-A-48 (2) (Y690 · E:G5b-5c kapanışı K-e52) — saha test listesi sürümü uygulamada OLMAYAN bir yerde aratıyordu.

`docs/SAHA-TEST-LISTESI.md` 6.2 ve "Sürümler" satırı "Ayarlar → sürüm" diyordu; öneri "Ayarlar → Hakkında" idi. Koddan (24-12): Ayarlar'da sürüm
satırı YOK (Hakkında = künye), uygulama APK'nın kendi sürümünü hiçbir ekranda göstermez (`APP_VERSION` yalnız güncelleme kıyası,
`services/updates.ts`), cihaz / backend sürümü Ana Ekran "Ayrıntı ▸" katındaki Sistem Bilgileri panelinde ("Yazılım Sürümü"). Sahada test eden
kişi listedeki yolu bulamayınca adımı atlar — sessiz bayatlama.
KAPI: (1) kırık yol md + html'de YOK · (2) listedeki backend yolu koddaki gerçek yerle aynı (panel Ana Ekran'da, etiket katalogda) ·
(3) uygulama APK sürümünü göstermediği sürece 6.2 telefonun KENDİ ayarlarına yönlendirir.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
MD = KOK / "docs" / "SAHA-TEST-LISTESI.md"
HTML = KOK / "docs" / "saha-test-listesi.html"
UI = KOK / "frontend" / "ui" / "src"


def _oku(p: Path) -> str:
    return p.read_text(encoding="utf-8")


def test_kirik_ayarlar_surum_yolu_yok():
    for p in (MD, HTML):
        assert "Ayarlar → sürüm" not in _oku(p), f"{p.name}: 'Ayarlar → sürüm' — Ayarlar'da sürüm satırı yok"


def test_telefonda_aranan_uygulama_adi_listedeki_adla_ayni():
    # INC-D-79 (2): telefon, uygulamayı `expo.name` ile listeler — "PEMF Vet" diye aranan ad listede yok
    ad = json.loads(_oku(KOK / "frontend" / "ui" / "app.json"))["expo"]["name"]
    for p in (MD, HTML):
        yollar = re.findall(r"Ayarlar → Uygulamalar → ([^→),|]+?)(?: ekranında| →|[),|])", _oku(p))
        assert len(yollar) == 3 and set(yollar) == {ad}, f"{p.name}: telefonda aranan ad {yollar} ≠ {ad!r}"


def test_backend_surum_yolu_koddaki_yerle_ayni():
    md = _oku(MD)
    ayrinti = json.loads(_oku(UI / "i18n" / "tr" / "ana.json"))["cihaz"]["ayrintiGoster"]
    assert ayrinti.startswith("Ayrıntı")
    for metin in (md, _oku(HTML)):  # düğmenin adı katalogdan: ekrandaki ad değişirse liste de değişir
        assert f"Ana Ekran → {ayrinti} → Sistem Bilgileri → Yazılım Sürümü" in metin
    katalog = json.loads(_oku(UI / "i18n" / "tr" / "ayarlar.json"))["sistemBilgi"]
    assert katalog["yazilimSurumu"] == "Yazılım Sürümü"
    assert "Sistem Bilgileri" in katalog["baslik"]
    assert 't("ayarlar.sistemBilgi.yazilimSurumu")' in _oku(UI / "components" / "domain" / "SystemInfoPanel.tsx")
    assert "<SystemInfoPanel />" in _oku(UI / "screens" / "DashboardScreen.tsx")


def test_apk_surumu_uygulamada_gosterilmiyorsa_telefonun_ayarlari():
    gosteren = [
        p.relative_to(UI).as_posix()
        for p in UI.rglob("*.tsx")
        if "__tests__" not in p.parts and "APP_VERSION" in _oku(p)
    ]
    satir = next(s for s in _oku(MD).splitlines() if s.startswith("| 6.2 |"))
    assert _satir_uygun(satir, bool(gosteren)), (
        f"6.2 satırı uygulamayla uyuşmuyor (sürümü gösteren ekran: {gosteren or 'yok'}): {satir}"
    )


def _satir_uygun(satir: str, uygulama_gosteriyor: bool) -> bool:
    """INC-A-63 (TD-12): uygulama sürümü göstermiyorsa 6.2 telefonun ayarlarına yönlendirir; göstermeye başlayınca "gösterilmez" DİYEMEZ."""
    if uygulama_gosteriyor:
        return "gösterilmez" not in satir and "sürüm YOK" not in satir
    return bool(re.search(r"Telefonun kendi Ayarlar → Uygulamalar → PEMF Vet", satir))


def test_satir_kurali_iki_yonde_de_dusebilir():
    bugun = (
        "| 6.2 | Telefonun kendi Ayarlar → Uygulamalar → PEMF Vet → sürüm (uygulama içinde APK sürümü gösterilmez) |"
    )
    ileride = "| 6.2 | Ayarlar → Hakkında → sürüm numarasına bak |"
    assert _satir_uygun(bugun, False) and not _satir_uygun(bugun, True)
    assert _satir_uygun(ileride, True) and not _satir_uygun(ileride, False)

# -*- coding: utf-8 -*-
"""2-E incelemesi S-E2I.4'ün KALAN yarısı — makine dışı yedek hedefi (`PEMF_BACKUP_DIR`) PEMF veri kökünün İÇİNDE olamaz.

S-E2I.4 (a) [ÖNERİLEN UYGULANDI, `bcf9876`] kaldırma raporunu doğru söyletti; silme kapsamı DEĞİŞMEDİ (geri döndürülemez yön). Kalan yarı:
hedef doğrulaması. ÖLÇÜLEN KUSUR: `_copy_offsite` hedefi hiç denetlemiyordu — `PEMF_BACKUP_DIR` veri kökünün altındaki bir klasörü gösterince
"makine dışı" kopya AYNI diske ve kaldırma / tam temizliğin sileceği köke yazılıyor, günlük "off-machine kopyalandi ve DOGRULANDI …
baska makinede geri yuklenebilir" diyordu (yanlış güvence: disk arızasında ya da kaldırmada yedekle birlikte gider).
Düzeltme: hedef veri kökünün içindeyse kopya YAPILMAZ, ERROR (neden + çare). Başlatıcı (Rust) yarısı: cargo bu oturumda yasak → devreden.
GERÇEK: HeadlessDBMaintenance `_copy_offsite`, gerçek tedavi DB yedeği (D2.12 aparatı).
"""

from __future__ import annotations

import logging

from pemf_testkit.ortak.makine_disi_yedek_hedefi_PEMF_KOKU_ALTINDA_olamaz_SE2I4 import ZARF, o


def test_KRITIK_SE2I4_hedef_PEMF_KOKU_ALTINDAYSA_kopya_YAPILMAZ_ERROR(o, monkeypatch, caplog):
    """MUTASYON: kök denetimi kaldırılır → KIRMIZI."""
    hedef = o.kok / "harici_yedek"
    monkeypatch.setenv("PEMF_BACKUP_DIR", str(hedef))
    with caplog.at_level(logging.INFO, logger="pemf_backend.maintenance.headless_db_maintenance"):
        o.w._copy_offsite(o.dosyalar)
    kopyalanan = sorted(p.name for p in hedef.glob("*")) if hedef.exists() else []
    assert not kopyalanan, f"veri kökünün İÇİNDEKİ 'makine dışı' hedefe kopyalandı: {kopyalanan}"
    hatalar = [r.getMessage() for r in caplog.records if r.levelno >= logging.ERROR]
    assert any("veri koku" in m and "olamaz" in m for m in hatalar), f"neden + çare ERROR olarak yazılmadı: {hatalar}"
    assert not any("geri yuklenebilir" in r.getMessage() for r in caplog.records), (
        "yanlış güvence (INFO 'geri yuklenebilir') verildi"
    )


def test_KRITIK_SE2I4_goreli_ve_buyuk_kucuk_harf_dolambaci_da_REDDEDILIR(o, monkeypatch):
    """`..` / büyük-küçük harf farkıyla yazılmış ama veri kökünün içine çözülen hedef de reddedilir (Windows yolu harf duyarsız)."""
    import os

    hedef = o.kok / "alt" / ".." / "Harici2"
    yol = str(hedef)
    if os.name == "nt":
        yol = yol.upper()
    monkeypatch.setenv("PEMF_BACKUP_DIR", yol)
    o.w._copy_offsite(o.dosyalar)
    gercek = o.kok / "Harici2"
    assert not (gercek.exists() and any(gercek.iterdir())), "dolambaçlı yazılmış kök-içi hedefe kopyalandı"


def test_KARSIT_kok_DISI_hedefe_kopyalanir(o, monkeypatch):
    hedef = o.tmp / "USB_YEDEK"
    monkeypatch.setenv("PEMF_BACKUP_DIR", str(hedef))
    o.w._copy_offsite(o.dosyalar)
    assert (hedef / ZARF).exists() and any(p.suffix == ".db" for p in hedef.iterdir())

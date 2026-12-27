# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""H-1.1 (1-H bağımsız incelemesi) — oto-firmware "uygulandı" ve `firmwareSurum` ÖLÇÜLENİ söyler: kartın yakmadan SONRA
kendi bastığı banner'ın sürümü (D1.120 `stm32_kimlik.firmware_surumu`), planın hedef sürümü DEĞİL.

ÖLÇÜLEN KUSUR (inceleme `kayit/kt_dongu.json`, GERÇEK `backend_service.main()` çocuk süreçte, iki ardışık açılış AYNI veri
köküyle; sahte STM + sahte yakıcı): uyum varlığı `firmware.stm32.version = 2.4` diyor, yakılan ikilinin banner'ı ise `DDS v2.3`
(main.c'deki sürüm dizesi 2026-09'dan beri 5-ch / 7-ch / karma bütün revizyonlarda `v2.3` — hiç artırılmadı). Yakmadan
sonra `durum()` → `uygulandi=True, firmwareSurum='2.4'` (kart 2.3 dedi) ve İKİNCİ açılış AYNI ikiliyi YENİDEN yaktı (her açılış
yedek + yakma). `_firmware_uygula` TAMAM'da `firmwareSurum=plan.hedef_surum` yazıyordu — ölçülmemiş sürüm ölçülmüş gibi.

KAPI (GERÇEK `acilis_denetimi` → `_firmware_uygula` → `yakma_akisi`; SAHTE yakıcı `_kos`, SAHTE banner kaynağı — çekirdek
okuyucusu yerine; gerçek seri port / yakıcı YOK):
  * yakılan ikilinin banner'ı UYUMLU ama sürümü hedeften farklı → `uygulandi=False`, `firmwareSurum` = kartın söylediği,
    `hata` "hedef sürümü bildirmedi" der;
  * KARŞIT: banner hedef sürümü söylüyor → `uygulandi=True`, `firmwareSurum` = kartın söylediği (`2.4.0` ≡ `2.4`).
"""

from __future__ import annotations

from pemf_testkit.ortak.firmware_yakma_sonrasi_SURUM_TEYIDI_H11 import BANNER_FMT, _Kaynak, _kos, zincir


def test_KRITIK_H11_yakilan_ikili_HEDEF_SURUMU_soylemezse_UYGULANDI_denmez_olculen_surum_yazilir(zincir):
    cagri, d = _kos(zincir, _Kaynak(BANNER_FMT.format("2.3")))
    assert cagri == ["yedek", "yak"], f"aparat: yakma akışı koşmadı ({cagri})"
    assert d["eylem"] == zincir["fm"].su.FIRMWARE_GUNCELLE and d["hedefSurum"] == "2.4", f"aparat: plan {d}"
    assert d["uygulandi"] is False, (
        f"kart yakmadan sonra 'DDS v2.3' dedi (hedef 2.4) ama durum 'UYGULANDI' diyor — ölçülmemiş başarı: {d}"
    )
    assert d["firmwareSurum"] == "2.3", f"firmwareSurum kartın SÖYLEDİĞİ değil (planın hedefi yazılmış): {d}"
    assert "hedef sürümü bildirmedi" in d["hata"] and "2.4" in d["hata"] and "2.3" in d["hata"], d["hata"]


def test_KARSIT_H11_banner_HEDEF_surumu_soylerse_uygulandi_ve_olculen_surum(zincir):
    cagri, d = _kos(zincir, _Kaynak(BANNER_FMT.format("2.4.0")))
    assert cagri == ["yedek", "yak"], cagri
    assert d["uygulandi"] is True and d["hata"] == "", d
    assert d["firmwareSurum"] == "2.4.0", f"firmwareSurum kartın söylediği olmalı: {d}"

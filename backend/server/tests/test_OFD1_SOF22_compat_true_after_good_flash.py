# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""S-OF2.2 (OF2 tezgâhı 02-12, sahip Y376) — başarılı yakma + geri okuma + kartın hedef sürümü bildirmesinden SONRA `/api/health`
`firmwareGuncelleme.uyum` `true` olur; başarısız / yarım yakmada `true` OLMAZ.

ÖLÇÜLEN KUSUR (LattePanda, 2.4.0 adayı; `DENETIM\\OTO-FIRMWARE.md` OF2 3 B): kart v2.4 → otomatik 2.6 yakıldı, geri okuma bayt bayt aynı,
kart yakmadan sonra `DDS v2.6` bildirdi (`uygulandi true`, `firmwareSurum "2.6"`) ama `uyum` `false` kaldı — `_firmware_uygula`
TAMAM dalı `_durum_yaz(uygulandi=True, hata="", firmwareSurum=kart)` karar anındaki ölçümü (`uyum=False`) güncellemiyordu. Launcher
yalnız `istemciGeriAlinmali`'na baktığı için davranış etkisi yoktu; destek / günlük okuyanı yanıltıyordu.

KAPI (GERÇEK `acilis_denetimi` → `_firmware_uygula` → `yakma_akisi`; SAHTE yakıcı `_kos` EN ALT katta + sahte banner kaynağı — H-1.1
kapısının fikstürü `zincir`; gerçek seri port / yakıcı YOK):
  * banner hedef sürümü söylüyor (başarılı) → `uygulandi true` VE `uyum true`;
  * hedef bildirilmedi (yanlış ikili) / yakma sonrası banner HİÇ gelmedi (yarım) → `uygulandi false` VE `uyum` `true` DEĞİL.
"""

from __future__ import annotations

import pytest

from pemf_testkit.shared.firmware_version_confirm_post_flash_H11 import (  # noqa: F401 — fikstür
    BANNER_FMT,
    _Kaynak,
    _kos,
    zincir,
)


class _SusanKaynak(_Kaynak):
    """Yakmadan sonra kart banner BASMAZ (kart açılmadı / yakma yarım kaldı)."""

    def ver(self):
        return None


def test_KRITIK_SOF22_basarili_yakma_SONRASI_uyum_TRUE(zincir):
    cagri, d = _kos(zincir, _Kaynak(BANNER_FMT.format("2.4.0")))
    assert cagri[:2] == ["yedek", "yak"], f"aparat: yakma akışı koşmadı ({cagri})"
    assert d["uygulandi"] is True and d["firmwareSurum"] == "2.4.0" and d["hata"] == "", (
        f"aparat: yakma başarılı olmalıydı: {d}"
    )
    assert d["uyum"] is True, (
        f"kart yakmadan sonra hedef sürümü (2.4) bildirdi ve kuralla uyumlu ama `uyum` hâlâ {d['uyum']!r} — karar anındaki "
        f"ölçüm güncellenmedi (S-OF2.2): {d}"
    )
    assert d["istemciGeriAlinmali"] is False, d


@pytest.mark.parametrize(
    "kaynak",
    [_Kaynak(BANNER_FMT.format("2.3")), _SusanKaynak(BANNER_FMT.format("2.4.0"))],
    ids=["hedef-BILDIRILMEDI", "banner-YOK-yarim"],
)
def test_KRITIK_SOF22_basarisiz_ya_da_yarim_yakmada_uyum_TRUE_OLMAZ(zincir, kaynak):
    cagri, d = _kos(zincir, kaynak)
    assert "yak" in cagri, f"aparat: karta yazma denenmedi ({cagri})"
    assert d["uygulandi"] is False, f"aparat: yakma başarısız / yarım olmalıydı: {d}"
    assert d["uyum"] is not True, f"başarısız / yarım yakmada `uyum` true yazıldı — kart uyumlu DEĞİL: {d}"

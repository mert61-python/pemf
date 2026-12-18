# -*- coding: utf-8 -*-
"""R4-D.3 (istem 120 R2 · 2.4.1 R4 mercek D) — 2.4.1 SÜRÜM NOTUNDAKİ TIRNAKLI EKRAN ALINTILARI BİREBİR.

KUSUR: 2.4.1 notu (CHANGELOG + `docs/surum_notlari.json`, TR + EN) başlatıcının "Güncelleniyor — uygulama birazdan yeniden açılacak"
dediğini tırnakla alıntılıyordu; böyle bir metin YOK (gerçeği `guncLead` "Lütfen bekleyin — yeni sürüm kuruluyor. …"). Aynı notta
"kaydedildi, başlatınca uygulanır" da birebir değildi (gerçeği "Seçim kaydedildi: bobin {{liste}} — sürüş başlatılınca karta uygulanır.").
Destek / veteriner notu okuyup ekranda bu cümleyi arar.
SÖZLEŞME: başlatıcı alıntısı katalogdaki metinle BİREBİR (TR + EN); değeri yer tutuculu olan Kontrol notu tırnaksız anlatılır. (Genel
"her alıntı katalogda birebir" kapısı denendi: "Aktif · 0 dk", "Yoğunluk —" gibi meşru BİLEŞİK ekran alıntılarını da reddediyor → kapsam
dışı, SURUM-243 adayı.)
"""

from __future__ import annotations

import json
from pathlib import Path

import i18n_yardimci as iy
import pytest

KOK = Path(__file__).resolve().parents[1]
ESKI = {
    "tr": ("Güncelleniyor — uygulama birazdan yeniden açılacak", "kaydedildi, başlatınca uygulanır"),
    "en": ("Updating — the app will reopen shortly", "saved, applied at start"),
}
BASLATICI = {"tr": "Lütfen bekleyin — yeni sürüm kuruluyor", "en": "Please wait — the new version is being installed"}


def _notlar() -> dict:
    return json.loads((KOK / "docs" / "surum_notlari.json").read_text(encoding="utf-8"))


def _changelog_241() -> str:
    t = (KOK / "CHANGELOG.md").read_text(encoding="utf-8")
    bas = t.index("## launcher 2.4.1")
    return t[bas : t.index("## launcher 2.4.0", bas)]


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_241_notunda_ekranda_OLMAYAN_alinti_kalmadi(dil):
    alan = "notes" if dil == "tr" else "notes_en"
    metinler = [_notlar()["launcher"]["2.4.1"][alan], _notlar()["app"]["2.4.1"][alan]]
    if dil == "tr":
        metinler.append(_changelog_241())
    for eski in ESKI[dil]:
        assert not any(eski in m for m in metinler), f"{dil}: ekranda olmayan alıntı duruyor: {eski!r}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_baslatici_alintisi_katalogda_BIREBIR(dil):
    alan = "notes" if dil == "tr" else "notes_en"
    alinti = f'"{BASLATICI[dil]}"'
    assert alinti in _notlar()["launcher"]["2.4.1"][alan], f"{dil}: sürüm notu başlatıcı metnini alıntılamıyor"
    if dil == "tr":
        assert alinti in _changelog_241(), "CHANGELOG başlatıcı metnini alıntılamıyor"
    assert iy.katalog("launcher", dil)["ui.guncLead"].startswith(BASLATICI[dil]), (
        "alıntı başlatıcı kataloğundaki metinle aynı değil"
    )

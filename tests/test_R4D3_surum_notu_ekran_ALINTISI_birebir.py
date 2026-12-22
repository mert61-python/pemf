# -*- coding: utf-8 -*-
"""R4-D.3 (istem 120 R2 · 2.4.1 R4 mercek D) — 2.4.1 SÜRÜM NOTUNDAKİ TIRNAKLI EKRAN ALINTILARI BİREBİR.

KUSUR: 2.4.1 notu (CHANGELOG + `docs/surum_notlari.json`, TR + EN) başlatıcının "Güncelleniyor — uygulama birazdan yeniden açılacak"
dediğini tırnakla alıntılıyordu; böyle bir metin YOK (gerçeği `guncLead` "Lütfen bekleyin — yeni sürüm kuruluyor. …"). Aynı notta
"kaydedildi, başlatınca uygulanır" da birebir değildi (gerçeği "Seçim kaydedildi: bobin {{liste}} — sürüş başlatılınca karta uygulanır.").
Destek / veteriner notu okuyup ekranda bu cümleyi arar.
SÖZLEŞME: başlatıcı alıntısı katalogdaki metinle BİREBİR (TR + EN); değeri yer tutuculu olan Kontrol notu tırnaksız anlatılır. (Genel
"her alıntı katalogda birebir" kapısı denendi: "Aktif · 0 dk", "Yoğunluk —" gibi meşru BİLEŞİK ekran alıntılarını da reddediyor → kapsam
dışı, SURUM-243 adayı.)

R4-D.6 (2.4.2 incelemesi, Araç / süreç): kapı YALNIZ 2.4.1 notuna bakıyordu → 2.4.2'den sonraki notlarda aynı kusur görülmezdi (kör kapı).
Artık `versions.json`'daki GÜNCEL sürümün notu da (başlatıcı + uygulama, TR + EN; CHANGELOG başlatıcı bölümü) denetlenir: başlatıcı notundaki
her tırnaklı alıntı başlatıcı kataloğunda BİREBİR geçer; bilinen yanlış alıntılar hiçbir güncel notta yoktur. Uygulama notunun alıntıları
(bileşik ekran metinleri) bu kapının kapsamı dışında (yukarıdaki gerekçe).
"""

from __future__ import annotations

import json
import re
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


def _surumler() -> dict:
    v = json.loads((KOK / "versions.json").read_text(encoding="utf-8"))
    return {"launcher": v["launcher"], "app": v["backend"]}


# Düz ya da tipografik çift tırnak; tek tırnak (kesme işareti) alıntı sayılmaz.
_TIRNAK = re.compile(r'["“”]([^"“”\n]{1,160})["“”]')


def _changelog_bolumu(surum: str) -> str:
    t = (KOK / "CHANGELOG.md").read_text(encoding="utf-8")
    bas = t.index(f"## launcher {surum}")
    son = t.find("\n## launcher ", bas + 1)
    return t[bas : son if son != -1 else len(t)]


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


def _guncel_notlar(dil: str) -> tuple[str, str]:
    alan = "notes" if dil == "tr" else "notes_en"
    s, n = _surumler(), _notlar()
    for kanal in ("launcher", "app"):
        assert s[kanal] in n[kanal] and (n[kanal][s[kanal]].get(alan) or "").strip(), (
            f"versions.json {kanal} {s[kanal]} için {dil} sürüm notu yok (docs/surum_notlari.json)"
        )
    return n["launcher"][s["launcher"]][alan], n["app"][s["app"]][alan]


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_R4D6_GUNCEL_surumun_baslatici_alintilari_katalogda_BIREBIR(dil):
    baslatici, _ = _guncel_notlar(dil)
    katalog = [str(v) for v in iy.katalog("launcher", dil).values()]
    eksik = [q for q in _TIRNAK.findall(baslatici) if not any(q in v for v in katalog)]
    assert not eksik, f"{dil}: güncel başlatıcı notu ekranda OLMAYAN metni alıntılıyor (R4-D.6): {eksik}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_R4D6_GUNCEL_notlarda_bilinen_YANLIS_alinti_yok(dil):
    metinler = list(_guncel_notlar(dil))
    if dil == "tr":
        metinler.append(_changelog_bolumu(_surumler()["launcher"]))
    for eski in ESKI[dil]:
        assert not any(eski in m for m in metinler), f"{dil}: güncel notta ekranda olmayan alıntı: {eski!r}"


def test_R4D6_tirnak_ayiklayici_DUZ_ve_TIPOGRAFIK():
    assert _TIRNAK.findall('a "Onar" b “Önbelleği temizle” c it\'s') == ["Onar", "Önbelleği temizle"]

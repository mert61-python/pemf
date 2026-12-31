# -*- coding: utf-8 -*-
"""R4-D.3 (istem 120 R2 · 2.4.1 R4 mercek D) — 2.4.1 SÜRÜM NOTUNDAKİ TIRNAKLI EKRAN ALINTILARI BİREBİR.

KUSUR: 2.4.1 notu (CHANGELOG + `docs/release_notes.json`, TR + EN) başlatıcının "Güncelleniyor — uygulama birazdan yeniden açılacak"
dediğini tırnakla alıntılıyordu; böyle bir metin YOK (gerçeği `guncLead` "Lütfen bekleyin — yeni sürüm kuruluyor. …"). Aynı notta
"kaydedildi, başlatınca uygulanır" da birebir değildi (gerçeği "Seçim kaydedildi: bobin {{liste}} — sürüş başlatılınca karta uygulanır.").
Destek / veteriner notu okuyup ekranda bu cümleyi arar.
SÖZLEŞME: başlatıcı alıntısı katalogdaki metinle BİREBİR (TR + EN); değeri yer tutuculu olan Kontrol notu tırnaksız anlatılır. (Genel
"her alıntı katalogda birebir" kapısı denendi: "Aktif · 0 dk", "Yoğunluk —" gibi meşru BİLEŞİK ekran alıntılarını da reddediyor → kapsam
dışı, SURUM-243 adayı.)

R4-D.6 (2.4.2 incelemesi, Araç / süreç): kapı YALNIZ 2.4.1 notuna bakıyordu → 2.4.2'den sonraki notlarda aynı kusur görülmezdi (kör kapı).
Artık `versions.json`'daki GÜNCEL sürümün notu da (başlatıcı + uygulama, TR + EN; CHANGELOG başlatıcı bölümü) denetlenir: başlatıcı notundaki
her tırnaklı alıntı başlatıcı kataloğunda BİREBİR geçer; bilinen yanlış alıntılar hiçbir güncel notta yoktur.

DS-18 (INC-M-2): 2.4.3'ün başlatıcı notunda tırnaklı metin yok → kapı BOŞ kümede yeşildi. Artık uygulama ve telefon notlarının alıntıları da
ölçülür (arayüz + başlatıcı kataloğunda birebir ya da `BILESIK_ALINTILAR`'da gerekçeli) ve hiç alıntı ölçülmediyse kapı KIRMIZI.
"""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import i18n_helper as iy
from pemf_testkit import kok

KOK = kok()
ESKI = {
    "tr": ("Güncelleniyor — uygulama birazdan yeniden açılacak", "kaydedildi, başlatınca uygulanır"),
    "en": ("Updating — the app will reopen shortly", "saved, applied at start"),
}
BASLATICI = {"tr": "Lütfen bekleyin — yeni sürüm kuruluyor", "en": "Please wait — the new version is being installed"}


def _notlar() -> dict:
    return json.loads((KOK / "docs" / "release_notes.json").read_text(encoding="utf-8"))


def _surumler() -> dict:
    v = json.loads((KOK / "tools" / "version" / "versions.json").read_text(encoding="utf-8"))
    return {"launcher": v["launcher"], "app": v["backend"]}


# Düz ya da tipografik çift tırnak; tek tırnak (kesme işareti) alıntı sayılmaz.
_TIRNAK = re.compile(r'["“”]([^"“”\n]{1,160})["“”]')


def _changelog_bolumu(surum: str) -> str:
    t = (KOK / "docs/CHANGELOG.md").read_text(encoding="utf-8")
    bas = t.index(f"## launcher {surum}")
    son = t.find("\n## launcher ", bas + 1)
    return t[bas : son if son != -1 else len(t)]


def _changelog_241() -> str:
    t = (KOK / "docs/CHANGELOG.md").read_text(encoding="utf-8")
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


#: Katalogda tek değer olarak BULUNMAYAN meşru alıntılar → nedeni. Yeni satır ancak ekranda görülerek eklenir.
BILESIK_ALINTILAR: dict[str, str] = {
    "her cihazla yeniden eşleştirin": "2.4.3 notu 2.4.2 notunun kendi cümlesini düzeltiyor",
    "pair again with each device": "aynısı, İngilizce",
    "Akıllı Teşhis": "2.4.3'te değişen menü adının ESKİSİ (yenisi yanında yazıyor)",
    "Smart Diagnosis": "aynısı, İngilizce",
}


def _ekran_metinleri(dil: str) -> list[str]:
    return [str(v) for yuzey in ("launcher", "arayuz") for v in iy.katalog(yuzey, dil).values()]


def olmayan_alintilar(metin: str, ekran: list[str], izinli=()) -> tuple[int, list[str]]:
    """→ (ölçülen alıntı sayısı, ekranda olmayan alıntılar)."""
    alintilar = _TIRNAK.findall(metin)
    return len(alintilar), [q for q in alintilar if q not in izinli and not any(q in v for v in ekran)]


def _guncel_notlar(dil: str) -> tuple[str, str]:
    alan = "notes" if dil == "tr" else "notes_en"
    s, n = _surumler(), _notlar()
    for kanal in ("launcher", "app"):
        assert s[kanal] in n[kanal] and (n[kanal][s[kanal]].get(alan) or "").strip(), (
            f"versions.json {kanal} {s[kanal]} için {dil} sürüm notu yok (docs/release_notes.json)"
        )
    return n["launcher"][s["launcher"]][alan], n["app"][s["app"]][alan]


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_R4D6_GUNCEL_surumun_baslatici_alintilari_katalogda_BIREBIR(dil):
    baslatici, _ = _guncel_notlar(dil)
    katalog = [str(v) for v in iy.katalog("launcher", dil).values()]
    eksik = [q for q in _TIRNAK.findall(baslatici) if not any(q in v for v in katalog)]
    assert not eksik, f"{dil}: güncel başlatıcı notu ekranda OLMAYAN metni alıntılıyor (R4-D.6): {eksik}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_DS18_GUNCEL_notlarin_BUTUN_alintilari_ekranda_VAR_ve_en_az_biri_olculdu(dil):
    alan = "notes" if dil == "tr" else "notes_en"
    telefon = json.loads((KOK / "tools" / "version" / "versions.json").read_text(encoding="utf-8"))["mobile"]["name"]
    metin = "\n".join([*_guncel_notlar(dil), _notlar()["mobile"][telefon][alan]])
    sayi, eksik = olmayan_alintilar(metin, _ekran_metinleri(dil), BILESIK_ALINTILAR)
    assert sayi, f"{dil}: güncel notlarda hiç alıntı ölçülmedi — kapı boş kümede yeşil kalırdı"
    assert not eksik, f"{dil}: güncel sürüm notu ekranda OLMAYAN metni alıntılıyor: {eksik}"


def test_DS18_alinti_olcumu_YOKLUGU_ve_YANLISI_gorur():
    assert olmayan_alintilar("tırnaksız not", ["Onar"]) == (0, [])
    assert olmayan_alintilar('"Onar" ve "Yok böyle"', ["Kurulumu Onar"]) == (2, ["Yok böyle"])
    assert olmayan_alintilar('"Aktif · 0 dk"', ["Aktif"], {"Aktif · 0 dk": "bileşik"}) == (1, [])


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_R4D6_GUNCEL_notlarda_bilinen_YANLIS_alinti_yok(dil):
    metinler = list(_guncel_notlar(dil))
    if dil == "tr":
        metinler.append(_changelog_bolumu(_surumler()["launcher"]))
    for eski in ESKI[dil]:
        assert not any(eski in m for m in metinler), f"{dil}: güncel notta ekranda olmayan alıntı: {eski!r}"


def test_R4D6_tirnak_ayiklayici_DUZ_ve_TIPOGRAFIK():
    assert _TIRNAK.findall('a "Onar" b “Önbelleği temizle” c it\'s') == ["Onar", "Önbelleği temizle"]

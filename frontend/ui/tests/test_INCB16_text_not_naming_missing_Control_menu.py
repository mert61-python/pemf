# -*- coding: utf-8 -*-
"""INC-B-16 (R4a5-MET-2 / X1, Y644 + Y652 R4a6-X-2) — yapay zekâ metinleri kullanıcıya menüde OLMAYAN "Kontrol" ekranını / sekmesini
tarif etmez; menüdeki GERÇEK adı söyler ("Seans" · araştırmada "Deney (AI Pro)").

ÖLÇÜLEN (0693d1b5): UX-072 menüyü "Seans" / "Deney (AI Pro)" yaptı; ama arayüz `ai.kopru.etiket` / `ai.kopru.metin` ("Kontrol ekranına
git", "→ Kontrol"), sunucunun ODAK "sürülmedi" iletileri (`ai.pro.odak.engel.{modelKipUyumsuz, surusKipiDegisti, surusKipiKarma,
tekYonluEgriBozuk, tekYonluEgriYok}` — "Kontrol sekmesinde Sürüş Kipi'nde …") ve kabin kurulum kılavuzu ("Kontrol → AI Pro") olmayan
yolu söylüyordu. Y644 kararı: araştırmacıya özel metin "Deney (AI Pro)"; kişi ayrımı yoksa "Seans (araştırmada Deney) ekranı".

KAPI: (1) arayüz `ai.json` (`gecmis.*` D'nin) + sunucu `ai.*` + `session.json` `aiProMod.*` içinde eski yol kalıbı geçen her anahtar
YALNIZ aşağıdaki KRİTİK listede olabilir — liste YALNIZ KÜÇÜLÜR ve INC-D-79 (Y723) ile BOŞALDI (11 kritik metin D:G6b'de düzeldi). (2) düzeltilen anahtarlar menünün GERÇEK adını arayüz
kataloğundan (`kabuk.menu.deney` / `kabuk.menu.seans`) okuyarak içerir — menü yeniden adlandırılırsa kapı kırmızı olur, metin bayatlamaz.
(3) `backend/ai/src/pemf_ai/CABIN_SETUP_GUIDE.md` eski yolu anmaz, gerçek adı anar.
"""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import kok

KOK = kok()
ESKI = {
    "tr": re.compile(r"Kontrol (ekran|sekme)|Kontrol →|→ Kontrol\b|Kontrol'ü"),
    "en": re.compile(r"Control (screen|tab)|Control →|→ Control\b"),
}
#: D'nin (kritik) değerleri — B dokunamaz; KRİTİK-ADAY raporda (`YAYIN-243-SERIT-B.md` G5b-4a). YALNIZ KÜÇÜLÜR.
KRITIK_BEKLEYEN: frozenset = frozenset()  # INC-D-79 (D:G6b): 11 metnin hepsi düzeldi
#: INC-D-79 — düzelen 11 kritik metin → menüdeki hangi ad(lar)ı söylemeli ("deney" araştırma, "seans" hekim; kişi ayrımı yoksa ikisi).
KRITIK_DUZELEN = {
    ("arayuz", "ai.kopru.ipucu"): ("deney",),
    ("arayuz", "ai.ortak.otonomOnayArastirma"): ("deney",),
    ("arayuz", "ai.ortak.otonomOnayHekim"): ("seans",),
    ("arayuz", "ai.otonom.ipucu"): ("seans", "deney"),
    ("arayuz", "ai.otonom.yayinDurduNot"): ("seans", "deney"),
    ("arayuz", "ai.pro.baslatKapali.mobil"): ("deney",),
    ("arayuz", "ai.pro.kediSurusKapali"): ("seans",),
    ("arayuz", "ai.pro.not.arastirmaMobil"): ("deney",),
    ("arayuz", "ai.pro.uyari.kabinKamerasiGovde"): ("deney",),
    ("sunucu", "ai.pro.hata.kediSurusKapali"): ("seans",),
    ("sunucu", "ai.pro.hata.otonomFgsOnay"): ("seans", "deney"),
}
ODAK = ("modelKipUyumsuz", "surusKipiDegisti", "surusKipiKarma", "tekYonluEgriBozuk", "tekYonluEgriYok")


def _oku(yol: str) -> dict:
    return json.loads((KOK / yol).read_text(encoding="utf-8"))


def _duz(d: dict, onek: str = ""):
    for a, b in d.items():
        q = f"{onek}.{a}" if onek else a
        if isinstance(b, dict):
            yield from _duz(b, q)
        elif isinstance(b, str):
            yield q, b


def _deger(katalog: dict, anahtar: str) -> str:
    x = katalog
    for parca in anahtar.split("."):
        x = x[parca]
    assert isinstance(x, str), anahtar
    return x


def _menu(dil: str, ad: str) -> str:
    return _deger(_oku(f"frontend/ui/src/i18n/{dil}/shell.json"), f"menu.{ad}")


def _eski_yol_gecenler(dil: str) -> set:
    bulunan = set()
    ui = _oku(f"frontend/ui/src/i18n/{dil}/ai.json")
    for a, b in _duz(ui):
        if not a.startswith("gecmis.") and ESKI[dil].search(b):
            bulunan.add(("arayuz", "ai." + a))
    seans = _oku(f"frontend/ui/src/i18n/{dil}/session.json").get("aiProMod", {})
    for a, b in _duz(seans, "seans.aiProMod"):
        if ESKI[dil].search(b):
            bulunan.add(("arayuz", a))
    be = _oku(f"backend/server/src/pemf_backend/i18n/{dil}.json").get("ai", {})
    for a, b in _duz(be, "ai"):
        if ESKI[dil].search(b):
            bulunan.add(("sunucu", a))
    return bulunan


def test_INCB16_kapinin_kendisi_korlesmez_menu_adlari_ve_kalip():
    assert _menu("tr", "deney") == "Deney (AI Pro)" and _menu("en", "deney") == "Experiment (AI Pro)"
    assert _menu("tr", "seans") == "Seans" and _menu("en", "seans") == "Session"
    assert ESKI["tr"].search("bu düğme yalnız Kontrol ekranını açar")
    assert ESKI["tr"].search("Kontrol sekmesinde Sürüş Kipi")
    assert ESKI["en"].search("go to the Control screen")
    assert not ESKI["tr"].search("Seans Kontrol Merkezi"), "kalıp sayfa başlığını yakalamaz (menü yolu değil)"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCB16_eski_Kontrol_yolu_YALNIZ_kritik_bekleyenlerde(dil):
    fazla = sorted(_eski_yol_gecenler(dil) - KRITIK_BEKLEYEN)
    assert not fazla, (
        f"{dil}: kritik OLMAYAN metin menüde olmayan Kontrol yolunu söylüyor (menüdeki gerçek adı yazın): {fazla}"
    )


def test_INCB16_kritik_bekleyen_liste_YALNIZ_KUCULUR():
    kritik = {(x["yuzey"], x["anahtar"]) for x in _oku("tools/i18n/critical-keys.json")["anahtarlar"]}
    kritik_degil = sorted(KRITIK_BEKLEYEN - kritik)
    assert not kritik_degil, f"listede kritik OLMAYAN anahtar var — B düzeltmeli, listeden çıkar: {kritik_degil}"
    hala = _eski_yol_gecenler("tr") | _eski_yol_gecenler("en")
    duzelen = sorted(KRITIK_BEKLEYEN - hala)
    assert not duzelen, f"D düzeltti — bu anahtarları KRITIK_BEKLEYEN'den çıkarın: {duzelen}"


@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize(("yuzey", "anahtar"), sorted(KRITIK_DUZELEN), ids=lambda x: x)
def test_KRITIK_INCD79_kritik_metin_GERCEK_menu_adini_soyler(yuzey, anahtar, dil):
    if yuzey == "arayuz":
        metin = _deger(_oku(f"frontend/ui/src/i18n/{dil}/ai.json"), anahtar.removeprefix("ai."))
    else:
        metin = _deger(_oku(f"backend/server/src/pemf_backend/i18n/{dil}.json"), anahtar)
    adlar = KRITIK_DUZELEN[(yuzey, anahtar)]
    for ad in adlar:
        beklenen = _menu(dil, ad)
        if len(adlar) > 1:  # "Seans (araştırmada Deney)": menü adının parantezsiz kısmı
            beklenen = beklenen.split(" (")[0]
        assert beklenen in metin, f"{dil} {anahtar}: menüdeki {beklenen!r} adını söylemiyor: {metin!r}"
    assert not ESKI[dil].search(metin), metin


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCB16_AI_Pro_koprusu_GERCEK_menu_adini_soyler(dil):
    ui = _oku(f"frontend/ui/src/i18n/{dil}/ai.json")
    deney = _menu(dil, "deney")
    for anahtar in ("kopru.etiket", "kopru.metin"):
        assert deney in _deger(ui, anahtar), (
            f"{dil} ai.{anahtar}: araştırma köprüsü menüdeki adı ({deney!r}) söylemiyor"
        )


@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("kod", ODAK)
def test_INCB16_ODAK_surulmedi_iletisi_GERCEK_ekran_adini_soyler(kod, dil):
    metin = _deger(_oku(f"backend/server/src/pemf_backend/i18n/{dil}.json"), f"ai.pro.odak.engel.{kod}")
    assert _menu(dil, "seans") in metin and _menu(dil, "deney").split(" (")[0] in metin, (
        f"{dil} {kod}: kişi ayrımı olmayan sunucu iletisi 'Seans (araştırmada Deney)' yolunu söylemeli: {metin!r}"
    )
    bolum = _oku(f"frontend/ui/src/i18n/{dil}/control.json")["surus"]["baslik"]
    assert bolum in metin, f"{dil} {kod}: eylemin yeri ({bolum!r}, ekrandaki bölüm adı) kayboldu: {metin!r}"


def test_INCB16_kabin_kurulum_kilavuzu_GERCEK_menu_adini_soyler():
    metin = (KOK / "backend/ai/src/pemf_ai" / "CABIN_SETUP_GUIDE.md").read_text(encoding="utf-8")
    assert "Kontrol → AI Pro" not in metin
    assert metin.count("Deney (AI Pro) → AI Pro") >= 3, (
        "ölçüm yordamı 2. adım + madde 5 + 6 menüdeki gerçek yolu söylemeli"
    )
    adim2 = next(s for s in metin.splitlines() if s.startswith("2. ") and "Petri Kuyu" in s)
    assert "Deney (AI Pro) → AI Pro" in adim2, (
        f"INC-B-36 X2 (Y691): ekran son sekmede açılır — sekme basamağı da yazılmalı: {adim2!r}"
    )
    assert "**Servis** ▸ **Kalibre et**" in metin and "**Kabini hazırla**" in metin, (
        "kalibrasyon adımı kartın bugünkü düğmelerini söylemeli"
    )
    assert "GİZLİDİR" in metin and "kalibrasyonun kamerası değilken" in metin, (
        "kabin kamerası kartının görünürlük kuralı (INC-B-18 / 28)"
    )

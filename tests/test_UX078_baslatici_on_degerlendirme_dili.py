# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-078 (başlatıcı kısmı) — LISTE-243-TAMAM (Y562, sahip "hepsi önerilen"; karar 8).

UX-061: profil kartı açıklamaları içerikle uyuşmuyordu — Evcil Hayvan Sahibi "Kedi teşhis modelleri — hastalık, ORGAN, görüntü, ses"
(o profilde organ modeli yok), Veteriner "Klinik teşhis + seans". Önerilen (sahip onaylı): Ev sahibi "Telefonla kedinizin yüzünden /
sesinden ön değerlendirme", Veteriner "Cihazla seans + klinik analizler".

UX-078: "Teşhis" dili ("Akıllı Teşhis", "teşhis platformu", "ön-teşhis") uyarının ("ön değerlendirmedir, kesin tanı değildir") tersini
söylüyordu → "Yapay zekâ ile ön değerlendirme"; uygulamanın yeni menü adları: veteriner / araştırma "Yapay zekâ", ev sahibi "Kedim"
(A:G5-K, `kabuk.json`). Terim (A:G5-K `i18n/terimler.json`): "ön değerlendirme" ↔ "preliminary assessment"; "diagnosis" yazılmaz.
Yalnız "kesin tanı için veterinere danışın" uyarısı (tanı İDDİASI değil, tersi) kalır.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]


def _ui(dil: str) -> dict:
    return json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]


def _degerler(d, yol=""):
    if isinstance(d, dict):
        for k, v in d.items():
            yield from _degerler(v, f"{yol}.{k}" if yol else k)
    else:
        yield yol, str(d)


# ── UX-078 (başlatıcı) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

# Tanı İDDİASI olmayan, tersine "kesin tanı için veterinere danışın" diyen uyarı — kalır.
_UYARI = {"tr": "kesin tanı için", "en": "for a definitive diagnosis"}


@pytest.mark.parametrize("dil,desen", [("tr", r"(?i)teşhis|teşhıs"), ("en", r"(?i)diagnos")])
def test_KRITIK_UX078_baslatici_katalogunda_TESHIS_dili_YOK(dil, desen):
    kalan = [(y, v) for y, v in _degerler(_ui(dil)) if re.search(desen, v.replace(_UYARI[dil], ""))]
    assert not kalan, f"UX-078: başlatıcıda tanı iddiası ('teşhis' / 'diagnosis') kaldı: {kalan}"


def test_KRITIK_UX078_on_degerlendirme_TERIMI_iki_dilde_ESLESIR():
    """K-4 terim çifti (A:G5-K `i18n/terimler.json`): TR'de "ön değerlendirme" geçen her değerin EN'inde "preliminary assessment"."""
    tr, en = dict(_degerler(_ui("tr"))), dict(_degerler(_ui("en")))
    tr_gecen = [y for y, v in tr.items() if "ön değerlendirme" in v.lower()]
    assert len(tr_gecen) >= 4, f"ön değerlendirme dili yayılmadı: {tr_gecen}"
    eksik = [y for y in tr_gecen if "preliminary assessment" not in en[y].lower()]
    assert not eksik, f"EN karşılığı 'preliminary assessment' değil: {[(y, en[y]) for y in eksik]}"


@pytest.mark.parametrize(
    "dil,ev,yz",
    [("tr", "‘Kedim’", "‘Yapay zekâ’"), ("en", "‘My cat’", "‘AI’")],
)
def test_UX078_kilavuz_UYGULAMANIN_yeni_menu_adlarini_anar(dil, ev, yz):
    p = _ui(dil)["kilavuz"]["profiles"]
    assert ev in p["p01"]["use"]["u02"], p["p01"]["use"]["u02"]
    assert yz in p["p03"]["use"]["u02"], p["p03"]["use"]["u02"]
    assert "Akıllı" not in p["p01"]["use"]["u02"] + p["p03"]["use"]["u02"]
    assert "Smart" not in p["p01"]["use"]["u02"] + p["p03"]["use"]["u02"]


def test_UX078_HTML_varsayilan_slogan_katalogla_AYNI():
    """JS çalışmadan önce görünen HTML varsayılanı da yeni dilde (bayat "teşhis platformu" bir an bile görünmez)."""
    h = (KOK / "launcher" / "app" / "ui" / "index.html").read_text(encoding="utf-8")
    m = re.search(r'<p id="tagline">([^<]*)</p>', h)
    assert m and m.group(1) == _ui("tr")["tagline"], m and m.group(1)


# ── INC-C-25 (R4a-2 R4a2-X-2 + R4a2-TD-4): kılavuzun kullanım adımlarındaki ‘…’ menü adları UYGULAMANIN menü kataloğundan
# (`apps/ui/src/i18n/<dil>/kabuk.json` `menu.*`, A şeridinin kaynağı) okunur — sabit dizgi değil. Veteriner adımı (p02.u04) seansı
# ‘Geçmiş’ / ‘History’ ile izlemeyi söylüyordu: geniş pencerede böyle bir menü YOK, dar pencerede (ray, UX-108) o kısa ad AI Geçmişi'nin.
def _menu_adlari(dil: str) -> set[str]:
    kabuk = json.loads((KOK / "apps" / "ui" / "src" / "i18n" / dil / "kabuk.json").read_text(encoding="utf-8"))
    return {v for k, v in kabuk["menu"].items() if not k.startswith(("kisa", "dahaFazla", "digerEkranlar"))}


_TIRNAK = re.compile("\u2018([^\u2019]+)\u2019")


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C25_kilavuz_kullanim_adimlarindaki_menu_adlari_UYGULAMA_katalogunda_VAR(dil):
    menu = _menu_adlari(dil)
    assert {"Kedim", "Seans Geçmişi", "AI Geçmişi"} <= menu or {"My cat", "Session History", "AI History"} <= menu, menu
    p = _ui(dil)["kilavuz"]["profiles"]
    yok = []
    for prof, govde in p.items():
        metinler = [("does", govde.get("does", ""))] + [
            (u, v) for u, v in govde["use"].items() if u != "u01"
        ]  # u01 = profil adı
        for yer, metin in metinler:
            yok += [(f"{prof}.{yer}", ad) for ad in _TIRNAK.findall(metin) if ad not in menu]
    assert not yok, f"INC-C-25: kılavuz uygulamada OLMAYAN menü adını anıyor (kabuk.json menu.*): {yok}"


@pytest.mark.parametrize(
    "dil,anahtarlar",
    [("tr", ("sensorler", "seansGecmisi", "raporlar")), ("en", ("sensorler", "seansGecmisi", "raporlar"))],
)
def test_INC_C25_veteriner_seansi_SEANS_GECMISI_ile_izler(dil, anahtarlar):
    kabuk = json.loads((KOK / "apps" / "ui" / "src" / "i18n" / dil / "kabuk.json").read_text(encoding="utf-8"))["menu"]
    u04 = _ui(dil)["kilavuz"]["profiles"]["p02"]["use"]["u04"]
    assert [kabuk[k] for k in anahtarlar] == _TIRNAK.findall(u04), u04

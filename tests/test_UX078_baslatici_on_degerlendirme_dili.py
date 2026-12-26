# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-078 (başlatıcı kısmı) — LISTE-243-TAMAM (Y562, sahip "hepsi önerilen"; karar 8).

UX-061: profil kartı açıklamaları içerikle uyuşmuyordu — Evcil Hayvan Sahibi "Kedi teşhis modelleri — hastalık, ORGAN, görüntü, ses"
(o profilde organ modeli yok), Veteriner "Klinik teşhis + seans". Önerilen (sahip onaylı): Ev sahibi "Telefonla kedinizin yüzünden /
sesinden ön değerlendirme", Veteriner "Cihazla seans + klinik analizler".

UX-078: "Teşhis" dili ("Akıllı Teşhis", "teşhis platformu", "ön-teşhis") uyarının ("ön değerlendirmedir, kesin tanı değildir") tersini
söylüyordu → "Yapay zekâ ile ön değerlendirme"; uygulamanın yeni menü adları: veteriner / araştırma "Yapay zekâ", ev sahibi "Kedim"
(A:G5-K, `kabuk.json`). Terim (A:G5-K `tools/i18n/terimler.json`): "ön değerlendirme" ↔ "preliminary assessment"; "diagnosis" yazılmaz.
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
    """K-4 terim çifti (A:G5-K `tools/i18n/terimler.json`): TR'de "ön değerlendirme" geçen her değerin EN'inde "preliminary assessment"."""
    tr, en = dict(_degerler(_ui("tr"))), dict(_degerler(_ui("en")))
    tr_gecen = [y for y, v in tr.items() if "ön değerlendirme" in v.lower()]
    assert len(tr_gecen) >= 4, f"ön değerlendirme dili yayılmadı: {tr_gecen}"
    eksik = [y for y in tr_gecen if "preliminary assessment" not in en[y].lower()]
    assert not eksik, f"EN karşılığı 'preliminary assessment' değil: {[(y, en[y]) for y in eksik]}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_UX078_kilavuz_UYGULAMANIN_yeni_menu_adlarini_anar(dil):
    # INC-C-26: adlar sabit dizgi değil — profilin yapay zekâ öğesinin GERÇEK etiketi (ev sahibi "Kedim", araştırma A:G5b-1a'dan beri "Analizler").
    m = _kabuk(dil)["menu"]
    ev, yz = f"‘{m[_menu_anahtarlari('home')['ai']]}’", f"‘{m[_menu_anahtarlari('research')['ai']]}’"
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


# ── INC-C-25 (R4a-2 R4a2-X-2 + R4a2-TD-4) + INC-C-26 (Y638, erken inceleme A:G5b-1a G5B1A-M1 / G5b1a-X1): kılavuzun kullanım adımlarındaki
# ‘…’ menü adları UYGULAMANIN menüsünden okunur — sabit dizgi değil. INC-C-26: tüm `kabuk.json menu.*` değerlerine bakmak KÖRDÜ (A:G5b-1a
# menüyü yeniden adlandırdı — Kontrol → Seans / araştırmada Deney (AI Pro), Seans Geçmişi + AI Geçmişi → tek Geçmiş › Seanslar / Analizler,
# araştırmada Yapay zekâ → Analizler — eski anahtarlar ÖLÜ kaldı, kapı yeşil kaldı). Artık: AppShell `navOgeleri`nin GERÇEKTEN kullandığı
# anahtar, PROFİLE göre (ternary'ler profilin bayraklarıyla çözülür) + `config/access.ts` ROUTE_ACCESS ile görünür olanlar + Geçmiş sekmeleri.
_APPSHELL = KOK / "frontend" / "ui" / "src" / "components" / "ui" / "AppShell.tsx"
_ACCESS = KOK / "frontend" / "ui" / "src" / "config" / "access.ts"
#: kılavuz profil anahtarı → (kip, evSahibi, arastirma)
_PROFIL = {
    "home": ("pet_owner", True, False),
    "vet": ("veterinarian", False, False),
    "research": ("researcher", False, True),
}


def _kabuk(dil: str) -> dict:
    return json.loads((KOK / "frontend" / "ui" / "src" / "i18n" / dil / "kabuk.json").read_text(encoding="utf-8"))


def _ternary(ifade: str, bayrak: dict) -> str:
    """`a ? t("kabuk.menu.X") : b ? t(...) : t(...)` → profilin bayraklarıyla seçilen menü anahtarı."""
    ifade = ifade.strip()
    for i, c in enumerate(ifade):
        if c == "?":
            ic = 0
            for j in range(i + 1, len(ifade)):
                if ifade[j] == "?":
                    ic += 1
                elif ifade[j] == ":":
                    if ic == 0:
                        kosul = ifade[:i].strip()
                        assert kosul in bayrak, f"bilinmeyen menü koşulu: {kosul}"
                        return _ternary(ifade[i + 1 : j] if bayrak[kosul] else ifade[j + 1 :], bayrak)
                    ic -= 1
            raise AssertionError(f"eşsiz ?: {ifade}")
    m = re.fullmatch(r't\("kabuk\.menu\.(\w+)"\)', ifade)
    assert m, f"menü etiketi çözülemedi: {ifade}"
    return m.group(1)


def _menu_anahtarlari(profil: str) -> dict[str, str]:
    """Profilin GÖRÜNÜR menü öğeleri: rota → `kabuk.menu.*` anahtarı (AppShell navOgeleri + ROUTE_ACCESS)."""
    kip, ev, ar = _PROFIL[profil]
    h = _APPSHELL.read_text(encoding="utf-8")
    blok = h[h.index("const navOgeleri = (") :]
    blok = blok[: blok.index("];")]
    ogeler = re.findall(r'\{ key: "(\w+)", label: (.+?), icon: \w+ \}', blok)
    assert len(ogeler) >= 8, f"navOgeleri ayrıştırılamadı: {ogeler}"
    a = _ACCESS.read_text(encoding="utf-8")
    ra = a[a.index("export const ROUTE_ACCESS") :]
    erisim = re.search(rf"{kip}:\s*\[([^\]]*)\]", ra[: ra.index("};")])
    assert erisim, kip
    gorunur = set(re.findall(r'"(\w+)"', erisim.group(1)))
    return {k: _ternary(ifade, {"evSahibi": ev, "arastirma": ar}) for k, ifade in ogeler if k in gorunur}


def _gecmis_sekmeleri(profil: str, dil: str) -> set[str]:
    """Geçmiş'in sekme adları (GecmisScreen: seanslar · araştırmada analizler / ötekilerde yapayZeka) — ‘Geçmiş’ › ‘…’ yolu için."""
    kip, _, ar = _PROFIL[profil]
    a = _ACCESS.read_text(encoding="utf-8")
    gs = a[a.index("export const GECMIS_SEKMELERI") :]
    sek = re.findall(r'"(\w+)"', re.search(rf"{kip}:\s*\[([^\]]*)\]", gs[: gs.index("};")]).group(1))
    g = _kabuk(dil)["gecmis"]
    return {g["seanslar"] if s == "seanslar" else g["analizler"] if ar else g["yapayZeka"] for s in sek}


def _menu_adlari(profil: str, dil: str) -> set[str]:
    m = _kabuk(dil)["menu"]
    return {m[k] for k in _menu_anahtarlari(profil).values()} | _gecmis_sekmeleri(profil, dil)


_TIRNAK = re.compile("\u2018([^\u2019]+)\u2019")
#: art arda yol: ‘A’ › ‘B’ (tek ad da bir yoldur)
_YOL = re.compile("\u2018[^\u2019]+\u2019(?: \u203a \u2018[^\u2019]+\u2019)*")


def _ust_duzey(profil: str) -> set[str]:
    """Kenar çubuğunda DOĞRUDAN duran rotalar (AppShell MENU_DUZENI `ana`) — ötekiler ‘Daha Fazla’ altında (UX-072)."""
    h = _APPSHELL.read_text(encoding="utf-8")
    blok = h[h.index("const MENU_DUZENI") :]
    blok = blok[: blok.index("\n};")]
    m = re.search(rf"{'evSahibi' if _PROFIL[profil][1] else 'klinik'}:\s*\{{\s*ana:\s*\[([^\]]*)\]", blok)
    assert m, f"MENU_DUZENI ayrıştırılamadı: {blok[:200]}"
    return set(re.findall(r'"(\w+)"', m.group(1)))


def _yol_dogru_mu(profil: str, dil: str, yol: list[str]) -> bool:
    """Kılavuzdaki ‘A’ › ‘B’ yolu uygulamada GERÇEKTEN o basamaklarla mı gidiliyor?"""
    m, menu, ana = _kabuk(dil)["menu"], _menu_anahtarlari(profil), _ust_duzey(profil)
    ust = {m[a] for r, a in menu.items() if r in ana}
    alt = {m[a] for r, a in menu.items() if r not in ana}
    if yol[0] in ust:
        return len(yol) == 1 or (
            len(yol) == 2 and yol[0] == m[menu["gecmis"]] and yol[1] in _gecmis_sekmeleri(profil, dil)
        )
    return len(yol) == 2 and yol[0] == m["dahaFazla"] and yol[1] in alt


def test_INC_C26_menu_cozucu_A_menusunu_PROFILE_gore_okur():
    """Çözücünün kendisi: üç profilin yapay zekâ / seans öğesi ayrı anahtara çözülür; menünün kullanmadığı ad kümeye girmez."""
    vet, ar, ev = _menu_anahtarlari("vet"), _menu_anahtarlari("research"), _menu_anahtarlari("home")
    assert ev["ai"] == "kedim" and "control" not in ev, ev
    assert vet["ai"] != ar["ai"] and vet["control"] != ar["control"], (vet, ar)
    # INC-C-29 (X-4): INC-A-29 ölü anahtarları sildi → "ölü anahtar kalmış mı" değil, eski adların çözülen kümede OLMADIĞI sınanır; çözücü bütün
    # `menu.*` anahtarlarını dönmez (menü öğesi olmayan ‘Daha Fazla’ başlığı kümede değil — eski KÖR kapı buydu).
    cozulen = {k for p in _PROFIL for k in _menu_anahtarlari(p).values()}
    assert not cozulen & {"kontrol", "seansGecmisi", "aiGecmisi", "dahaFazla"}, cozulen
    # INC-C-29 (D3 / C-P2): üst düzey / ‘Daha Fazla’ ayrımı da uygulamadan okunur
    assert {"control", "patients", "gecmis"} <= _ust_duzey("vet") and not {"sensors", "kpi"} & _ust_duzey("vet"), (
        _ust_duzey("vet")
    )
    assert _yol_dogru_mu("vet", "tr", ["Daha Fazla", "Raporlar"]) and not _yol_dogru_mu("vet", "tr", ["Raporlar"])
    assert not _yol_dogru_mu("vet", "tr", ["Daha Fazla", "Hastalar"]) and not _yol_dogru_mu(
        "vet", "tr", ["Hastalar", "Seanslar"]
    )


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C25_C26_kilavuz_kullanim_adimlarindaki_menu_adlari_UYGULAMANIN_profil_menusunde_VAR(dil):
    p = _ui(dil)["kilavuz"]["profiles"]
    yok = []
    for prof, govde in p.items():
        menu = _menu_adlari(govde["key"], dil) | {_kabuk(dil)["menu"]["dahaFazla"]}  # yolu bir sonraki test denetler
        metinler = [("does", govde.get("does", ""))] + [
            (u, v) for u, v in govde["use"].items() if u != "u01"
        ]  # u01 = profil adı
        for yer, metin in metinler:
            yok += [(f"{prof}.{yer}", ad) for ad in _TIRNAK.findall(metin) if ad not in menu]
    assert not yok, (
        f"INC-C-26: kılavuz bu profilin menüsünde OLMAYAN adı anıyor (AppShell navOgeleri / ROUTE_ACCESS): {yok}"
    )


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INC_C26_veteriner_seansi_GECMIS_SEANSLAR_ile_izler(dil):
    m, g = _kabuk(dil)["menu"], _kabuk(dil)["gecmis"]
    vet = _menu_anahtarlari("vet")
    u04 = _ui(dil)["kilavuz"]["profiles"]["p02"]["use"]["u04"]
    beklenen = [m["dahaFazla"], m[vet["sensors"]], m[vet["gecmis"]], g["seanslar"], m["dahaFazla"], m[vet["kpi"]]]
    assert _TIRNAK.findall(u04) == beklenen, u04


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C29_D3_kilavuz_adimlarindaki_YOL_uygulamadaki_BASAMAKLARLA_ayni(dil):
    """C:G5b-6a D3 / C-P2: aynı adım ‘Geçmiş’ › ‘Seanslar’ derken ‘Sensörler’ / ‘Raporlar’ı üst düzeyde anıyordu; ikisi kenar çubuğunda
    ‘Daha Fazla’ altında (UX-072) — hekim aradığı adı menüde görmüyordu."""
    yanlis, sayi = [], 0
    for prof, govde in _ui(dil)["kilavuz"]["profiles"].items():
        for u, v in govde["use"].items():
            if u == "u01":  # profil adı
                continue
            for ham in _YOL.findall(v):
                sayi += 1
                if not _yol_dogru_mu(govde["key"], dil, _TIRNAK.findall(ham)):
                    yanlis.append((f"{prof}.{u}", ham))
    assert sayi >= 8, f"kılavuz yolları okunamadı ({sayi})"
    assert not yanlis, f"INC-C-29: kılavuzdaki yol uygulamadaki basamaklarla gitmiyor: {yanlis}"


# ── INC-C-30 (R4a-6 X-1): araştırma profili veterinerle AYNI cihaz ekranlarına erişir (access.ts, sahip kararı 2026-08-06; menüde ‘Deney (AI Pro)’)
# ama kılavuz "Cihaz İÇERMEZ" diyor, cihaza bağlanma bölümü yalnız "(Veteriner)" sayıyordu.
_CIHAZ_YOK = {
    "tr": r"(?i)cihaz\s+(?:İÇERMEZ|içermez|yok)",
    "en": r"(?i)(?:not include|without|no) an? ?device|no device",
}


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C30_CIHAZ_ekranina_erisen_profil_cihazsiz_ANLATILMAZ(dil):
    k = _ui(dil)["kilavuz"]
    cihazli = [g for g in k["profiles"].values() if "control" in _menu_anahtarlari(g["key"])]
    assert {g["key"] for g in cihazli} == {"vet", "research"}, [g["key"] for g in cihazli]
    for g in cihazli:
        assert not re.search(_CIHAZ_YOK[dil], g["does"]), (
            f"INC-C-30: {g['key']} profili cihazsız anlatılıyor: {g['does']}"
        )
        assert {"tr": "cihaz", "en": "device"}[dil] in g["does"], (
            f"{g['key']}: cihazla çalıştığı söylenmiyor: {g['does']}"
        )
    ad = {"tr": ("Veteriner", "Araştırma"), "en": ("Vet", "Research")}[dil]
    assert all(a in k["connectTitle"] for a in ad), (
        f"INC-C-30: cihaza bağlanma başlığı araştırmayı saymıyor: {k['connectTitle']}"
    )
    # INC-C-34 (6) TD-1: profil adının TAMAMI, sözcük başında aranır — "ara" parçası "bilgisayara"nın içinde de vardı, iddia eski TR metinle yeşildi.
    ilk = k["connect"].split(";")[0].lower()
    assert all(re.search(rf"\b{a.lower()}", ilk) for a in ad), (
        f"INC-C-30: bağlanma metni araştırmayı saymıyor: {k['connect']}"
    )
    ar = next(g for g in cihazli if g["key"] == "research")
    assert _TIRNAK.findall(ar["does"]) == [_kabuk(dil)["menu"][_menu_anahtarlari("research")["control"]]], ar["does"]


# ── INC-C-29 (X-2): aynı ileti telefonda ve başlatıcıda aynı sözle (TR ikisinde de "Cihaz hazırlanıyor…"; EN "getting ready" / "Preparing" ayrıydı)
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INC_C29_X2_cihaz_hazirlaniyor_iletisi_TELEFONLA_ayni_sozle(dil):
    a = json.loads((KOK / "frontend" / "ui" / "src" / "i18n" / dil / "ayarlar.json").read_text(encoding="utf-8"))
    tel = next(v for y, v in _degerler(a) if y.endswith("hazirlaniyorBaslik"))
    assert _ui(dil)["cihazHazirlaniyor"].startswith(tel), (tel, _ui(dil)["cihazHazirlaniyor"])

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-065 — LISTE-243-TAMAM (Y563, sahip "bunlara da bakalım"): başlatıcı turkuaz, uygulama mavi-mordu; iki ayrı ürün gibi duruyordu.

Tek kaynak uygulamanın `frontend/ui/src/theme/tokens.ts` belirteçleri. Başlatıcı düz HTML'dir (derleme adımı yok), belirteçleri içe aktaramaz;
değerler `:root`ta YAZILIDIR ve bu dosya ikisini kilitler: uygulamanın rengi değişirse başlatıcı da değişene dek KIRMIZI.
  · eşitlik — her `:root` rengi adı belli bir belirteç; dosyada belirteç dışı renk ve tanımsız değişken yok
  · karşıtlık — yazı ≥ 4,5 : 1, simge ≥ 3 : 1 (dolu düğmede beyaz yazı: UX-075 `primaryStrong`)
44 px hedefler ve "Ayarlar" paneli bu işte DEĞİŞMEZ (test_UX063_… / test_UX062_…)."""

from __future__ import annotations

import re
from pathlib import Path

import baslatici_sira_duzenegi as d
import pytest

KOK = Path(__file__).resolve().parents[1]
TOKENS = KOK / "frontend" / "ui" / "src" / "theme" / "tokens.ts"

#: `:root` değişkeni → tokens.ts yolu. Belirteçsiz değişken eklenemez (aşağıdaki küme eşitliği).
ESLEME = {
    "bg": "colors.bg",
    "bg2": "colors.bgAlt",
    "surface": "colors.panel",
    "surface2": "colors.panelSoft",
    "line": "colors.border",
    "fg": "colors.text",
    "muted": "colors.textMuted",
    "muted2": "colors.textSubtle",
    "primary": "colors.primary",
    "primary-strong": "colors.primaryStrong",
    "primary-l": "gradients.primary.0",
    "on-primary": "colors.white",
    "ok": "colors.success",
    "warn": "colors.warning",
    "err": "colors.danger",
    "err-l": "gradients.danger.0",
}
#: Renk olmayan ya da saydam türev değişkenler (saydam olanın üçlüsü de belirteçten — renk taraması denetler).
DIGER = {"radius", "grid", "primary-glow"}
ZEMINLER = ("bg", "bg2", "surface", "surface2")
HEX = r"#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])"
Renk = tuple[int, int, int]


def _uclu(hexli: str) -> Renk:
    h = hexli.lstrip("#")
    h = "".join(c * 2 for c in h) if len(h) in (3, 4) else h
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _belirtecler() -> dict[str, str]:
    """tokens.ts → {"colors.bg": "#121827", "gradients.primary.0": "#6EA0FF", …} (yorumlar atılır)."""
    ts = re.sub(r"/\*.*?\*/|//[^\n]*", "", TOKENS.read_text("utf-8"), flags=re.S)
    c: dict[str, str] = {}
    govde = re.search(r"export const colors = \{(.*?)\n\}", ts, re.S).group(1)
    for ad, deger in re.findall(rf'(\w+):\s*"({HEX})"', govde):
        c[f"colors.{ad}"] = deger
    govde = re.search(r"export const gradients = \{(.*?)\n\}", ts, re.S).group(1)
    for ad, bir, iki in re.findall(rf'(\w+):\s*\["({HEX})",\s*"({HEX})"\]', govde):
        c[f"gradients.{ad}.0"], c[f"gradients.{ad}.1"] = bir, iki
    return c


def _cam_uclusu() -> Renk:
    m = re.search(r'export const glass = \{\s*bg: "rgba\((\d+),(\d+),(\d+),', TOKENS.read_text("utf-8"))
    return int(m.group(1)), int(m.group(2)), int(m.group(3))


def _yorumsuz() -> str:
    """Başlatıcı sayfası, CSS / HTML / JS blok yorumları atılmış (satır yorumu renk taşımaz; `https://` korunur)."""
    return re.sub(r"/\*.*?\*/|<!--.*?-->", "", d.ham(), flags=re.S)


def _css() -> str:
    h = _yorumsuz()
    return h[h.index("<style>") + 7 : h.index("</style>")]


def _kok_degiskenleri() -> dict[str, str]:
    return dict(re.findall(r"--([\w-]+):\s*([^;]+);", re.search(r":root\s*\{([^}]*)\}", _css()).group(1)))


def _renk(ad: str) -> Renk:
    return _uclu(_kok_degiskenleri()[ad])


def _parlaklik(r: Renk) -> float:
    k = [x / 255 for x in r]
    k = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in k]
    return 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2]


def _karsitlik(a: Renk, b: Renk) -> float:
    ust, alt = sorted((_parlaklik(a), _parlaklik(b)), reverse=True)
    return (ust + 0.05) / (alt + 0.05)


def _bindir(ust: Renk, saydamlik: float, zemin: Renk) -> Renk:
    return tuple(round(u * saydamlik + z * (1 - saydamlik)) for u, z in zip(ust, zemin))  # type: ignore[return-value]


def _kurallar() -> list[tuple[str, str]]:
    return [(" ".join(s.split()), g) for s, g in re.findall(r"([^{}]+)\{([^{}]*)\}", _css())]


def test_KRITIK_UX065_kok_renkleri_uygulamanin_BELIRTECLERIDIR():
    kok, bel = _kok_degiskenleri(), _belirtecler()
    assert set(kok) == set(ESLEME) | DIGER, (
        f"UX-065: `:root`ta belirteçle eşlenmemiş / eksik değişken: {sorted(set(kok) ^ (set(ESLEME) | DIGER))}"
    )
    farkli = {a: (kok[a], f"{y} = {bel[y]}") for a, y in ESLEME.items() if kok[a].strip().lower() != bel[y].lower()}
    assert not farkli, f"UX-065: başlatıcı rengi uygulamanın belirtecinden ayrıldı (tokens.ts tek kaynak): {farkli}"


def test_KRITIK_UX065_dosyada_BELIRTEC_DISI_renk_yok():
    """Sabit yazılmış renk (saydam vurgu, svg çizgisi, JS'in ürettiği simge) de aynı paletten; siyah yalnız gölge / perde."""
    izinli = {_uclu(h) for h in _belirtecler().values()} | {_cam_uclusu(), (0, 0, 0)}
    h = _yorumsuz()
    kullanilan = {m: _uclu(m) for m in re.findall(rf"(?<!&){HEX}", h)}
    for m in re.finditer(r"rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)", h):
        kullanilan[m.group(0)] = (int(m.group(1)), int(m.group(2)), int(m.group(3)))
    assert len(kullanilan) > len(ESLEME), "renk taraması boş / eksik — düzenek kör"
    yabanci = sorted(k for k, u in kullanilan.items() if u not in izinli)
    assert not yabanci, f"UX-065: uygulamanın belirteçlerinde olmayan renk: {yabanci}"


def test_UX065_TANIMSIZ_renk_degiskeni_yok():
    """`var(--text)` / `var(--warn)` hiç tanımlı değildi: üzerine gelince yazı rengi beklenen değeri almıyor, uyarı çerçevesi yedek
    turuncuya düşüyordu."""
    kullanilan = set(re.findall(r"var\(--([\w-]+)", _yorumsuz()))
    assert kullanilan, "değişken taraması boş — düzenek kör"
    assert not kullanilan - set(_kok_degiskenleri()), (
        f"tanımsız değişken: {sorted(kullanilan - set(_kok_degiskenleri()))}"
    )


#: Yalnız belli bir zeminde duran yazı (ötekiler dört zeminin HEPSİNDE okunur olmalı).
ZEMINI_BELLI = {
    ".card .meta b .reqtag": ("surface",),
    ".card .meta b .rmtag": ("surface",),
    ".chip": ("bg", "bg2"),
    ".mbtn.danger:hover": ("surface",),
}


def test_KRITIK_UX065_yazi_KARSITLIGI_4_5_simge_3():
    kok, dusuk, sayi = _kok_degiskenleri(), [], 0
    for secici, govde in _kurallar():
        m = re.search(r"(?<![\w-])color:\s*([^;]+)", govde)
        if not m or m.group(1).strip() in ("inherit", "currentColor"):
            continue
        ad = re.fullmatch(r"var\(--([\w-]+)\)", m.group(1).strip())
        assert ad, f"UX-065: yazı rengi değişkenden gelmiyor: {secici} → {m.group(1)}"
        yazi = _renk(ad.group(1))
        zeminler = [_renk(z) for z in ZEMINI_BELLI.get(secici, ZEMINLER)]
        zm = re.search(r"background:\s*([^;]+)", govde)
        if zm:
            dolu = [_renk(a) for a in re.findall(r"var\(--([\w-]+)\)", zm.group(1)) if a in ESLEME]
            saydam = re.fullmatch(r"rgba\((\d+), (\d+), (\d+), ([\d.]+)\)", zm.group(1).strip())
            if saydam:
                ust = (int(saydam.group(1)), int(saydam.group(2)), int(saydam.group(3)))
                zeminler = [_bindir(ust, float(saydam.group(4)), z) for z in zeminler]
            elif dolu and "body" not in secici:
                zeminler = dolu
        simge = re.search(r"\.(icon|logo|pico)$", secici)
        esik = 3.0 if simge else 4.5
        en_az = min(_karsitlik(yazi, z) for z in zeminler)
        sayi += 1
        if en_az < esik:
            dusuk.append(f"{secici}: --{ad.group(1)} {en_az:.2f} < {esik}")
    assert sayi >= 40, f"yalnız {sayi} yazı kuralı okundu — düzenek kör"
    assert not dusuk, "UX-065: okunaksız yazı / simge:\n  " + "\n  ".join(dusuk)
    assert re.search(r'id="gunc-hata"[^>]*color:var\(--err-l\)', d.ham()), "güncelleme hatası koyu kırmızı yazıyla"
    assert set(kok)  # kök okundu


#: INC-C-34 (9) TD-7: saydam (`opacity`) YAZI → miras aldığı renk. Yeni saydam kural burada ya da `SAYDAM_YAZISIZ`da sayılmadan eklenemez.
SAYDAM_YAZI = {
    ".storage-neden": "muted",
    ".gunc-adimlar li.tamam": "fg",
    ".gunc-adimlar li.bekliyor": "fg",
    "#error .errdetail": "err-l",
    "#notice .onay-not": "muted",
}
#: INC-C-35 (8) TD-3: yazının GERÇEK zemini sayfa değilse — `#notice` kutusu `--surface` (sayfa zemininde ölçmek .55 saydamlığı geçiriyordu).
SAYDAM_ZEMIN = {"#notice .onay-not": "surface"}
#: Yazı taşımayan kutu / simge ve etkisiz denetim (WCAG 1.4.3 devre dışı denetimi kapsamaz).
SAYDAM_YAZISIZ = {
    ".card .box svg", ".card.sel .box svg", ".card.core .box",
    ".btn:disabled", ".link:disabled", ".ctlbtn:disabled", '.link[aria-disabled="true"]', ".remember.off",
}  # fmt: skip


def test_KRITIK_INC_C34_SAYDAM_yazi_da_4_5():
    """Karşıtlık testi `opacity`yi okumuyordu: güncelleme adımlarında bekleyen adım (.45) 4,2 : 1, hata ayrıntısı (.72) 4,2 : 1 iken yeşildi.
    Saydam yazı da sayfa zemininde (`bg` … `bg2`; hata kutusunda üstündeki kırmızı tonla) ≥ 4,5 : 1."""
    saydam = {}
    for secici, govde in _kurallar():
        m = re.search(r"(?<![\w-])opacity:\s*([\d.]+)", govde)
        if m and secici not in ("from", "to") and "@keyframes" not in secici:
            saydam[secici] = float(m.group(1))
    assert set(saydam) == set(SAYDAM_YAZI) | SAYDAM_YAZISIZ, (
        f"sınıflanmamış / artık olmayan saydam kural: {sorted(set(saydam) ^ (set(SAYDAM_YAZI) | SAYDAM_YAZISIZ))}"
    )
    satir_ici = [float(x) for x in re.findall(r'<p[^>]*style="[^"]*opacity:([\d.]+)', _yorumsuz())]
    assert len(satir_ici) == 2, f"satır içi saydam yazı sayısı değişti: {satir_ici}"
    olcum = [(s, saydam[s], _renk(r)) for s, r in SAYDAM_YAZI.items()] + [("<p>", o, _renk("fg")) for o in satir_ici]
    dusuk = {}
    for secici, o, yazi in olcum:
        zeminler = [_renk(SAYDAM_ZEMIN[secici])] if secici in SAYDAM_ZEMIN else [_renk("bg"), _renk("bg2")]
        if secici.startswith("#error"):
            zeminler = [_bindir(_renk("err"), 0.06, z) for z in zeminler]
        en_az = min(_karsitlik(_bindir(yazi, o, z), z) for z in zeminler)
        if en_az < 4.5:
            dusuk[secici] = round(en_az, 2)
    assert not dusuk, f"UX-065: saydamlık yazıyı okunaksız yapıyor (≥ 4,5 : 1 olmalı): {dusuk}"
    kutu = " ".join(g for s, g in _kurallar() if "#notice" in s.split(", "))
    assert "background: var(--surface)" in kutu and "color: var(--muted)" in kutu, (
        f"SAYDAM_ZEMIN eşlemesi bayat: {kutu}"
    )


#: Renk adları / işlevleri: bildirim değerinde bunlardan biri varsa belirteç dışı renktir (`transparent`, `currentColor`, `none` serbest).
ADLI_RENK = re.compile(
    r"(?<![\w-])(?:hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w#.-])(?:white|black|gr[ae]y|silver|red|maroon|orange|orangered|darkorange|"
    r"yellow|gold|green|lime|olive|teal|aqua|cyan|turquoise|blue|navy|royalblue|dodgerblue|skyblue|slategr[ae]y|purple|violet|indigo|"
    r"magenta|fuchsia|pink|hotpink|crimson|tomato|coral|salmon|brown|chocolate|tan|beige|ivory|snow|(?:light|dark|medium)[a-z]+)(?![\w-])"
)


def test_KRITIK_INC_C34_ADLI_renk_ve_hsl_de_yok():
    """TD-7'nin öteki kör noktası: renk taraması yalnız `#…` ve `rgb()` görüyordu; `background: white` / `hsl(…)` yeşil geçerdi."""
    assert all(ADLI_RENK.search(x) for x in ("1px solid orange", "hsl(210 50% 40%)", "white", "darkblue")), "tarama kör"
    assert not any(ADLI_RENK.search(x) for x in ("var(--on-primary)", "transparent", "nowrap", "currentColor")), (
        "tarama aşırı"
    )
    bildirimler = [b for _, g in _kurallar() for b in g.split(";")]
    bildirimler += [b for s in re.findall(r'style="([^"]*)"', _yorumsuz()) for b in s.split(";")]
    bildirimler += [": ".join(x) for x in re.findall(r'\.style\.(\w+)\s*=\s*"([^"]*)"', _yorumsuz())]
    # INC-C-35 (8) TD-5: SVG simgelerinin öznitelik renkleri (`fill="white"`) — başlatıcının bütün simgeleri satır içi SVG
    simge = [": ".join(x) for x in re.findall(r'\b(fill|stroke)="([^"]*)"', _yorumsuz())]
    assert len(simge) > 20, f"yalnız {len(simge)} SVG özniteliği okundu — düzenek kör"
    bildirimler += simge
    renkli = [
        b.strip()
        for b in bildirimler
        if re.match(r"\s*(?:--|color|background|border|outline|fill|stroke|box-shadow|accent|caret)", b)
    ]
    assert len(renkli) > 100, f"yalnız {len(renkli)} bildirim okundu — düzenek kör"
    yabanci = [b for b in renkli if ADLI_RENK.search(b.split(":", 1)[1])]
    assert not yabanci, f"UX-065: belirteç yerine adlı renk / hsl: {yabanci}"


@pytest.mark.parametrize("secici", [".btn", ".ctlbtn.primary", ".mbtn.primary", ".seg button.on", ".gstep .num"])
def test_KRITIK_UX065_dolu_dugme_UYGULAMANIN_ana_dugmesi(secici):
    """Uygulamanın dolu düğmesi: `primaryStrong` zemin + beyaz yazı (UX-075, 5,4 : 1); başlatıcıda koyu yazılı turkuazdı."""
    govde = " ".join(g for s, g in _kurallar() if s == secici)
    assert re.search(r"background:\s*var\(--primary-strong\)", govde), f"{secici}: zemin primaryStrong değil: {govde!r}"
    assert re.search(r"(?<![\w-])color:\s*var\(--on-primary\)", govde), f"{secici}: yazı beyaz değil: {govde!r}"


@pytest.mark.parametrize(
    "secici", [".card .box", "#notice .bgbtn.onay-evet", "#notice .bgbtn:focus-visible", ".pw-toggle:focus-visible"]
)
def test_UX065_anlam_tasiyan_CERCEVE_gorunur(secici):
    """Anlamı yalnız çerçevesinde olan öğe kart zemininde ≥ 3 : 1 (WCAG 1.4.11): seçili olmayan profil kutusu, onay kartının vurgulu
    "Güncelle"si, klavye odağı. Koyu birincil (`--primary-strong`) kart zemininde 2,5 : 1 — çerçevede kullanılmaz."""
    govde = " ".join(g for s, g in _kurallar() if s == secici)
    ad = re.search(r"(?:border|border-color|outline):\s*(?:2px solid )?var\(--([\w-]+)\)", govde).group(1)
    assert _karsitlik(_renk(ad), _renk("surface")) >= 3.0, f"{secici}: çerçeve soluk: --{ad}"

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-065 — LISTE-243-TAMAM (Y563, sahip "bunlara da bakalım"): başlatıcı ile uygulama ayrı renkteydi; iki ayrı ürün gibi duruyordu.

Tek kaynak uygulamanın `frontend/ui/src/theme/tokens.ts` belirteçleri. Başlatıcı düz HTML'dir (derleme adımı yok), belirteçleri içe aktaramaz;
değerler `:root`ta YAZILIDIR ve bu dosya ikisini kilitler: uygulamanın rengi değişirse başlatıcı da değişene dek KIRMIZI.
  · eşitlik — her `:root` rengi adı belli bir belirteç; dosyada belirteç dışı renk ve tanımsız değişken yok
  · karşıtlık — yazı ≥ 4,5 : 1, simge ≥ 3 : 1 (TG2d: dolu düğme `accent` + `onAccent`; `:root`ta yalnız renk belirteci durur)
44 px hedefler ve "Ayarlar" paneli bu işte DEĞİŞMEZ (test_UX063_… / test_UX062_…)."""

from __future__ import annotations

import re

import pytest

from pemf_testkit import kok
from pemf_testkit import launcher_order_rig as d

KOK = kok()
TOKENS = KOK / "frontend" / "ui" / "src" / "theme" / "tokens.ts"

#: `:root` değişkeni → tokens.ts yolu. Belirteçsiz değişken eklenemez (aşağıdaki küme eşitliği).
ESLEME = {
    "bg": "colors.background",
    "surface": "colors.surface",
    "surface2": "colors.surfaceAlt",
    "selected": "colors.surfaceSelected",
    "line": "colors.line",
    "control": "colors.controlLine",
    "fg": "colors.text",
    "muted": "colors.textSecondary",
    "muted2": "colors.textTertiary",
    "accent": "colors.accent",
    "on-accent": "colors.onAccent",
    "good": "colors.good",
    "warn": "colors.warn",
    "warn-soft": "colors.warnSoft",
    "warn-line": "colors.warnLine",
    "stop": "colors.stop",
    "on-stop": "colors.onStop",
    "danger": "colors.dangerText",
    "danger-line": "colors.dangerLine",
    "danger-soft": "colors.dangerSoft",
}
ZEMINLER = ("bg", "surface", "surface2", "selected")
HEX = r"#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])"
Renk = tuple[int, int, int]


def _uclu(hexli: str) -> Renk:
    h = hexli.lstrip("#")
    h = "".join(c * 2 for c in h) if len(h) in (3, 4) else h
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _belirtecler() -> dict[str, str]:
    """tokens.ts → {"colors.background": "#071A1C", …} (yorumlar atılır)."""
    ts = re.sub(r"/\*.*?\*/|//[^\n]*", "", TOKENS.read_text("utf-8"), flags=re.S)
    c: dict[str, str] = {}
    govde = re.search(r"export const colors = \{(.*?)\n\}", ts, re.S).group(1)
    for ad, deger in re.findall(rf'(\w+):\s*"({HEX})"', govde):
        c[f"colors.{ad}"] = deger
    return c


def _perde() -> str:
    """Pencere arkasındaki perde (`colors.scrim`), CSS'teki yazımıyla: `rgba(2, 10, 11, 0.72)`."""
    m = re.search(r'\bscrim: "rgba\(([\d.,\s]+)\)"', TOKENS.read_text("utf-8"))
    assert m, "tokens.ts'te `colors.scrim` yok"
    return "rgba(" + ", ".join(x.strip() for x in m.group(1).split(",")) + ")"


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
    assert set(kok) == set(ESLEME), (
        f"UX-065: `:root`ta belirteçle eşlenmemiş / eksik değişken: {sorted(set(kok) ^ set(ESLEME))}"
    )
    farkli = {
        a: (kok[a], f"{y} = {bel.get(y, 'belirteç yok')}")
        for a, y in ESLEME.items()
        if kok[a].strip().lower() != bel.get(y, "").lower()
    }
    assert not farkli, f"UX-065: başlatıcı rengi uygulamanın belirtecinden ayrıldı (tokens.ts tek kaynak): {farkli}"


def test_KRITIK_UX065_dosyada_BELIRTEC_DISI_renk_yok():
    """Sabit yazılmış renk (svg çizgisi, JS'in ürettiği simge) de aynı paletten; saydam renk yalnız pencere perdesi (`colors.scrim`)."""
    h = _yorumsuz()
    assert h.count("rgba(") == 1, "saydam renk yalnız pencere perdesinde"
    assert f"background: {_perde()};" in " ".join(g for s, g in _kurallar() if s == ".overlay"), (
        "perde belirteçten ayrıldı"
    )
    izinli = {_uclu(h) for h in _belirtecler().values()} | {_uclu("#020A0B")}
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
    ".btn:disabled": ("bg",),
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
    assert re.search(r'id="gunc-hata"[^>]*color:var\(--danger\)', d.ham()), (
        "güncelleme hatası hata yazısı renginde değil"
    )
    assert set(kok)  # kök okundu


SAYDAM = r"(?<![\w-])opacity\s*[:=]\s*[\"']?([\d.]+)"


def test_KRITIK_INC_C34_TG2d_SAYDAM_yazi_YOK():
    """INC-C-34 (9) TD-7: karşıtlık testi `opacity`yi okumaz — bekleyen adım (.45) 4,2 : 1 iken yeşildi. TG2d: soluk yazı saydamlıkla değil
    kendi belirteciyle (`--muted`, `--muted2`) yazılır; saydam kural, satır içi biçem ve betikten verilen saydamlık hiç yoktur → yukarıdaki
    karşıtlık ölçümü her yazıyı gerçekten görür. (Çizimdeki `stroke-opacity` / `fill-opacity` yazı değildir.)"""
    assert re.findall(SAYDAM, "a{opacity: .45} x.style.opacity = \"0.7\"") == [".45", "0.7"], "tarama kör"
    assert "stroke-opacity" in _css() and not re.findall(SAYDAM, "stroke-opacity: 0.75"), "tarama aşırı"
    metin = re.sub(r"(?m)^\s*//.*$", "", _yorumsuz())  # betikteki satır yorumları eski biçemi anar
    bulunan = [m.group(0) for m in re.finditer(SAYDAM, metin)]
    assert not bulunan, f"saydam yazı: soluk ton belirteçten gelmeli: {bulunan}"


#: Renk adları / işlevleri: bildirim değerinde bunlardan biri varsa belirteç dışı renktir (`transparent`, `currentColor`, `none` serbest).
ADLI_RENK = re.compile(
    r"(?<![\w-])(?:hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w#.-])(?:white|black|gr[ae]y|silver|red|maroon|orange|orangered|darkorange|"
    r"yellow|gold|green|lime|olive|teal|aqua|cyan|turquoise|blue|navy|royalblue|dodgerblue|skyblue|slategr[ae]y|purple|violet|indigo|"
    r"magenta|fuchsia|pink|hotpink|crimson|tomato|coral|salmon|brown|chocolate|tan|beige|ivory|snow|(?:light|dark|medium)[a-z]+)(?![\w-])"
)


def test_KRITIK_INC_C34_ADLI_renk_ve_hsl_de_yok():
    """TD-7'nin öteki kör noktası: renk taraması yalnız `#…` ve `rgb()` görüyordu; `background: white` / `hsl(…)` yeşil geçerdi."""
    assert all(ADLI_RENK.search(x) for x in ("1px solid orange", "hsl(210 50% 40%)", "white", "darkblue")), "tarama kör"
    assert not any(ADLI_RENK.search(x) for x in ("var(--on-accent)", "transparent", "nowrap", "currentColor")), (
        "tarama aşırı"
    )
    bildirimler = [b for _, g in _kurallar() for b in g.split(";")]
    bildirimler += [b for s in re.findall(r'style="([^"]*)"', _yorumsuz()) for b in s.split(";")]
    bildirimler += [": ".join(x) for x in re.findall(r'\.style\.(\w+)\s*=\s*"([^"]*)"', _yorumsuz())]
    # INC-C-35 (8) TD-5: SVG simgelerinin öznitelik renkleri (`fill="white"`) — başlatıcının bütün simgeleri satır içi SVG
    # (TG2d: simgeler rengi `.icon` kuralından alır; elle renk yazılırsa burada görünür).
    oznitelik = r'\b(fill|stroke)="([^"]*)"'
    assert re.findall(oznitelik, '<path fill="white"/>') == [("fill", "white")] and _yorumsuz().count("<svg") > 20, (
        "kör"
    )
    bildirimler += [": ".join(x) for x in re.findall(oznitelik, _yorumsuz())]
    renkli = [
        b.strip()
        for b in bildirimler
        if re.match(r"\s*(?:--|color|background|border|outline|fill|stroke|box-shadow|accent|caret)", b)
    ]
    assert len(renkli) > 100, f"yalnız {len(renkli)} bildirim okundu — düzenek kör"
    yabanci = [b for b in renkli if ADLI_RENK.search(b.split(":", 1)[1])]
    assert not yabanci, f"UX-065: belirteç yerine adlı renk / hsl: {yabanci}"


@pytest.mark.parametrize(
    ("secici", "zemin", "yazi"),
    [
        (".btn", "accent", "on-accent"),
        (".ctlbtn.primary", "accent", "on-accent"),
        (".mbtn.primary", "accent", "on-accent"),
        (".gstep .num", "accent", "on-accent"),
        (".seg button.on", "selected", "fg"),
        (".mbtn.danger", "stop", "on-stop"),
    ],
)
def test_KRITIK_UX065_dolu_dugme_UYGULAMANIN_ana_dugmesi(secici, zemin, yazi):
    """Uygulamadaki roller (Y784): asıl düğme `accent` + koyu yazı · seçili parça `surfaceSelected` · geri alınamaz silme `stop` + beyaz."""
    govde = " ".join(g for s, g in _kurallar() if s == secici)
    assert re.search(rf"background:\s*var\(--{zemin}\)", govde), f"{secici}: zemin {zemin} değil: {govde!r}"
    assert re.search(rf"(?<![\w-])color:\s*var\(--{yazi}\)", govde), f"{secici}: yazı {yazi} değil: {govde!r}"


@pytest.mark.parametrize(
    "secici",
    [
        ".card .box",
        ".remember input",
        ".field input",
        ".ctlbtn, .nbtn, .mbtn, .bgbtn",
        "#notice .bgbtn:focus-visible",
        ".pw-toggle:focus-visible",
    ],
)
def test_UX065_anlam_tasiyan_CERCEVE_gorunur(secici):
    """Anlamı yalnız çerçevesinde olan öğe kart zemininde ≥ 3 : 1 (WCAG 1.4.11): seçili olmayan profil kutusu, giriş alanı, çerçeveli
    düğme (onay kartının "Güncelle"si de), klavye odağı. Süs çizgisi (`--line`) bunlarda kullanılmaz."""
    govde = " ".join(g for s, g in _kurallar() if s == secici)
    ad = re.search(r"(?:border|border-color|outline):\s*(?:\d+px solid )?var\(--([\w-]+)\)", govde).group(1)
    assert _karsitlik(_renk(ad), _renk("surface")) >= 3.0, f"{secici}: çerçeve soluk: --{ad}"

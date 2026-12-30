# Author: mertaygn, cglrgrkn
"""SİTE GÖRÜNÜMÜ (WS1, Y767): renk karşıtlığı, yazı tipi, yasal metin ölçüsü, odak halkası.

Vitest `index.css`i okuyamadığı için (bkz. `test_site_responsive_css.py`) CSS'e bakan kurallar burada. Karşıtlık renk
değişkenlerinden HESAPLANIR: biri açılırsa / koyulursa sayı düşer, test kırmızı olur.
"""

import re

import pytest

from pemf_testkit import kok

_WEB = kok() / "frontend/web"
_CSS = re.sub(r"/\*.*?\*/", " ", (_WEB / "src/index.css").read_text(encoding="utf-8"), flags=re.DOTALL)
YAZILAR = ("fg", "muted", "primary", "success", "warning", "danger")
ZEMINLER = ("bg", "bg-soft", "surface", "panel")


def _isik(ad: str) -> float:
    m = re.search(rf"--color-{ad}:\s*#([0-9a-f]{{6}});", _CSS)
    assert m, f"--color-{ad} yok ya da altı haneli değil"
    k = [int(m[1][i : i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = (v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in k)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _oran(a: str, b: str) -> float:
    acik, koyu = sorted((_isik(a), _isik(b)), reverse=True)
    return (acik + 0.05) / (koyu + 0.05)


@pytest.mark.parametrize("yazi", YAZILAR)
@pytest.mark.parametrize("zemin", ZEMINLER)
def test_yazi_karsitligi_en_az_4_5(yazi, zemin):
    assert _oran(yazi, zemin) >= 4.5, f"{yazi} / {zemin} = {_oran(yazi, zemin):.2f}"


@pytest.mark.parametrize(
    "yazi,zemin", [("primary-fg", "primary"), ("primary-fg", "primary-strong"), ("levha-fg", "levha")]
)
def test_dolu_zeminde_karsitlik(yazi, zemin):
    assert _oran(yazi, zemin) >= 4.5, f"{yazi} / {zemin} = {_oran(yazi, zemin):.2f}"


def test_yazi_tipi_kendi_sunucumuzdan_ve_lisansi_yaninda():
    adresler = re.findall(r"url\('([^']+)'\)", _CSS)
    assert len(adresler) == 3 and "http" not in _CSS, adresler
    for a in adresler:
        assert re.fullmatch(r"\./assets/fonts/[\w-]+\.woff2", a), a
        assert 5_000 < (_WEB / "src" / a).stat().st_size < 30_000, f"{a}: alt küme değil ya da bozuk"
    lisans = (_WEB / "src/assets/fonts/LICENSE-Roboto.txt").read_text(encoding="utf-8")
    assert "Apache License" in lisans and "Version 2.0" in lisans


def test_yazi_tipi_alt_kumesinde_turkce_harfler_var():
    """Alt küme çıkarılırken bir harf düşerse tarayıcı o harfi BAŞKA yazı tipiyle çizer (gözle zor görülür)."""
    fonttools = pytest.importorskip("fontTools.ttLib")
    for d in (_WEB / "src/assets/fonts").glob("*.woff2"):
        harita = fonttools.TTFont(d).getBestCmap()
        eksik = [
            h
            for h in "abcçdefgğhıijklmnoöprsştuüvyzqwxABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZQWX0123456789₺%’“”–—…·"
            if ord(h) not in harita
        ]
        assert not eksik, f"{d.name}: {eksik}"


def test_yasal_metin_17_px_ve_satir_en_cok_70_harf():
    k = re.search(r"\.yasal-metin\s*\{([^}]*)\}", _CSS)
    assert k and "font-size: 1.0625rem" in k[1], k
    en = re.search(r"max-width:\s*(\d+)ch", k[1])
    assert en and int(en[1]) <= 70, k[1]


def test_odak_halkasi_her_ogede_gorunur():
    assert re.search(r":focus-visible\s*\{\s*outline: 3px solid var\(--color-primary\)", _CSS), "genel odak halkası yok"
    assert "outline: none" not in _CSS, "odak halkası bir yerde kapatılmış"


def test_atla_baglantisi_odaklaninca_gorunur():
    assert re.search(r"\.atla:focus[\w-]*\s*\{", _CSS), "`.atla` odakta görünür olmuyor"


def test_yazi_en_az_14_px():
    """LISTE 24: sitede 14 px altı yazı yok (kural ve sınıf düzeyinde)."""
    kucuk = [d for d in re.findall(r"font-size:\s*([\d.]+)rem", _CSS) if float(d) < 0.875]
    assert not kucuk, kucuk
    for f in (_WEB / "src").rglob("*.tsx"):
        if "__tests__" in f.parts:
            continue
        m = re.findall(r"text-xs\b|text-\[(?:\d|1[0-3])px\]", f.read_text(encoding="utf-8"))
        assert not m, f"{f.name}: {m}"


def _webp_eni(yol) -> int:
    b = yol.read_bytes()
    assert b[:4] == b"RIFF" and b[8:16] == b"WEBPVP8 ", f"{yol.name}: kayıplı WebP değil"
    return int.from_bytes(b[26:28], "little") & 0x3FFF


def test_kucuk_program_goruntusu_adindaki_ende_ve_tam_boydan_hafif():
    """WS3: tarayıcı `srcset`teki ene güvenir; dosya başka ende olsaydı bulanık ya da gereksiz büyük görüntü iner, kimse fark etmezdi."""
    ekranlar = _WEB / "public/app-screens"
    kucukler = sorted(ekranlar.glob("*/*-[0-9]*.webp"))
    assert len(kucukler) == 20, [k.name for k in kucukler]
    for k in kucukler:
        ad, en = k.stem.rsplit("-", 1)
        tam = k.with_name(f"{ad}.webp")
        assert _webp_eni(k) == int(en) < _webp_eni(tam), k
        assert k.stat().st_size < 0.8 * tam.stat().st_size, f"{k}: küçük görüntü yer kazandırmıyor"


def test_sekme_simgesi_cizgi_gomulu_resim_degil():
    """WS3: `favicon.svg` içine gömülü PNG taşıyordu (48 KB) ve HER sayfada iniyordu."""
    simge = (_WEB / "public/favicon.svg").read_text(encoding="utf-8")
    assert len(simge) < 2_000 and "<image" not in simge and "base64" not in simge
    assert simge.count("<circle") == 3 and 'fill="#ef4444"' in simge

# Author: mertaygn, cglrgrkn
"""INC-D-1 (K-d1, Y585 · SHP-14 g) — DEMA simülatörü diyagramında etiketler dar kutuda (telefon / dar iframe) ÜST ÜSTE biniyordu:
  · "Doku kesiti" hapı DİKEY ORTALI (`-translate-y-1/2`, top 57 %) → alt yarısı 60,5 %'te başlayan doku sütununun (DERİ / YAĞ / KAS DOKU) üstüne;
  · "yoğun alan" / "indüklenen alan" rozetleri kutuya göre YÜZDEYLE (left 26 %) — doku sütunu left 22,5 % ve yazısı dar kutuda 26 %'yı geçiyor
    (EN "MUSCLE/TISSUE" 5 px ≈ 44 px; 280 px kutuda sütun 63 → 107 px, rozet 73 px'te başlıyordu).
Artık kesit hapı sütunun ÜSTÜNDE (`-translate-y-full`: alt kenarı 57 %'te biter) ve doku sütunu + iki rozet TEK akış kabında yan yana (arada boşluk)
— akıştaki öğeler birbirine binemez; rozetlerin kutuya göre yüzdeli konumu YOK.
DEMA'nın birim test koşucusu yok (Vite uygulaması) → sözleşme kaynağın yerleşim sınıflarından ölçülür; görsel teyit gerçek ekranda (rapor).
"""

from __future__ import annotations

import re
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
APP = KOK / "dema-terapi-simülatörü" / "src" / "App.tsx"


def _kaynak() -> str:
    return APP.read_text(encoding="utf-8")


def _blok(kaynak: str, yorum: str) -> str:
    i = kaynak.index(yorum)
    return kaynak[i : kaynak.index("</div>", i)]


def test_KRITIK_INCD1_kesit_hapi_doku_sutununun_USTUNDE_biter():
    k = _kaynak()
    blok = _blok(k, "{/* Doku Kesiti Label */}")
    assert "-translate-y-full" in blok and "-translate-y-1/2" not in blok, (
        "kesit hapı dikey ortalı → doku sütununun üstüne biner"
    )
    top = float(re.search(r"top:\s*`([\d.]+)%`", blok).group(1))
    assert "{/* INC-D-1: doku + rozetler" in k
    kap = _blok(k, "{/* INC-D-1: doku + rozetler")
    sutun_top = float(re.search(r"top:\s*`([\d.]+)%`", kap).group(1))
    assert top <= sutun_top, (top, sutun_top)


def test_KRITIK_INCD1_doku_sutunu_ve_rozetler_TEK_akis_kabinda_yuzdeli_konum_YOK():
    k = _kaynak()
    for yorum in ("{/* Dielectric Info Badge */}", "{/* Induced E-Field Legend */}"):
        b = _blok(k, yorum)
        assert "absolute" not in b and "left:" not in b and "top:" not in b, (
            f"{yorum}: kutuya göre yüzdeli konum (dar kutuda biner)"
        )
    assert "{/* INC-D-1: doku + rozetler" in k, "doku sütunu ve rozetler ortak akış kabında değil"
    i_kap = k.index("{/* INC-D-1: doku + rozetler")
    i_sutun = k.index("{/* Tissue Layer Labels */}")
    i_yogun = k.index("{/* Dielectric Info Badge */}")
    i_alan = k.index("{/* Induced E-Field Legend */}")
    assert i_kap < i_sutun < i_yogun < i_alan, "sütun ve rozetler aynı kapta, bu sırada değil"
    kap = k[i_kap : k.index("{/* Field Concentration Zone Label */}")]
    assert re.search(r'className="absolute flex[^"]*gap-', kap), "kap yan yana dizen akış kabı değil"
    for yorum in ("{/* Dielectric Info Badge */}", "{/* Induced E-Field Legend */}", "{/* Tissue Layer Labels */}"):
        b = _blok(k, yorum)
        assert "absolute" not in b and "left:" not in b and "top:" not in b, (
            f"{yorum}: kutuya göre yüzdeli konum kaldı (dar kutuda biner)"
        )

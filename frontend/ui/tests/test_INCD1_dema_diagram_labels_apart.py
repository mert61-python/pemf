# Author: mertaygn, cglrgrkn
"""INC-D-1 (K-d1, Y585 · SHP-14 g) → Y812 (2026-12-30) — Simülasyon sayfasının yazısı dar çerçevede (telefon) de OKUNUR ve ÜST ÜSTE binmez.

Eski sayfada doku çiziminin etiketleri dar kutuda üst üste biniyordu; kapı çizimin ölçülerinden hesaplıyordu. Y812 ile o çizim kalktı, sayfa
hocanın DEMA Studio'su oldu. Aynı kural yeni sayfaya döndü:
  * ekrana yazılan hiçbir metin (CSS + tuval) 11 px'in altında değil;
  * telefonda çalışma alanı TEK SÜTUN (hocanın 800 px kuralı), kontroller en az 44 px;
  * 3B sahnedeki bobin / bölge etiketleri ve tablo taşmaz — gerçek tarayıcı görüntüsü raporda.
"""

from __future__ import annotations

import re

from pemf_testkit import kok

DEMA = kok() / "frontend" / "dema-simulator"
HOCA = DEMA / "upstream" / "web"
BIZIM = (DEMA / "src" / "studio.css").read_text(encoding="utf-8")
KOK_PX = 16.0


def _css_boylari(css: str) -> list[float]:
    css = re.sub(r"/\*.*?\*/", " ", css, flags=re.S)
    ham = re.findall(r"font(?:-size)?:[^;}]*?([\d.]+)(rem|px)", css)
    return [float(s) * (KOK_PX if birim == "rem" else 1) for s, birim in ham]


def _uygulanan(css: str) -> str:
    """Hocanın stili — yazı boyunu `studio.css`in yeniden yazdığı kurallar hariç (bizimki sonra yüklenir)."""
    bizde = {s.strip() for s in re.findall(r"^([^{}\n]+?) \{[^}]*font-size", BIZIM, re.M)}
    return "\n".join(k for k in css.splitlines() if k.split(" {")[0].strip() not in bizde)


def _tuval_boylari() -> list[float]:
    kaynak = [p.read_text(encoding="utf-8") for p in sorted(HOCA.glob("*.*js"))]
    return [float(x) for k in kaynak for x in re.findall(r"\.font\s*=\s*[\"'`][^\"'`]*?([\d.]+)px", k)]


def test_KRITIK_INCD1_hicbir_yazi_11_pikselin_ALTINDA_degil():
    css = "\n".join(p.read_text(encoding="utf-8") for p in sorted(HOCA.glob("*.css")))
    boylar = _css_boylari(_uygulanan(css)) + _css_boylari(BIZIM) + _tuval_boylari()
    assert len(boylar) >= 60, "yazı boyları okunamadı — kapı bayat"
    assert min(boylar) >= 11, f"en küçük yazı {min(boylar):.1f} px"


def test_KRITIK_INCD1_olcucu_kucuk_yaziyi_GORUR():
    assert _css_boylari(".a { font-size: .5rem; } .b { font: bold 9px sans-serif; }") == [8.0, 9.0]
    assert ".play-hint" not in _uygulanan(".play-hint { font-size: 9px; }\n.b { font-size: 9px; }")
    assert _css_boylari("/* font-size: 4px */ .a { color: red; }") == []


def test_KRITIK_INCD1_telefonda_TEK_SUTUN_ve_parmak_boyu_kontroller():
    hoca = (HOCA / "style.css").read_text(encoding="utf-8")
    dar = re.search(r"@media \(max-width: 800px\) \{(.*?)\n\}", hoca, re.S)
    assert dar and re.search(r"\.workspace \{ grid-template-columns: 1fr;", dar.group(1)), "telefonda tek sütun değil"
    kural = re.search(r"\.phone :is\(([^)]*(?:\([^)]*\)[^)]*)*)\) \{ min-height: (\d+)px; \}", BIZIM)
    assert kural and int(kural.group(2)) >= 44, "telefonda kontroller parmak boyu (44 px) değil (studio.css)"
    assert {"button", "select"} <= {x.strip() for x in kural.group(1).split(",")}

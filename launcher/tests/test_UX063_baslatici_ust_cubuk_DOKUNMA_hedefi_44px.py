# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-063 — LISTE-243-TAMAM (Y562, sahip "hepsi önerilen").

Ölçüm (UX taraması, 880 × 600, oturum açık): Web / Kılavuz / Hakkında yazısız simge 41 × 31 px, dil düğmeleri 37 × 29 px, "Beni hatırla"
kutusu 16 × 16 px — fareyle de dokunmayla da ıskalanıyordu. Önerilen: simge + ipucu (title + aria-label, zaten var ve dile göre güncellenir
— test_launcher_responsive_kapisi), hedef ≥ 44 px. Yalnız dokunmatikte (`pointer: coarse`) olan 44 px tabanı HER işaretçiye genişletildi;
başlık şeridinin yüksekliği artmasın diye dikey dolgu azaltıldı (K7: onay kartının "Güncelle"si 880 × 600'de görünür alanda kalır —
GERÇEK EKRAN ölçümü raporda). Kaynak sözleşmesi + başsız Edge ölçümü (rapor) birlikte.
"""

from __future__ import annotations

import re

from pemf_testkit import baslatici_sira_duzenegi as d


def _css() -> str:
    h = d.ham()
    return h[h.index("<style>") : h.index("</style>")]


def _kural(css: str, secici: str) -> str:
    """En DIŞ düzeydeki (medya sorgusu dışındaki) `secici { … }` bloklarının birleşimi."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    dis = re.sub(r"@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}", "", css)
    bloklar = re.findall(r"([^{}]+)\{([^{}]*)\}", dis)
    return " ".join(g for s, g in bloklar if secici in [x.strip() for x in s.split(",")])


def _px(govde: str, ozellik: str) -> int:
    m = re.findall(rf"(?:^|[;\s]){ozellik}\s*:\s*(\d+)px", govde)
    return int(m[-1]) if m else 0


def test_KRITIK_UX063_ust_cubuk_dugmeleri_HER_isaretcide_44px():
    css = _css()
    hb = _kural(css, ".hbtn")
    assert _px(hb, "min-height") >= 44 and _px(hb, "min-width") >= 44, (
        f"UX-063: Web / Kılavuz / Hakkında / Çıkış simge düğmesi 44 px'ten küçük (yalnız dokunmatikte 44): {hb!r}"
    )
    sb = _kural(css, ".seg button")
    assert _px(sb, "min-height") >= 44, f"UX-063: dil düğmeleri 44 px'ten kısa: {sb!r}"


def test_KRITIK_UX063_beni_hatirla_TIKLAMA_alani_44px():
    css = _css()
    r = _kural(css, ".remember")
    i = _kural(css, ".remember input")
    assert _px(r, "min-height") >= 44, f"UX-063: 'Beni hatırla' satırının tıklama alanı 44 px'ten kısa: {r!r}"
    assert _px(i, "width") >= 20 and _px(i, "height") >= 20, f"UX-063: onay kutusu hâlâ 16 px: {i!r}"


def test_UX063_baslik_seridi_YUKSELMEZ_dikey_dolgu_azaldi():
    """44 px düğmeler (≈ +3 px; e-posta çipindeki Çıkış ≈ +13 px) başlık şeridini uzatıp onay kartını alt çubuğa itmesin (K7)."""
    css = _css()
    hd = _kural(css, "header")
    m = re.search(r"padding:\s*(\d+)px\s+(\d+)px", hd)
    assert m and int(m.group(1)) <= 12, f"başlık şeridi dikey dolgusu azaltılmadı: {hd!r}"
    ab = _kural(css, ".authbox .hbtn")
    assert "min-height" not in ab or _px(ab, "min-height") >= 44, ab


def test_UX063_DAR_pencerede_yer_dolgudan_alinir_marka_KIRPILMAZ():
    """Başsız Edge (700 × 540, oturum açık + uzun e-posta): 44 px düğmelerle marka 57 → 39 px'e iniyor, logo (42 px) kırpılıyordu. ≤ 760 px'te
    şerit yan dolgusu 26 → 16 px, eylem aralığı 8 → 4 px: marka TR 83 / EN 103 px (ölçüm raporda)."""
    css = re.sub(r"/\*.*?\*/", "", _css(), flags=re.S)
    m = re.search(r"@media \(max-width: 760px\) \{(.*?)\n      \}", css, re.S)
    assert m, "760 px kuralı yok"
    blok = m.group(1)
    assert re.search(r"header \{[^}]*padding-left:\s*16px[^}]*padding-right:\s*16px", blok), blok
    assert re.search(r"\.header-actions \{[^}]*gap:\s*4px", blok), blok

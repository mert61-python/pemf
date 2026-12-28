# Author: mertaygn, cglrgrkn
"""INC-D-1 (K-d1, Y585 · SHP-14 g) — DEMA simülatörü çiziminde etiketler dar kutuda (telefon / dar çerçeve) ÜST ÜSTE biniyordu: rozetler kutuya
göre yüzdeyle, yazılar sabit boyda yerleşiyordu. Onaylı tasarımda (s. 62, 150) çizim iki ölçüde SVG'dir: her doku adı KENDİ katman bandının içinde,
derinlik yazısı dokunun sağındaki boşlukta durur. DEMA'nın birim test koşucusu yok (Vite uygulaması) → sözleşme çizimin ölçülerinden hesaplanır:
yazının boyu bandına sığar, dar pencerede bile ekranda okunur; görsel teyit gerçek ekranda (rapor).
"""

from __future__ import annotations

import re

import pytest

from pemf_testkit import kok

DEMA = kok() / "frontend" / "dema-simulator" / "src"
APP = (DEMA / "App.tsx").read_text(encoding="utf-8")
CSS = (DEMA / "index.css").read_text(encoding="utf-8")
#: `.drawing text` boyları: pencere tavanı (px; yoksa sınırsız) → SVG biriminde yazı boyu.
BOYLAR = {
    int(w): float(b)
    for w, b in re.findall(r"@media \(max-width: (\d+)px\) \{ \.drawing text \{ font-size: ([\d.]+)px", CSS)
}
TABAN_BOY = float(re.search(r"^\.drawing text \{ font-size: ([\d.]+)px", CSS, re.M).group(1))
TELEFON_ESIGI = int(re.search(r"matchMedia\('\(max-width: (\d+)px\)'\)", APP).group(1))


def _olcu(ad: str) -> dict:
    govde = re.search(rf"const {ad}: Layout = \{{(.*?)\n\}};", APP, re.S).group(1)
    sayi = {k: float(v) for k, v in re.findall(r"(\w+): ([\d.]+)", govde)}
    return {**sayi, "layers": [float(x) for x in re.search(r"layers: \[([^\]]+)\]", govde).group(1).split(",")]}


def _boylar(ad: str) -> list[float]:
    dar = {w: b for w, b in BOYLAR.items() if w <= TELEFON_ESIGI}
    return list(dar.values()) if ad == "PHONE" else [TABAN_BOY, *(b for w, b in BOYLAR.items() if w not in dar)]


@pytest.mark.parametrize("ad", ["WIDE", "PHONE"])
def test_KRITIK_INCD1_her_doku_adi_KENDI_bandinda_en_buyuk_yazida_bile(ad):
    o = _olcu(ad)
    deri, yag, kas, son = o["layers"]
    for bas, bit, y in ((deri, yag, (deri + yag) / 2), (yag, kas, (yag + kas) / 2), (kas, son, kas + 26)):
        for boy in _boylar(ad):
            assert bas <= y - boy * 0.6 and y + boy * 0.6 <= bit, f"{ad}: {boy} px yazı bandından taşıyor ({bas}–{bit})"
    assert o["left"] < o["labelX"] < o["right"] <= o["width"]


def test_KRITIK_INCD1_adlar_bant_ortasina_yazilir_ve_derinlik_dokunun_SAGINDA():
    assert "y={(skin + fat) / 2}" in APP and "y={(fat + muscle) / 2}" in APP and "y={muscle + 26}" in APP
    assert "x={o.right + 46}" in APP and "dominant-baseline: central" in CSS


@pytest.mark.parametrize("pencere", [290, 326, 600, 819, 820, 1000, 1099, 1100, 1250, 1399, 1400, 1700])
def test_KRITIK_yazi_her_pencerede_OKUNUR(pencere):
    """Çizim kutusu daralınca SVG yazısı da küçülür; pencere basamakları bunu geri alır: ekranda ≥ 11 px (290 px çerçeve dahil)."""
    o = _olcu("PHONE" if pencere <= TELEFON_ESIGI else "WIDE")
    boy = (
        BOYLAR[min((w for w in BOYLAR if pencere <= w), default=0)] if any(pencere <= w for w in BOYLAR) else TABAN_BOY
    )
    kutu = pencere - 30 if pencere <= 819 else pencere - 20 - min(440, pencere * 0.45) - 42
    assert boy * kutu / o["width"] >= 11, f"{pencere} px: {boy * kutu / o['width']:.1f} px"

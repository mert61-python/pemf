# -*- coding: utf-8 -*-
"""R4-D.2 (istem 120 R2 · 2.4.1 R4 mercek D, ORTA) — İLETİ GERÇEK DÜĞME ADINI SÖYLER.

KÖK: `ai.kalibrasyon.plakaGeometri` (KA KP1) kabin kalibrasyonu / Doğrula karesinde plaka yanlış ayrılınca "… plakayı kaydırıp
'Yeniden çek'e basın" (EN "press 'Retake'") diyordu; kartta böyle bir düğme YOK. İletinin hemen altında, iki kipte de (kalibrasyon /
doğrulama) görünen düğme "Yeniden kare al" (`ai.kalibrasyon.yenidenKare`) — yeni kare onunla alınır.
SÖZLEŞME:
  (1) bu ileti kartın o anda gösterdiği düğmenin adını söyler (TR + EN, gerçek `_plaka_red_alanlari` yolu);
  (2) KALICI KAPI — sunucu ve arayüz kataloğunda tırnak içinde anılıp "basın" / "press" denen HER düğme adı aynı dilin arayüz
      kataloğunda bir etiket olarak VAR (yer tutuculu `{{…}}` adlar çağıranın verdiği gerçek etiketle dolar — kapsam dışı).
Jest eşi `CabinCalibrationCard.R4D2.buttonName` iletinin gerçek kartta DÜĞME olarak göründüğünü sınar.
"""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import i18n_helper as iy

_ACAN = "'\"«“‘"
_KAPAYAN = "'\"»”’"
_AD = rf"[{_ACAN}]([^{_ACAN}{_KAPAYAN}]{{2,60}}?)[{_KAPAYAN}]"
#: TR: 'X'e basın · «X»ya basın · "X" butonuna basın · 'X'e yeniden basın (açılış tırnağı sözcük başında — "STOP'u … DURDUR'a" eki değil)
_TR = re.compile(
    r"(?:^|(?<=[\s(—–]))"
    + _AD
    + r"(?:'?[a-zçğıöşü]{1,4})?(?:\s+(?:butonuna|düğmesine))?(?:\s+(?:yeniden|tekrar))?\s+bas",
    re.I,
)
#: EN: press 'X' · press the "X" button · tap «X»
_EN = re.compile(r"\b(?:press|tap|click)\s+(?:the\s+)?" + _AD, re.I)


def _etiket(v: str) -> str:
    """Arayüz etiketinin karşılaştırma biçimi: baştaki simge / emoji (▶ 🎛 …) ve sondaki ▸ ▾ … atılır, küçük harf."""
    v = re.sub(r"^[^\wÇĞİÖŞÜçğıöşü]+", "", v.strip())
    return re.sub(r"\s*[▸▾…]+$", "", v).strip().lower()


def _arayuz_etiketleri(dil: str) -> set[str]:
    """Arayüzün etiketleri + Simülasyon sayfasının başlangıç kartı (sayfa kendi sözlüğünü kullanır)."""
    sayfa = json.loads((iy.KOK / f"frontend/dema-simulator/src/i18n/{dil}.json").read_text(encoding="utf-8"))["home"]
    return {_etiket(v) for v in [*iy.katalog("arayuz", dil).values(), *sayfa.values()] if isinstance(v, str)}


def _dugme_anislari(dil: str) -> list[tuple[str, str, str]]:
    rx = _TR if dil == "tr" else _EN
    out = []
    for yuzey in ("sunucu", "arayuz"):
        for anahtar, deger in iy.katalog(yuzey, dil).items():
            for m in rx.finditer(deger):
                ad = m.group(1).strip()
                if "{{" not in ad:
                    out.append((yuzey, anahtar, ad))
    return out


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KAPI_iletide_anilan_her_DUGME_adi_arayuz_kataloğunda_VAR(dil):
    anislar = _dugme_anislari(dil)
    # kapı gerçekten tarıyor mu (düzenli ifade bozulup boş dönerse sessiz yeşil olmasın): bugün TR 11, EN 20 anış
    assert len(anislar) >= 8, f"{dil}: düğme anışı bulunamadı — tarama bozuk: {anislar}"
    etiketler = _arayuz_etiketleri(dil)
    eksik = [(y, a, ad) for y, a, ad in anislar if _etiket(ad) not in etiketler]
    assert not eksik, f"{dil}: ileti arayüzde OLMAYAN düğmeye yönlendiriyor (yüzey, anahtar, ad): {eksik}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_plaka_geometri_iletisi_KARTIN_yeniden_kare_DUGMESINI_soyler(dil):
    from pemf_backend.cabin import cabin_calibration as kk
    from pemf_backend.common import translate as ceviri

    j = ceviri.istek_dili_var.set(dil)
    try:
        alan = kk._plaka_red_alanlari(None, {"uzun_mm": 97.4, "kisa_mm": 60.2})
    finally:
        ceviri.istek_dili_var.reset(j)
    assert alan["neden"] == "geometri" and alan["olcu"] == {"uzunMm": 97, "kisaMm": 60}
    adlar = re.findall(_AD, alan["metin"])
    dugme = iy.katalog("arayuz", dil)["ai.kalibrasyon.yenidenKare"]
    assert adlar == [dugme], f"{dil}: ileti kartın 'yeniden kare' düğmesini ({dugme!r}) söylemiyor: {alan['metin']!r}"


@pytest.mark.parametrize(
    ("dil", "metin", "beklenen"),
    [
        ("tr", "Kamerayı oturtup 'İşaretleri denetle'ye basın.", ["İşaretleri denetle"]),
        ("tr", "Pencerede «Konumu tazele»ya basın.", ["Konumu tazele"]),
        ("tr", 'Parametreleri ayarlayıp "Seans Başlat" butonuna basın.', ["Seans Başlat"]),
        ("tr", "plakayı kaydırıp 'Doğrula'ya yeniden basın", ["Doğrula"]),
        ("tr", "STOP'u DOĞRULANAMADI — ACİL DURDUR'a basın", []),
        ("tr", "kabin güvenliyse Sürdür'e basın", []),
        ("en", "and press 'Check markers'.", ["Check markers"]),
        ("en", 'press the "Start Session" button', ["Start Session"]),
        ("en", "Press EMERGENCY STOP", []),
    ],
)
def test_tarama_TR_eki_ile_TIRNAGI_ayirir(dil, metin, beklenen):
    rx = _TR if dil == "tr" else _EN
    assert [m.group(1) for m in rx.finditer(metin)] == beklenen


def test_petri_metinleri_KUYU_der_ipucu_resimdeki_basligi_AYNEN_yazar():
    """Aynı şeyin iki adı vardı (kuyu / kuyucuk; 2.4.5 GA-2). Tek istisna alıntı: panelin başlığını hocanın çizimi yazar, ipucu onu anar (GA-3)."""
    kalan = {(y, k): v for y in ("arayuz", "sunucu") for k, v in iy.katalog(y, "tr").items() if "kuyucu" in v.lower()}
    assert set(kalan) == {("arayuz", "ai.petri.ayar.kuyuSkorEsigi.ipucu")}, kalan
    cizim = (iy.KOK / "backend/ai/src/pemf_ai/inference_petri_dish/petri_cv_v2/render.py").read_text(encoding="utf-8")
    for dil, anahtar in (("tr", "Kuyucuk Tespiti"), ("en", "Well Detection")):
        ipucu = iy.katalog("arayuz", dil)["ai.petri.ayar.kuyuSkorEsigi.ipucu"]
        assert f'"YOLO {anahtar}"' in cizim and f"YOLO {anahtar}" in ipucu, (dil, ipucu)

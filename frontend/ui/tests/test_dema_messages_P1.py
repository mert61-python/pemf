# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""I18N-P1 · dema-13 → Y812 (2026-12-30) — Simülasyon sayfasının (hocanın DEMA Studio'su + uyarlamamız) bütün metinleri iki dilde.

  * KENDİ METİNLERİMİZ (`src/i18n/tr.json`, `en.json`): EN dolu, Türkçe harfsiz, aynı yer tutucular; her anahtar `t('anahtar')` ile
    KULLANILIR; kodda görünür Türkçe dizgi KALMAZ. Güvenlik cümleleri ALTIN tabloda (değer bayt bayt).
  * HOCANIN METİNLERİ (`src/i18n/upstream.json`): her kaynak metnin İngilizcesi dolu, Türkçe harfsiz, `{0}` yerleri aynı; Türkçesinde
    «tedavi ayarı» geçmez (Y812: «seans ayarı»). Sözlükte olmayan metin DERLEMEYİ durdurur (`tools/studio-plugin.ts:untranslated`,
    `tests/build.test.ts`).
Eski sayfanın (tek çizim + ayarlar) altın tablosu Y812 ile bu kurala döndü.
"""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import kok

KOK = kok()
from pemf_testkit import i18n_helper as iy  # noqa: E402

DEMA = KOK / "frontend" / "dema-simulator"
TR_HARF = re.compile(r"[çğıöşüÇĞİÖŞÜ]")
#: İngilizce metinde de Türkçe harfle kalan özel adlar.
OZEL_AD = re.compile(r"Türkçe|Kırşehir|Ahi Evran Üniversitesi")

#: Altın tablo: hastanın güvenliğiyle ya da «canlı» sözünün doğruluğuyla ilgili cümleler.
ALTIN = {
    "notice": "Hesaplanmış değerlerdir, cihaz ölçümü değildir. Seans ayarı önermez.",
    "credit": "PEMF / DEMA Studio · Adnan Kaya · MIT",
    "live.running": "Canlı: bobinlerin şu anki ayarı.",
    "live.stale": "Uygulamadan 3 saniyedir veri gelmiyor. Bu görünüm şu an canlı değil.",
    "live.waiting": "Uygulamadan veri bekleniyor. Bu görünüm henüz canlı değil.",
    "live.stopped": "Bobinler duruyor, alan sıfır.",
    "live.estop": "ACİL DURDUR etkin. Bobinler kapalı, alan sıfır.",
    "live.offline": "Cihaz bağlı değil. Alan gösterilmiyor.",
    "live.stopping": "Durduruluyor. Kart durduğunu henüz doğrulamadı. Alan gösterilmiyor.",
    "live.unconfirmed": "Donanımın durduğu teyit edilemedi. Bobinler hâlâ çalışıyor olabilir — cihazı fiziksel güç düğmesinden kapatın. "
    "Alan gösterilmiyor.",
}


def _tr():
    return iy.katalog("dema", "tr")


def _en():
    return iy.katalog("dema", "en")


def _hoca() -> dict:
    return json.loads((DEMA / "src" / "i18n" / "upstream.json").read_text(encoding="utf-8"))["texts"]


def _yer_tutucu(s: str) -> list:
    return sorted(re.findall(r"\{\{(\w+)\}\}", s))


def _kod() -> str:
    """`src/*.ts` — blok / satır yorumları HARİÇ."""
    metin = "\n".join(p.read_text(encoding="utf-8") for p in sorted((DEMA / "src").glob("*.ts")))
    metin = re.sub(r"/\*.*?\*/", "", metin, flags=re.S)
    return "\n".join(re.sub(r"(?m)(^|\s)//.*$", "", x) for x in metin.splitlines())


@pytest.mark.parametrize("anahtar", sorted(ALTIN))
def test_guvenlik_cumlesi_ALTIN_tabloyla_BAYT_BAYT_ayni(anahtar):
    assert _tr().get(anahtar) == ALTIN[anahtar], f"TR değer altın tablodan FARKLI: {anahtar}"


def test_kendi_metinlerimiz_EN_dolu_Turkce_harfsiz_ayni_yer_tutucular():
    tr, en = _tr(), _en()
    assert set(tr) == set(en) and len(tr) >= 50, "katalog küçülmüş ya da iki dil ayrışmış"
    for anahtar, deger in tr.items():
        assert str(en[anahtar]).strip(), f"EN boş: {anahtar}"
        assert not TR_HARF.search(en[anahtar]), f"EN'de Türkçe harf: {anahtar}: {en[anahtar]!r}"
        assert _yer_tutucu(en[anahtar]) == _yer_tutucu(deger), f"yer tutucu kümesi ayrışmış: {anahtar}"


def test_her_anahtar_kodda_KULLANILIYOR_t_kaldirilirsa_KIRMIZI():
    kod = _kod()
    kullanilmayan = [k for k in _tr() if f"'{k}'" not in kod]
    assert not kullanilmayan, f"katalogda var, src/*.ts içinde kullanılmıyor: {kullanilmayan}"


def test_kodda_gorunur_Turkce_dizgi_YOK():
    bulunan = [d for d in re.findall(r"""(?<![\w])(?:'[^'\n]*'|"[^"\n]*"|`[^`]*`)""", _kod()) if TR_HARF.search(d)]
    assert not bulunan, f"kodda görünür Türkçe dizgi: {bulunan}"


def test_hocanin_metinleri_iki_dilde_ayni_degerlerle():
    metinler = _hoca()
    assert len(metinler) >= 550, f"sözlük küçülmüş: {len(metinler)}"
    for kaynak, karsilik in metinler.items():
        en, tr = karsilik["en"], karsilik.get("tr", kaynak)
        assert en.strip() or not kaynak.strip(), f"EN boş: {kaynak!r}"
        assert not TR_HARF.search(OZEL_AD.sub("", en)), f"EN'de Türkçe harf: {en!r}"
        yerler = [sorted(set(re.findall(r"\{\d+\}", m))) for m in (kaynak, tr, en)]
        assert yerler[1] == yerler[0] and set(yerler[2]) <= set(yerler[0]), f"değer yerleri ayrışmış: {kaynak!r}"


def test_Turkcede_tedavi_ayari_DEGIL_seans_ayari_yazar():
    gorunen = [k.get("tr", s) for s, k in _hoca().items()] + list(_tr().values())
    kalan = [m for m in gorunen if re.search(r"tedavi\s+(?:ayar|plan|öner)", m, re.I)]
    assert not kalan, f"«seans ayarı» yerine «tedavi …» yazıyor: {kalan}"
    ingilizce = [k["en"] for k in _hoca().values()] + list(_en().values())
    assert not [m for m in ingilizce if re.search(r"treatment\s+(?:setting|plan)", m, re.I)]


def test_zorunlu_cumle_iki_dilde_VAR_ve_uyumluluk_iddiasi_YOK():
    from tools.build.dema_claim_check import ZORUNLU_ETIKET, ZORUNLU_ETIKET_EN

    assert (_tr()["notice"], _en()["notice"]) == (ZORUNLU_ETIKET, ZORUNLU_ETIKET_EN)
    for v in [*_tr().values(), *_en().values(), *(m for s, k in _hoca().items() for m in (k.get("tr", s), k["en"]))]:
        assert not re.search(r"ISO\s*13485|uyumlu tek|only .*compliant|compliant device", v, re.I), v

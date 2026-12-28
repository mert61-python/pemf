# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""I18N-P1 · dema-13 — DEMA simülatörü görünen metinleri (`frontend/dema-simulator/src/App.tsx`) katalogdan.

  * ALTIN: sayfada görünen Türkçe metinler (onaylı tasarım s. 62 / 150); EN dolu, Türkçe harfsiz, aynı yer tutucular; tanıtım / eğitim
    etiketi ve "sağlık profesyoneline danışın" uyarısı İngilizcede de VAR (anlam birebir).
  * KAYNAK: her anahtar App.tsx'te `t('anahtar')` ile KULLANILIR; kodda görünür Türkçe dizgi KALMAZ.
Hukuki / sağlık uyarı metninin İngilizcesi için yayın onayı SAHİBE aittir. `<html lang>` sayfa dilini taşır (Y162, YH A1: Türkçe büyük İ — `test_i18n_dema_altyapi.py`).
"""

from __future__ import annotations

import re

import pytest

from pemf_testkit import kok

KOK = kok()
from pemf_testkit import i18n_yardimci as iy  # noqa: E402

DEMA = "frontend/dema-simulator"
APP = KOK / DEMA / "src" / "App.tsx"
TR_HARF = re.compile(r"[çğıöşüÇĞİÖŞÜ]")

#: Altın tablo: anahtar → sayfada görünen Türkçe değer.
ALTIN = {
    "alt.uyari": "Bu simülatör tanıtım/eğitim amaçlıdır, cihaz davranışını temsil etmez. DEMA terapisi uygulamadan önce mutlaka bir sağlık profesyoneline danışın.",
    "baslik.belge": "DEMA Simülatörü — tanıtım/eğitim amaçlıdır, cihaz davranışını temsil etmez",
    "cizim.baslik": "Manyetik alanın dokudaki etkisi",
    "cizim.derinlik": "Etki derinliği",
    "doku.deri": "Deri",
    "doku.kas": "Kas",
    "doku.yag": "Yağ dokusu",
    "parametre.animasyon": "Animasyon",
    "parametre.baslik": "Ayarlar",
    "parametre.frekans": "Frekans",
    "parametre.yogunluk": "Yoğunluk",
    "yenile": "Yenile",
}


def _tr():
    return iy.katalog("dema", "tr")


def _en():
    return iy.katalog("dema", "en")


def _yer_tutucu(s: str) -> list:
    return sorted(re.findall(r"\{\{(\w+)\}\}", s))


def _kod() -> str:
    """App.tsx — blok / satır yorumları ve import'lar HARİÇ."""
    s = APP.read_text(encoding="utf-8")
    s = re.sub(r"/\*.*?\*/", "", s, flags=re.S)
    return "\n".join(re.sub(r"(?m)(^|\s)//.*$", "", x) for x in s.splitlines())


def test_altin_tablo_katalogun_TAMAMI():
    assert set(ALTIN) == set(_tr()), "kapı küçülmesin: katalogdaki her metin altın tabloda"


@pytest.mark.parametrize("anahtar", sorted(ALTIN))
def test_TR_deger_ALTIN_tabloyla_BAYT_BAYT_ayni_EN_dolu_Turkce_harfsiz_ayni_yer_tutucular(anahtar):
    tr, en = _tr(), _en()
    assert tr.get(anahtar) == ALTIN[anahtar], f"TR değer altın tablodan FARKLI: {anahtar}"
    assert str(en.get(anahtar, "")).strip(), f"EN boş: {anahtar}"
    assert not TR_HARF.search(en[anahtar]), f"EN'de Türkçe harf: {anahtar}: {en[anahtar]!r}"
    assert _yer_tutucu(en[anahtar]) == _yer_tutucu(tr[anahtar]), f"yer tutucu kümesi ayrışmış: {anahtar}"


def test_her_anahtar_App_tsx_de_KULLANILIYOR_t_kaldirilirsa_KIRMIZI():
    kod = _kod()
    # sekme başlığı src/main.tsx'te kullanılır; geri kalan her anahtar App.tsx'te
    kullanilmayan = [k for k in ALTIN if not k.startswith("baslik.") and f"t('{k}'" not in kod]
    assert not kullanilmayan, f"katalogda var, App.tsx'te kullanılmıyor: {kullanilmayan}"


def test_App_tsx_de_gorunur_Turkce_dizgi_YOK():
    """Kodda (yorumsuz) Türkçe harf içeren dizgi ve etiketler arası metin yok: hepsi katalogdan."""
    kod = _kod()
    bulunan = [
        d for ikili in re.findall(r"""(?<![\w])(?:'([^'\n]*)'|"([^"\n]*)")""", kod) for d in ikili if TR_HARF.search(d)
    ]
    assert not bulunan, f"kodda görünür Türkçe dizgi: {bulunan}"
    jsx = [j for j in re.findall(r">([^<>{}\n]*[çğıöşüÇĞİÖŞÜ][^<>{}\n]*)<", kod) if j.strip()]
    assert not jsx, f"JSX metninde Türkçe: {jsx}"


def test_tanitim_egitim_etiketi_ve_saglik_uyarisi_iki_dilde_VAR():
    tr, en = _tr(), _en()
    for anahtar in ("baslik.belge", "alt.uyari"):
        assert "cihaz davranışını temsil etmez" in tr[anahtar] and "does not represent device behavior" in en[anahtar]
    assert "sağlık profesyoneline danışın" in tr["alt.uyari"] and "consult a health professional" in en["alt.uyari"]
    # A-37: etiket sekme başlığında ve Ayarlar panelinin altında (her zaman görünür); uyumluluk iddiası YOK (İngilizcede de)
    for dil in (tr, en):
        for v in dil.values():
            assert not re.search(r"ISO\s*13485|uyumlu tek|only .*compliant|compliant device", v, re.I), v

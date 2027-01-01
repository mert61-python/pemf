# -*- coding: utf-8 -*-
"""INC-E-22 (Y639, E:G5-H K-e22 (a)) + INC-E-31 (2) (Y665) — PDF'te hasta YAŞI ve AĞIRLIĞI kayıttaki değerle, arayüzün kartıyla AYNI okunur.

ÖLÇÜLEN:
  (a) Yaş kayıtta YIL (ondalık) tutulur; UX-012'den beri "ay" ile girilen yaş yıla çevrilir (4 ay → "0.33"). Arayüz kartı bunu "4 ay"
      okur (`PatientScreen.yasMetni`), PDF ham "0.33" basıyordu (başlık "Yaş:" ve seans tablosu "Hasta Yaşı"); "3" de birimsizdi. Artık
      1 yaşından küçük → "N ay" (ay = yıl × 12, yarım yukarı — JS `Math.round` eşi, en az 1), değilse "N yıl" (TR virgül, EN "years");
      sayı olmayan / negatif (eski serbest metin) AYNEN.
  (b) Ağırlık UX-019'dan beri birimli ama 2 ONDALIĞA YUVARLANIYORDU ("4.256" → "4,26 kg") — veteriner raporunda kayıtta olmayan bir
      değer. Artık kayıtlı sayı AYNEN (en kısa gösterim; TR virgül) + " kg".
APARAT: TE-7'nin gerçek yolu (generate_patient_report / generate_session_report) + biçimleyicilerin doğrudan çağrısı. Beklenen metin
ürün kataloğundan OKUNMAZ.
"""

from __future__ import annotations

import pytest

from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import HASTA, _iki_sutunlu, _rapor, _seans, o


def _dilde(dil, f, *a):
    from pemf_backend.common import translate as ceviri

    jeton = ceviri.istek_dili_var.set(dil)
    try:
        return f(*a)
    finally:
        ceviri.istek_dili_var.reset(jeton)


def _yas(dil, deger):
    from pemf_backend.reports.pdf_report_generator import _yas_metni

    return _dilde(dil, _yas_metni, deger)


def _kilo(dil, deger):
    from pemf_backend.reports.pdf_report_generator import _agirlik_metni

    return _dilde(dil, _agirlik_metni, deger)


YASLAR = [
    # (kayıt, TR, EN)
    ("0.33", "4 ay", "4 months"),  # UX-012: 4 ay girişi
    ("0.08", "1 ay", "1 month"),  # 0.96 → 1
    ("0.01", "1 ay", "1 month"),  # 0.12 → en az 1
    ("0.375", "5 ay", "5 months"),  # 4.5 → 5 (yarım YUKARI, arayüz Math.round; banker yuvarlaması 4 derdi)
    ("0,5", "6 ay", "6 months"),  # TR virgül
    ("1", "1 yaş", "1 year"),
    ("3", "3 yaş", "3 years"),
    ("2.5", "2,5 yaş", "2.5 years"),
    ("12.25", "12,25 yaş", "12.25 years"),  # yuvarlanmaz
    ("0", "0 yaş", "0 years"),
    (" 3 ", "3 yaş", "3 years"),
    # Y806: birimiyle yazılmış eski kayıt (arayüzde `ageRecord.test.ts` ile AYNI tablo)
    ("2 yıl", "2 yaş", "2 years"),
    ("2 YIL", "2 yaş", "2 years"),
    ("2,5 yıl", "2,5 yaş", "2.5 years"),
    ("2yil", "2 yaş", "2 years"),
    ("1 yaş", "1 yaş", "1 year"),
    ("3 yaşında", "3 yaş", "3 years"),
    ("4 years old", "4 yaş", "4 years"),
    ("6 ay", "6 ay", "6 months"),
    ("18 ay", "1,5 yaş", "1.5 years"),
    ("1 yıl 6 ay", "1,5 yaş", "1.5 years"),
    ("yaklaşık 2 yıl", "yaklaşık 2 yaş", "yaklaşık 2 yaş"),
    ("2-3 yıl", "2-3 yaş", "2-3 yaş"),
    ("2 yıldır bizde", "2 yıldır bizde", "2 yıldır bizde"),
]


@pytest.mark.parametrize("kayit,tr,en", YASLAR)
def test_INCE22_yas_arayuz_karti_gibi_AY_ya_da_YAS(kayit, tr, en):
    assert (_yas("tr", kayit), _yas("en", kayit)) == (tr, en)


@pytest.mark.parametrize("kayit", ["yaklaşık 3", "-1", "inf", "nan", "yavru", "ay", ","])
def test_INCE22_sayi_olmayan_ya_da_negatif_yas_AYNEN(kayit):
    assert _yas("tr", kayit) == kayit and _yas("en", kayit) == kayit


def test_INCE22_bos_yas_AYNEN_doner():
    assert _yas("tr", None) is None and _yas("tr", "") == "" and _yas("en", "  ") == "  "


@pytest.mark.parametrize(
    "kayit,tr,en",
    [
        ("4.256", "4,256 kg", "4.256 kg"),  # eskiden 4,26
        ("0.035", "0,035 kg", "0.035 kg"),  # eskiden 0,04 (yavru / küçük hayvan)
        (4.2, "4,2 kg", "4.2 kg"),
        ("5", "5 kg", "5 kg"),
        ("5.0", "5 kg", "5 kg"),
        (12, "12 kg", "12 kg"),
        ("4,25 KG", "4,25 kg", "4.25 kg"),
    ],
)
def test_KRITIK_INCE31_agirlik_YUVARLANMAZ_kayitli_deger_AYNEN(kayit, tr, en):
    assert (_kilo("tr", kayit), _kilo("en", kayit)) == (tr, en)


@pytest.mark.parametrize("kayit", ["yaklaşık dört", "inf"])
def test_INCE31_sayi_olmayan_agirlik_AYNEN(kayit):
    assert _kilo("tr", kayit) == kayit


@pytest.mark.parametrize(
    "dil,etiket,yas,kilo",
    [("tr", "Yaş:", "4 ay", "4,256 kg"), ("en", "Age:", "4 months", "4.256 kg")],
)
def test_KRITIK_INCE22_GERCEK_yol_hasta_raporu_basligi_YAS_ve_KILO(o, dil, etiket, yas, kilo, monkeypatch):
    monkeypatch.setitem(HASTA, "age", "0.33")
    monkeypatch.setitem(HASTA, "weight", "4.256")
    _seans(o)
    _, story = _rapor(o, ["hasta"], dil, tur="hasta")
    b = _iki_sutunlu(story, etiket)
    assert (b[etiket], b[{"tr": "Ağırlık:", "en": "Weight:"}[dil]]) == (yas, kilo), b


@pytest.mark.parametrize(
    "dil,etiket,yas,kilo",
    [("tr", "Hasta Yaşı", "4 ay", "4,256 kg"), ("en", "Patient Age", "4 months", "4.256 kg")],
)
def test_KRITIK_INCE22_GERCEK_yol_seans_raporu_YAS_ve_KILO(o, dil, etiket, yas, kilo, monkeypatch):
    monkeypatch.setitem(HASTA, "age", "0.33")
    monkeypatch.setitem(HASTA, "weight", "4.256")
    sid = _seans(o)
    _, story = _rapor(o, [sid], dil)
    b = _iki_sutunlu(story, etiket)
    assert (b[etiket], b[{"tr": "Ağırlık", "en": "Weight"}[dil]]) == (yas, kilo), b


def test_INCE22_GERCEK_yol_bos_yas_BELIRTILMEMIS_kalir(o, monkeypatch):
    monkeypatch.setitem(HASTA, "age", "")
    sid = _seans(o)
    _, story = _rapor(o, [sid], "tr")
    assert _iki_sutunlu(story, "Hasta Yaşı")["Hasta Yaşı"] == "Belirtilmemiş"

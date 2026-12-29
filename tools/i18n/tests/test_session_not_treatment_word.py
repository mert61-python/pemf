# -*- coding: utf-8 -*-
"""YENİ-A9 (gerçek kullanıcı denemesi, 2.4.4) — görünen metinde "tedavi" değil "seans" (sahip kararı 2026-08-08).

ÖLÇÜLEN: geri yükleme onayı "mevcut tedavi geçmişi", anonimleştirme onayı "tedavi verileri", güncelleme "cihazda tedavi sürüyor", sunucuda
"Tedavi kaydı açılamadı"… Aynı ekranda "seans" da yazdığı için ikisi ayrı şey sanılır.
KAPI: Türkçe kataloglarda (arayüz, sunucu, başlatıcı) "tedavi" yalnız gerekçeli izinli anahtarda geçer; karşılığı kalmayan izin de kırmızı.
İngilizce tarafı K-4 tutar: Türkçesi "tedavi" demeyen metin "treatment" diyemez. Site (hukuki sayfalar) kapsam dışı."""

from __future__ import annotations

import re

import pytest

from tools.i18n import common as ortak

YUZEYLER = ("arayuz", "sunucu", "launcher")
_YEDEK = "aynı kusur; YENİ-A9'un düzeltme listesinde yoktu, koordinatöre bildirildi — metin düzelince bu satır silinir"
#: (yüzey, anahtar) → neden "tedavi" kalır.
IZINLI = {
    ("sunucu", "ai.rapor.kesinTani"): "hekimin tıbbi tedavisi: 'tanı ve tedavi kararını veteriner hekim verir' (Y163)",
    ("sunucu", "yedek.hata.cihazDisiGeriYukleme"): _YEDEK,
    ("sunucu", "yedek.hata.geriYuklemeOnay"): _YEDEK,
    ("sunucu", "yedek.hata.geriYuklemeYazilamadi"): _YEDEK,
    ("sunucu", "yedek.hata.seansSurerkenGeriYukleme"): _YEDEK,
    ("sunucu", "yedek.uyari.kartAktarilamadi_one"): _YEDEK,
    ("sunucu", "yedek.uyari.kartAktarilamadi_other"): _YEDEK,
}

#: Bu bulguyla değişen metinler (yüzey, anahtar).
DEGISEN = [
    ("arayuz", "ai.pro.uyari.gerekceKaydedilemediGovde"),
    ("arayuz", "ayarlar.saklama.anonimBekleyen_one"),
    ("arayuz", "ayarlar.saklama.anonimBekleyen_other"),
    ("arayuz", "ayarlar.saklama.bekleyenOkunamadi"),
    ("arayuz", "ayarlar.yedek.geriYukleOnay"),
    ("arayuz", "guncelleme.bilgi.seansSuruyor"),
    ("sunucu", "bildirim.alanKaydiAcilamadi"),
    ("sunucu", "bildirim.sensorKaydiYazilamiyor"),
    ("sunucu", "gecmis.hata.seansSuruyor"),
    ("sunucu", "guncelleme.apply.indirmedeTedavi"),
    ("sunucu", "guncelleme.apply.tedaviSuruyor"),
    ("sunucu", "guncelleme.rollback.indirmedeTedavi"),
    ("sunucu", "guncelleme.rollback.tedaviSuruyor"),
    ("sunucu", "seans.hata.dbHazirDegil"),
    ("sunucu", "seans.hata.kayitAcilamadi"),
    ("sunucu", "seans.hata.kayitDbAcilamadi"),
    ("sunucu", "sistem.db.tedavi"),
    ("sunucu", "sistem.hata.maskelenecekOkunamadi"),
]


def _katalog(yuzey: str, dil: str) -> dict[str, str]:
    return ortak.duzlestir(ortak.katalog_yukle(yuzey, dil))


def _kucuk(metin: str) -> str:
    return metin.replace("İ", "i").replace("I", "ı").lower()


def tedavi_gecenler(kataloglar: dict[str, dict[str, str]]) -> set[tuple[str, str]]:
    return {(y, k) for y, duz in kataloglar.items() for k, v in duz.items() if "tedavi" in _kucuk(str(v))}


def test_KRITIK_TR_kataloglarinda_TEDAVI_yalniz_izinli_anahtarda():
    kataloglar = {y: _katalog(y, "tr") for y in YUZEYLER}
    assert all(len(d) > 300 for d in kataloglar.values()), "katalog okunamadı"
    bulunan = tedavi_gecenler(kataloglar)
    yeni, bayat = sorted(bulunan - set(IZINLI)), sorted(set(IZINLI) - bulunan)
    assert not yeni, f"görünen metin 'tedavi' diyor; 'seans' yazın (sahip kararı 08-08): {yeni}"
    assert not bayat, f"karşılığı kalmayan izin: {bayat}"


@pytest.mark.parametrize("metin", ["Tedavi sürüyor", "TEDAVİ RAPORU", "süren tedavinin kaydı", "tedaviye başla"])
def test_KARSIT_tarama_butun_yazimlari_YAKALAR(metin):
    assert tedavi_gecenler({"arayuz": {"a": "Seans sürüyor", "b": metin}}) == {("arayuz", "b")}


@pytest.mark.parametrize("yuzey, anahtar", DEGISEN, ids=lambda v: v)
def test_degisen_metin_iki_dilde_SEANS_der(yuzey, anahtar):
    tr, en = _katalog(yuzey, "tr")[anahtar], _katalog(yuzey, "en")[anahtar]
    assert "seans" in _kucuk(tr) and not re.search(r"(?i)\bseans\w*\s+seans", tr), tr
    assert "session" in en.lower() and "treatment" not in en.lower(), en


@pytest.mark.parametrize("anahtar", ["indirmedeTedavi", "tedaviSuruyor"])
def test_onceki_surume_donus_iletisi_ROLLBACK_demez(anahtar):
    tr = _katalog("sunucu", "tr")[f"guncelleme.rollback.{anahtar}"]
    assert "önceki sürüme dönüş" in tr and "rollback" not in tr.lower(), tr

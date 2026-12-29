# -*- coding: utf-8 -*-
"""YENİ-A9 (gerçek kullanıcı denemesi, 2.4.4) — görünen metinde "tedavi" değil "seans" (sahip kararı 2026-08-08).

ÖLÇÜLEN: geri yükleme onayı "mevcut tedavi geçmişi", anonimleştirme onayı "tedavi verileri", güncelleme "cihazda tedavi sürüyor", sunucuda
"Tedavi kaydı açılamadı"… Aynı ekranda "seans" da yazdığı için ikisi ayrı şey sanılır. Aynı iletilerdeki "rollback" da kullanıcının sözü değil.
KAPI: Türkçe kataloglarda (arayüz, sunucu, başlatıcı) "tedavi" yalnız gerekçeli izinli anahtarda geçer; karşılığı kalmayan izin de kırmızı.
"rollback" hiç geçmez ("önceki sürüme dönüş").
İngilizce tarafı K-4 tutar: Türkçesi "tedavi" demeyen metin "treatment" diyemez. Site (hukuki sayfalar) kapsam dışı."""

from __future__ import annotations

import re

import pytest

from tools.i18n import common as ortak

YUZEYLER = ("arayuz", "sunucu", "launcher")
#: (yüzey, anahtar) → neden "tedavi" kalır.
IZINLI = {
    ("sunucu", "ai.rapor.kesinTani"): "hekimin tıbbi tedavisi: 'tanı ve tedavi kararını veteriner hekim verir' (Y163)",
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
    ("sunucu", "yedek.hata.cihazDisiGeriYukleme"),
    ("sunucu", "yedek.hata.geriYuklemeOnay"),
    ("sunucu", "yedek.hata.geriYuklemeYazilamadi"),
    ("sunucu", "yedek.hata.seansSurerkenGeriYukleme"),
    ("sunucu", "yedek.uyari.kartAktarilamadi_one"),
    ("sunucu", "yedek.uyari.kartAktarilamadi_other"),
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


#: Önceki sürüme dönüşü anlatan sunucu iletileri (`guncelleme.` altında).
DONUS = [
    "hata.rollbackUygulanamadi",
    "rollback.imzaGecersiz",
    "rollback.indirmedeTedavi",
    "rollback.sha256Uyusmadi",
    "rollback.tedaviSuruyor",
    "rollback.zatenSuruyor",
]
_ROLLBACK = re.compile(r"(?i)roll[ -]?back")


def rollback_gecenler(kataloglar: dict[str, dict[str, str]]) -> list[tuple[str, str]]:
    return sorted((y, k) for y, duz in kataloglar.items() for k, v in duz.items() if _ROLLBACK.search(str(v)))


def test_KRITIK_TR_kataloglarinda_ROLLBACK_sozu_YOK():
    bulunan = rollback_gecenler({y: _katalog(y, "tr") for y in YUZEYLER})
    assert not bulunan, f"görünen metin 'rollback' diyor; 'önceki sürüme dönüş' yazın: {bulunan}"


@pytest.mark.parametrize(
    "metin", ["rollback uygulanamadi", "Rollback İPTAL", "güncelleme/ROLLBACK sürüyor", "roll-back"]
)
def test_KARSIT_rollback_taramasi_butun_yazimlari_YAKALAR(metin):
    kataloglar = {"sunucu": {"a.rollback.b": "Önceki sürüme dönüş sürüyor", "c": metin}}
    assert rollback_gecenler(kataloglar) == [("sunucu", "c")], "anahtar adı sayılmaz, değer sayılır"


@pytest.mark.parametrize("anahtar", DONUS)
def test_onceki_surume_donus_iki_dilde_acik_yazilir(anahtar):
    tr, en = (_katalog("sunucu", d)[f"guncelleme.{anahtar}"] for d in ("tr", "en"))
    assert "önceki sürüme dönüş" in _kucuk(tr), tr
    assert "previous version" in en and not _ROLLBACK.search(en), en

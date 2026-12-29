# -*- coding: utf-8 -*-
"""GK6 YENİ-B16 — ürün kullanıcıya «siz» der. Bütün yüzeylerin Türkçe kataloğunda «sen» kipi (…bilirsin, şifreni, tekrar dene.) KIRMIZI.

Desen DARdır: yalnız ikinci tekil kişiden başka okunamayan biçimler. Üçüncü kişi ("sahibi girsin"), tamlama ("hesabın oturumu", "şifrenin
uzunluğu"), noktasız düğme adı ("Yeniden dene") ve kullanıcının kendi ağzından onay ("…kontrol ettim, yine de kaydet.") alarm vermez.
"""

from __future__ import annotations

import re

import pytest

from pemf_testkit import kok

KOK = kok()

from tools.i18n import common as ortak  # noqa: E402

SEN = re.compile(
    r"\bsen(?:i|in|de|den|inle)?\b|\bsana\b"
    # çekimli eylem: yapabilirsin · yapıyorsun · yapacaksın · yapamazsın · yapmalısın · yapmışsın
    r"|\w(?:[ae]bilir|yor|[ae]c[ae]k|m[ae]z|m[ae]l[ıi]|m[ıiuü]ş)s[ıiuü]n\b"
    # iyelik: ünlüyle biten adlarda "-n" yalnız "senin" demektir (tamlama "-nın" alır)
    r"|\b(?:şifre|e-posta|parola|bağlantı)n(?:[ıiae]|l[ae]|d[ae](?:n|ki)?)?\b"
    r"|\bhesabın (?:var|yok|için|başarıyla)\b"
    # cümle sonunda emir (düğme adı noktasızdır)
    r"|\b(?:et|gir|aç|kapat|dene|seç|yaz|bas|tıkla|belirle|bekle|dokun|unutma)(?=[.!])"
    r"|\bsaniye (?:kaydet|bekle)\b"
)

#: Kullanıcının kendi ağzından onay düğmeleri: ürün konuşmuyor.
KULLANICININ_SOZU = {"arayuz:ai.kalibrasyon.paket.kimlikOnay"}


def sen_kipi(metin: str) -> list[str]:
    return [m.group(0) for m in SEN.finditer(str(metin).replace("İ", "i").replace("I", "ı").lower())]


@pytest.mark.parametrize("yuzey", list(ortak.KATALOGLAR))
def test_katalog_kullaniciya_siz_der(yuzey):
    tr = ortak.duzlestir(ortak.katalog_yukle(yuzey, "tr"))
    assert tr, f"{yuzey}: Türkçe katalog boş okundu"
    sorun = [
        f"{yuzey}:{k}: {bulunan} — {v!r}"
        for k, v in tr.items()
        if (bulunan := sen_kipi(v)) and f"{yuzey}:{k}" not in KULLANICININ_SOZU
    ]
    assert not sorun, "«sen» kipi («siz» yazın):\n" + "\n".join(sorun)


@pytest.mark.parametrize(
    "metin",
    [
        'Diğer bilgileri "Düzenle" ile güncelleyebilirsin.',
        "Zaten hesabın var mı? ",
        "Hesabın için yeni bir şifre girin.",
        "Biraz bekleyip tekrar dene.",
        "İnternet bağlantını kontrol edin.",
        "İnternetini kontrol et.",
        "Uygulamayı yeniden aç.",
        "Önce kodu gir!",
        "Sıfırlama bağlantısı E-POSTANA gönderildi.",
        "Şifren güncellendi ✓",
        "Yeni şifrenle giriş yapın.",
        "Kediye yakın, sessiz ortamda ~5 saniye kaydet",
        "Bunu yapamazsın",
        "Seansı başlatıyorsun",
        "Bu sana özel",
    ],
)
def test_sen_kipini_YAKALAR(metin):
    assert sen_kipi(metin), metin


@pytest.mark.parametrize(
    "metin",
    [
        "Bilgileri güncelleyebilirsiniz.",
        "Hesabınız yok mu?",
        "Hesabın oturumu bu cihazda açık.",
        "Şifrenin uzunluğu en az 8 karakter; e-postanın sahibi doğrular.",
        "Bağlantının süresi dolmuş.",
        "Yeniden dene",
        "Tekrar dene",
        "Çok fazla deneme. Biraz bekleyip tekrar deneyin.",
        "Yapay zekâ ruh halini yorumlasın; sahibi kendisi girsin.",
        "Ölçüleri kontrol ettim, yine de kaydet.",
        "Aktif operatör: Ayşe. Değiştir.",
        "Kendini tehdit altında hissediyor olabilir.",
        "Sensör bağlı, esen rüzgâr ölçümü bozmaz.",
    ],
)
def test_siz_ucuncu_kisi_ve_dugme_adi_alarm_VERMEZ(metin):
    assert not sen_kipi(metin), metin

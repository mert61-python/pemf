# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""MT1 (istem 67 · Y326) A1 — `device/estop_latch` (ACİL DURDUR mandalı + Y46 / Y59 / Y64 kalıcılık) mutasyon testinde HAYATTA
KALAN gerçek test açıkları (cosmic-ray 8.9.0, `DENETIM\\araclar\\mutasyon`).

🔴 ÖLÇÜLEN (28-11): yaşayan mutantların GERÇEK açık olanları —
  1. `_diske_yaz` yazım hatasında: `return False` → `True`, `except Exception` → başka tür ve bildirime `yol_dahil=True` → `False`
     YAŞADI. Y59: Sıfırla yanıtı yazımın sonucunu söyler; "asla fırlatmaz" sözleşmesi ve ekran bildirimindeki dosya yolu sınanmıyordu.
  2. `kalicilik_kur` açılış bildirimi `acilis=True` → `False` YAŞADI: Y64 açılış ÖNGÖRÜSÜ ("geri gelecek" / "KORUNMAYACAK") yerine
     yanlış metin ("kurulu gelecek" / "gelmeyecek") gösterilirdi.
  3. Önceki oturumdan yüklenen mandal: `bosta_kapanis` / `eylem_sifirla` sıfırlaması `False` → `True` YAŞADI (yüklenen mandal ALARM
     bandı değil "boşta kapanış" nötr satırı olurdu); iç neden ayrıştırması `split(":", 1)` → `split(":", 2)` ve 60 karakter sınırı.
  4. `eylem_birak` sınırları (metin 500, neden 80 — `mandalla`nın 80'iyle EŞ olmalı) ve `eylemler` süzgeci (`and` → `or`).
  5. `mkdir(parents=True)` → `False` YAŞADI (iç içe eksik dizinde mandal diske gitmezdi).
Eşdeğerler `esdeger.json`'da gerekçeli: tip ek açıklaması · yalnız günlük `exc_info` bayrağı · açılış / kapanış / kayıp nesil artışının
MİKTARI (bayrak kuruluyken her START kapısı nesilden önce bayrağı görür; nesil yalnız eşitlikle karşılaştırılır) · `[:80]` (önceki
oturum nedeni en çok 14 + 60 = 74 karakter) · `exists()` OSError kolunda `var=True` (okuma da aynı sonuca düşer) · iş parçacığı
`daemon` bayrağı · mandal JSON'unda `ensure_ascii` (geri okuma aynı).
"""

from __future__ import annotations

import json
import os
import stat

from pemf_backend.common import translate as ceviri
from pemf_backend.device import estop_latch


def _kanca_ile(fn):
    """Yazım hatası kancasını bu test için bağla; eskisini geri döndüren kapatıcı ver."""
    eski = estop_latch._yazim_hatasi_kancasi
    estop_latch.yazim_hatasi_kancasi_bagla(fn)
    return lambda: estop_latch.yazim_hatasi_kancasi_bagla(eski)


def test_MT1_A1_eylem_metni_500_neden_80_karakterde_kirpilir_UZUN_nedenli_mandala_ULASIR():
    uzun_neden = "n" * 100
    estop_latch.eylem_birak(uzun_neden, "m" * 600, metinler={"tr": "t" * 600, "en": "", "x": 5})
    estop_latch.mandalla(uzun_neden)
    d = estop_latch.durum()
    assert d["neden"] == "n" * 80
    assert d["eylem"] == "m" * 500, (
        "bırakılan eylem aynı (80 karakterlik) nedenli mandala ulaşmalı ve 500'de kırpılmalı"
    )
    assert d["eylemler"] == {"tr": "t" * 500}, "boş dize ve dize olmayan karşılık ALINMAZ"


def test_MT1_A1_onceki_oturum_ic_nedeni_KORUNUR_ve_60_karakterde_sinirlanir(tmp_path):
    yol = tmp_path / "estop_mandali.json"
    yol.write_text(json.dumps({"aktif": True, "neden": "onceki_oturum:stm_kopma:ayrinti"}), encoding="utf-8")
    assert estop_latch.kalicilik_kur(yol)["neden"] == "onceki_oturum:stm_kopma:ayrinti"
    estop_latch.kalicilik_kapat()
    estop_latch.sifirla("test")
    yol.write_text(json.dumps({"aktif": True, "neden": "r" * 100}), encoding="utf-8")
    assert estop_latch.kalicilik_kur(yol)["neden"] == "onceki_oturum:" + "r" * 60


def test_MT1_A1_onceki_oturum_mandali_ALARM_olarak_yuklenir_bosta_kapanis_ve_eylem_SIFIRLANIR(tmp_path):
    estop_latch.eylem_birak("x", "EYLEM", sifirla_soyler=True, metinler={"en": "ACTION"})
    estop_latch.mandalla("x", bosta_kapanis=True)
    once = estop_latch.durum()
    assert once["bostaKapanis"] is True and once["eylemSifirlaSoyler"] is True and once["eylem"] == "EYLEM"
    yol = tmp_path / "estop_mandali.json"
    yol.write_text(json.dumps({"aktif": True, "neden": "manual"}), encoding="utf-8")
    d = estop_latch.kalicilik_kur(yol)
    assert d["aktif"] is True and d["oncekiOturum"] is True
    assert d["bostaKapanis"] is False, "önceki oturum mandalı ALARM bandıdır, boşta kapanış nötr satırı DEĞİL"
    assert d["eylemSifirlaSoyler"] is False
    assert d["eylem"] == "" and d["eylemler"] == {}


def test_MT1_A1_disk_yazimi_BASARISIZSA_False_doner_FIRLATMAZ_yol_TEKNIK_ayrintida_ve_gunlukte(tmp_path, caplog):
    engel = tmp_path / "dosya_degil_dizin"
    engel.write_text("x", encoding="utf-8")  # üst dizinin yerinde DOSYA → mkdir / yazım başarısız
    yol = engel / "estop_mandali.json"
    estop_latch.kalicilik_kur(yol)
    bildirimler: list = []
    geri = _kanca_ile(bildirimler.append)
    try:
        estop_latch.mandalla("test")
        assert estop_latch.diske_yaz() is False
        assert bildirimler, "yazım hatası ekran bildirimine (kanca) iletilmeli"
        assert bildirimler[-1]["yazilamadi"] is True
        assert bildirimler[-1]["yol"] == str(yol) and str(yol) in caplog.text  # destek için
        assert yol.name not in str(bildirimler[-1]["mesajlar"]), "Y849: kullanıcının okuduğu metinde dosya yolu yok"
        assert "yol" not in estop_latch.yazim_durumu(), "auth-muaf uç yolu vermez"
        assert estop_latch.yazim_durumu()["yazilamadi"] is True
    finally:
        geri()


def test_MT1_A1_acilis_bildirimi_okunamayan_KURULU_dosyada_GERI_GELECEK_der(tmp_path):
    yol = tmp_path / "estop_mandali.json"
    yol.mkdir()  # dosyanın yerinde DİZİN → okunamaz (mandal KURULU) + yazılamaz
    bildirimler: list = []
    geri = _kanca_ile(bildirimler.append)
    try:
        estop_latch.kalicilik_kur(yol)
    finally:
        geri()
    assert bildirimler, "Y64: yazılamaz dosya AÇILIŞTA bildirilir"
    assert bildirimler[-1]["yenidenBaslatmada"] == ceviri.t("estop.sonuc.gelecek", dil="tr")
    assert bildirimler[-1]["yol"] == str(yol) and yol.name not in bildirimler[-1]["mesaj"]


def test_MT1_A1_acilis_bildirimi_salt_okunur_KURULU_OLMAYAN_dosyada_KORUNMAYACAK_der(tmp_path):
    yol = tmp_path / "estop_mandali.json"
    yol.write_text(json.dumps({"aktif": False, "neden": ""}), encoding="utf-8")
    os.chmod(yol, stat.S_IREAD)
    bildirimler: list = []
    geri = _kanca_ile(bildirimler.append)
    try:
        d = estop_latch.kalicilik_kur(yol)
    finally:
        geri()
        os.chmod(yol, stat.S_IREAD | stat.S_IWRITE)
    assert d["aktif"] is False
    assert bildirimler and bildirimler[-1]["yenidenBaslatmada"] == ceviri.t("estop.sonuc.korunmayacak", dil="tr")


def test_MT1_A1_mandal_dosyasi_IC_ICE_eksik_dizinde_de_YAZILIR(tmp_path):
    """`yol.parent.mkdir(parents=True)`: veri kökünün alt dizinleri henüz yoksa (ilk kurulum / taşınan kök) mandal yine diske gider —
    `parents=False` mutantı birden çok eksik düzeyde yazımı düşürüyordu (Y46: yeniden başlatmada mandal geri gelmezdi)."""
    yol = tmp_path / "a" / "b" / "c" / "estop_mandali.json"
    estop_latch.kalicilik_kur(yol)
    estop_latch.mandalla("manual")
    assert estop_latch.diske_yaz() is True
    assert json.loads(yol.read_text(encoding="utf-8"))["aktif"] is True


def test_MT1_A1_kalicilik_BAGLI_DEGILKEN_diske_yaz_False_doner():
    """Belgelenmiş sözleşme ("@return yazıldı mı"): kalıcılık bağlanmamışken yazım YAPILMAZ ve False döner."""
    estop_latch.kalicilik_kapat()
    estop_latch.mandalla("manual")
    assert estop_latch.diske_yaz() is False


def test_MT1_A1_YENI_mandal_onceki_oturum_bandini_KALDIRIR(tmp_path):
    """`mandalla` `onceki_oturum = False` → `True` YAŞADI: bu oturumda basılan ACİL DURDUR arayüze "önceki oturumda ACİL DURDUR —
    sıfırlanmadı" (Y46) diye giderdi. Önceki oturum mandalı yüklüyken yeni bir mandal da bandı bu oturumun mandalına çevirir."""
    estop_latch.mandalla("manual")
    assert estop_latch.durum()["oncekiOturum"] is False
    estop_latch.sifirla("test")
    yol = tmp_path / "estop_mandali.json"
    yol.write_text(json.dumps({"aktif": True, "neden": "manual"}), encoding="utf-8")
    assert estop_latch.kalicilik_kur(yol)["oncekiOturum"] is True
    estop_latch.mandalla("stm_disconnected")
    d = estop_latch.durum()
    assert d["oncekiOturum"] is False and d["neden"] == "stm_disconnected"


def test_MT1_A1_sifirla_onceki_oturum_isaretini_KALDIRIR(tmp_path):
    """`sifirla` `onceki_oturum = False` → `True` YAŞADI: Sıfırla'dan sonra durum "önceki oturumdan kalan mandal" demeye devam ederdi."""
    yol = tmp_path / "estop_mandali.json"
    yol.write_text(json.dumps({"aktif": True, "neden": "manual"}), encoding="utf-8")
    assert estop_latch.kalicilik_kur(yol)["oncekiOturum"] is True
    assert estop_latch.sifirla("operator") is True
    d = estop_latch.durum()
    assert d["aktif"] is False and d["oncekiOturum"] is False

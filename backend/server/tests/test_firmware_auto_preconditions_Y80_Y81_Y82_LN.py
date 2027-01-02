# -*- coding: utf-8 -*-
"""LN L1 — oto-firmware'i açmadan önceki BACKEND önkoşulları (DALGA-1-KAPANIS §6 (1)): Y80 · Y81 · Y82.

Sahip kararları (SAHIP-CEVAPLARI.md):
  * Y80 (S-İH1) — aynı SHA'lı ikili bu cihazda otomatik olarak YALNIZ BİR KEZ denenir; kart hedef sürümü bildirmezse veri kökünde
    kalıcı kayıt (`firmware_yedek/son_yakma.json`: SHA, hedef, kartın bildirdiği, zaman); sonraki açılışlarda o SHA otomatik
    YAKILMAZ, `/api/health` "sürüm tutmadı — elle bakın" der; ilk yakmanın yedeği tutma sınırıyla BUDANMAZ.
  * Y81 (S-İH2) — otomatik yakma KAPALIYKEN uyum kuralı "uyumsuz" derse backend `istemciGeriAlinmali=True` bildirir (launcher geri
    alır); bayrak açıkken önce ileri gidilir (H-10.1).
  * Y82 (S-İH3 · O-1.2) — `/api/health` `firmwareGuncelleme.yakiliyor` (yalnız-ek); yakmadan ÖNCE "yarım yakma" kaydı, doğrulamadan
    SONRA silinir; açılışta kayıt görülürse kart sürümü doğrulanır, uyumsuzsa yedekten eski firmware'e GERİ DÖNÜLÜR.

SAHTE EN ALT KATTA: ağ = `update_manager._pinli_ac` (manifest + ikili gövdesi), yakıcı = `pemf_backend.update.stm_flash._kos` (`STM32_Programmer_CLI`
komutlarını bir sahte FLASH üzerinde uygular) + `programmer_cli`. Karar, indirme, SHA, yedek, yakma, geri okuma, banner ve tutma sınırı
GERÇEK kodla koşar. ⚠️ Bu makinede gerçek `STM32_Programmer_CLI.exe` VAR — `programmer_cli` HER testte sahtelenir (hafıza).
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from pemf_backend.update import version_compat as su

from pemf_testkit.shared.firmware_auto_preconditions_Y80_Y81_Y82_LN import BANNER, KURAL, _ac, _yeni_surec, ortam


class SurecOldu(BaseException):
    """Yakma sırasında sürecin öldürülmesi (launcher kill / elektrik) — hiçbir `except Exception` yakalamaz."""


# ══════════════════════════════════════════════════════════════════════════════
# Y81 — bayrak KAPALIYKEN uyumsuz çift → launcher'a geri alma sinyali
# ══════════════════════════════════════════════════════════════════════════════


def test_KRITIK_Y81_bayrak_KAPALIYKEN_ileri_plan_varken_de_istemciGeriAlinmali_TRUE(ortam):
    d = _ac(ortam, uygula=False)
    assert d["eylem"] == su.FIRMWARE_GUNCELLE and d["uyum"] is False, f"aparat: plan {d}"
    assert d["istemciGeriAlinmali"] is True, (
        "Y81: otomatik yakma KAPALI + kesin uyumsuz + STM bağlı → firmware yakılmayacak, uyumsuz çift kalır; backend launcher'a geri alma "
        f"sinyali VERMELİ: {d}"
    )
    assert ortam.kart.yazilan == [] and ortam.d.ikili_istek == 0, (
        "bayrak kapalıyken ikili indirildi / karta yazıldı (Y1)"
    )


@pytest.mark.parametrize(
    "ad,surum,bagli,kural",
    [("uyumlu_kart", "2.4", True, KURAL), ("stm_bagli_degil", "2.3", False, KURAL), ("kural_yok", "2.3", True, [])],
)
def test_KARSIT_Y81_sinyal_yalniz_KESIN_uyumsuz_ve_STM_bagliyken(ortam, monkeypatch, ad, surum, bagli, kural):
    monkeypatch.setattr(ortam.fm, "_kurallar", lambda _m: kural)
    d = _ac(ortam, surum=surum, bagli=bagli, uygula=False)
    assert d["istemciGeriAlinmali"] is False, f"{ad}: launcher yanlış yere geri alma sinyali alır: {d}"


def test_KARSIT_Y81_bayrak_ACIKKEN_once_ILERI_gidilir_sinyal_YOK(ortam):
    ortam.d.kart_bildirir = "2.4"
    d = _ac(ortam, uygula=True)
    assert d["uygulandi"] is True and d["istemciGeriAlinmali"] is False, f"bayrak açıkken ileri gidilmeli (H-10.1): {d}"
    assert len(ortam.kart.yazilan) == 1


def test_KRITIK_Y81_GERCEK_acilis_yolunda_bayrak_YOKKEN_sinyal_TRUE(ortam, monkeypatch):
    """`backend_service._donanim_guncellemesi_safe` (açılış kararı) — bayrak ortamda YOK (Y1 varsayılanı)."""
    import pemf_backend.backend_service as bs

    monkeypatch.delenv("PEMF_FW_AUTO_UPDATE", raising=False)
    core = SimpleNamespace(
        stm_is_connected=True,
        stm_kimlik=SimpleNamespace(surum="DDS v2.3"),
        stm_banner_isareti=lambda: 1,
        stm_banner_bekle=lambda isaret, sure: BANNER.format("2.3"),
    )
    import logging

    bs._donanim_guncellemesi_safe(core, logging.getLogger("test"))
    d = ortam.fm.durum()
    assert d["eylem"] == su.FIRMWARE_GUNCELLE and d["istemciGeriAlinmali"] is True, f"gerçek açılış yolu: {d}"
    assert ortam.kart.yazilan == [], "bayrak yokken karta yazıldı"


# ══════════════════════════════════════════════════════════════════════════════
# Y80 — aynı SHA bir kez · ilk yedek budanmaz
# ══════════════════════════════════════════════════════════════════════════════


def test_KRITIK_Y80_ayni_SHA_YALNIZ_BIR_KEZ_otomatik_denenir(ortam):
    d1 = _ac(ortam)
    assert d1["uygulandi"] is False and "hedef sürümü bildirmedi" in d1["hata"], f"aparat: ilk deneme {d1}"
    assert len(ortam.kart.yazilan) == 1
    kayit = json.loads((ortam.kok / "son_yakma.json").read_text(encoding="utf-8"))
    assert kayit["sha256"] == hashlib.sha256(ortam.d.ikili).hexdigest() and kayit["hedef"] == "2.4", kayit
    assert kayit["kartin_bildirdigi"] == "2.3" and kayit.get("zaman"), kayit

    _yeni_surec(ortam)
    d2 = _ac(ortam)
    assert len(ortam.kart.yazilan) == 1, (
        f"Y80: aynı SHA'lı ikili İKİNCİ açılışta yeniden yakıldı ({ortam.kart.yazilan}) — her açılış yakar, 5 açılışta asıl yedek budanırdı"
    )
    assert d2["uygulandi"] is False and "sürüm tutmadı" in d2["hata"] and "elle" in d2["hata"], (
        f"/api/health 'sürüm tutmadı — elle bakın' demiyor: {d2}"
    )
    assert ortam.d.ikili_istek == 1, "engellenen SHA yine de indirildi"


def test_KARSIT_Y80_FARKLI_SHA_yine_denenir(ortam):
    _ac(ortam)
    _yeni_surec(ortam)
    ortam.d.ikili = b"DUZELTILMIS-2.4-" * 40  # yeni yayın: başka ikili
    _ac(ortam)
    assert len(ortam.kart.yazilan) == 2, (
        "farklı SHA'lı yeni yayın engellendi — düzeltilmiş ikili bir daha hiç yakılamazdı"
    )


def test_KRITIK_Y80_ilk_yakmanin_yedegi_TUTMA_sinirinda_BUDANMAZ(ortam):
    ilk = None
    for i in range(ortam.fm.FIRMWARE_YEDEK_TUT + 3):
        ortam.d.ikili = f"YENI-FW-{i}-".encode() * 40
        _ac(ortam)
        yedekler = sorted(ortam.kok.glob("pemf_yedek_*.bin"))
        if ilk is None:
            ilk = yedekler[0].name
        _yeni_surec(ortam)
        __import__("time").sleep(1.05)  # yedek adı saniye çözünürlüklü zaman damgası
    kalan = sorted(p.name for p in ortam.kok.glob("pemf_yedek_*.bin"))
    assert ilk in kalan, f"Y80: İLK yakmanın yedeği (asıl saha firmware'i) budandı: {kalan}"
    assert len(kalan) == ortam.fm.FIRMWARE_YEDEK_TUT + 1, (
        f"tutma sınırı (en yeni {ortam.fm.FIRMWARE_YEDEK_TUT} + ilk) uygulanmadı: {kalan}"
    )


# ══════════════════════════════════════════════════════════════════════════════
# Y82 — yakılıyor alanı · yarım yakma kaydı · açılış kurtarması
# ══════════════════════════════════════════════════════════════════════════════


def test_KRITIK_Y82_durum_yakiliyor_PENCERE_ile_AYNI_ve_SAGLIK_ucunda(ortam):
    from pemf_backend.api import system_router
    from pemf_backend.device import firmware_flash_window as pencere

    assert ortam.fm.durum().get("yakiliyor") is False, ortam.fm.durum()
    with pencere.ac():
        assert ortam.fm.durum().get("yakiliyor") is True, "yakma penceresi açıkken `yakiliyor` True değil"
        assert system_router._firmware_guncelleme_durumu().get("yakiliyor") is True, (
            "sağlık ucunun alanı `yakiliyor` taşımıyor"
        )
    assert ortam.fm.durum().get("yakiliyor") is False


def test_KRITIK_Y82_yarim_kayit_YAKMADAN_ONCE_yazilir_DOGRULAMADAN_SONRA_silinir(ortam):
    gorulen = {}

    def _yazmada(ikili):
        if "yarim" in gorulen:
            return
        k = ortam.kok / "yarim_yakma.json"
        gorulen["yarim"] = json.loads(k.read_text(encoding="utf-8")) if k.exists() else None

    ortam.kart.yazmada = _yazmada
    ortam.d.kart_bildirir = "2.4"
    d = _ac(ortam)
    assert d["uygulandi"] is True, d
    y = gorulen.get("yarim")
    assert y is not None, "yakma (-w) başladığında 'yarım yakma' kaydı YOKTU — yarıda kalan yakma açılışta tanınamaz"
    assert y["sha256"] == hashlib.sha256(ortam.d.ikili).hexdigest() and y["hedef"] == "2.4", y
    assert Path(y["yedek"]).is_file(), f"kayıttaki yedek dosyası yok: {y}"
    assert not (ortam.kok / "yarim_yakma.json").exists(), "doğrulamadan SONRA 'yarım yakma' kaydı SİLİNMEDİ"


def test_KRITIK_Y82_yarim_kayit_YAZILAMAZSA_karta_YAZILMAZ(ortam, monkeypatch):
    gercek = ortam.fm._kayit_yaz

    def _yarim_yazilamaz(kok, ad, veri):
        if ad == ortam.fm.YARIM_YAKMA_DOSYASI:
            raise PermissionError(13, "firmware_yedek yazılamıyor (sahte)")
        return gercek(kok, ad, veri)

    monkeypatch.setattr(ortam.fm, "_kayit_yaz", _yarim_yazilamaz)
    d = _ac(ortam)
    assert ortam.kart.yazilan == [], (
        "Y82: 'yarım yakma' kaydı YAZILAMADI ama karta yazıldı — yarıda kalırsa açılış tanıyamaz"
    )
    assert f"[{ortam.sy.YARIM_KAYIT_YAZILAMADI}]" in d["hata"] and d["uygulandi"] is False, d
    assert not (ortam.kok / "son_yakma.json").exists(), (
        "karta YAZILMAYAN deneme Y80 kaydına işlendi (aynı SHA haksız yere engellenir)"
    )


def test_KRITIK_Y82_yakma_YARIDA_kalirsa_kayit_KALIR(ortam):
    def _ol(ikili):
        raise SurecOldu()

    ortam.kart.yazmada = _ol
    with pytest.raises(SurecOldu):
        _ac(ortam)
    assert (ortam.kok / "yarim_yakma.json").exists(), "süreç yakma sırasında öldüğünde 'yarım yakma' kaydı KALMALI"


def _yarim_birak(ortam):
    def _ol(ikili):
        ortam.kart.flash[:16] = b"\xff" * 16  # yarım yazılmış uygulama alanı
        raise SurecOldu()

    ortam.kart.yazmada = _ol
    with pytest.raises(SurecOldu):
        _ac(ortam)
    ortam.kart.yazmada = None
    kayit = json.loads((ortam.kok / "yarim_yakma.json").read_text(encoding="utf-8"))
    _yeni_surec(ortam)
    return kayit


def test_KRITIK_Y82_acilista_yarim_kayit_ve_kart_HEDEFI_bildirmiyor_YEDEKTEN_geri_donulur(ortam):
    kayit = _yarim_birak(ortam)
    oncesi = len(ortam.kart.yazilan)
    ortam.d.kart_bildirir = "2.3"
    d = _ac(ortam)
    assert Path(kayit["yedek"]).name in ortam.kart.yazilan[oncesi:], (
        f"Y82: yarım kalan yakmadan sonra yedek (eski firmware) karta GERİ YAZILMADI: {ortam.kart.yazilan}"
    )
    assert bytes(ortam.kart.flash[: len(ortam.kart.eski)]) == ortam.kart.eski, (
        "geri dönüşten sonra kart eski firmware'de değil"
    )
    assert not (ortam.kok / "yarim_yakma.json").exists(), "geri dönüş doğrulandı ama 'yarım yakma' kaydı silinmedi"
    assert (d.get("yarimYakma") or {}).get("sonuc") == "geri_donuldu", f"durum geri dönüşü söylemiyor: {d}"
    assert ortam.kart.yazilan[oncesi:] == ["pemf_fw.bin", Path(kayit["yedek"]).name], (
        f"yarım kart önce aynı yazılımla (Y843), kart hedefi bildirmeyince yedekle — BİRER kez — yazılmalı: {ortam.kart.yazilan}"
    )
    _ac(ortam)
    assert len(ortam.kart.yazilan) == oncesi + 2, "kurtarmadan sonra aynı SHA yeniden yakıldı (Y80)"


def test_KARSIT_Y82_kart_HEDEFI_bildiriyorsa_geri_DONULMEZ_kayit_silinir(ortam):
    _yarim_birak(ortam)
    oncesi = len(ortam.kart.yazilan)
    ortam.d.kart_bildirir = "2.4"
    ortam.kart.flash[: len(ortam.d.ikili)] = ortam.d.ikili  # Y876: yazma tamamlanmışsa belleği de tamdır
    d = _ac(ortam, surum="2.4")
    assert ortam.kart.yazilan[oncesi:] == [], f"kart hedef sürümü bildirirken yedek geri yazıldı: {ortam.kart.yazilan}"
    assert not (ortam.kok / "yarim_yakma.json").exists()
    assert (d.get("yarimYakma") or {}).get("sonuc") == "tamamlanmis", d


@pytest.mark.parametrize("ad,bagli,uygula", [("bayrak_kapali", True, False), ("stm_bagli_degil_Y76", False, True)])
def test_KARSIT_Y82_bayrak_kapali_ya_da_STM_yokken_KARTA_dokunulmaz_kayit_KALIR(ortam, ad, bagli, uygula):
    kayit = _yarim_birak(ortam)
    oncesi = len(ortam.kart.yazilan)
    d = _ac(ortam, surum="2.3" if bagli else "", bagli=bagli, uygula=uygula)
    assert ortam.kart.yazilan[oncesi:] == [], (
        f"{ad}: karta yazıldı ({ortam.kart.yazilan}) — Y1 / Y76: bu kipte ASLA yakılmaz"
    )
    assert (ortam.kok / "yarim_yakma.json").exists(), f"{ad}: kurtarılmamış 'yarım yakma' kaydı silindi"
    y = d.get("yarimYakma") or {}
    assert y.get("sonuc") == "elle" and kayit["yedek"] in (y.get("ayrinti") or ""), (
        f"{ad}: durum elle kurtarmayı + yedeği söylemiyor: {d}"
    )

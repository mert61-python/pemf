# -*- coding: utf-8 -*-
"""Y843 (2.4.5) — ÖNERİLEN KART YAZILIMI: kart uyumlu ama eskiyse program boştayken yeniler; tutmazsa klinik eski yazılımla çalışır.

KARAR (sahip 31-12): kart yazılımı 2.7 programla birlikte gider. Kart 2.6 da çalıştığı için bu yazma hiçbir koşulda kliniği durduramaz:
bobin kapanmaz, başlatıcı programı geri almaz, süren seansın kartına dokunulmaz (seri numarasını sormak bile kartı yeniden başlatır).
Yazımı yarıda kesilen kart konuşmaz → bağlantı olayı gelmez; ST-Link'i takılınca kendiliğinden yeniden yazılır.

KAPI: GERÇEK `acilis_denetimi` → `_firmware_uygula` → `stm_flash.yakma_akisi`; EN ALT katlar sahte (`_kos`, `_pinli_ac`, açılış satırı)."""

from __future__ import annotations

import json
import logging
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from pemf_backend.update import version_compat as su

from pemf_testkit import kok
from pemf_testkit.shared.board_check_Y809 import (  # noqa: F401 — `o` / `cihaz` / `tetik` / `ortam` fikstürleri
    BASKA_SN,
    PAKET_IKILISI,
    _bekle,
    _ekran,
    _Oldu,
    _sha,
    _sn,
    _varlik,
    cihaz,
    o,
    ortam,
    tetik,
)
from pemf_testkit.shared.firmware_auto_preconditions_Y80_Y81_Y82_LN import BANNER, KURAL, _yeni_surec
from pemf_testkit.stlink_fake import TEK_SN

ESKI, YENI = "2.4", "2.5"
SHA = _sha(PAKET_IKILISI)


@pytest.fixture()
def y(o, cihaz):  # noqa: F811
    """Uyumlu 2.4 kartı takılı, paket 2.5 öneriyor. Kartın açılış satırı BELLEĞİNDEKİ yazılımdan türer; ST-Link'e her soru kartı yeniden
    başlatır (`y.soru`). `y.ariza(adım)` yakıcıyı o adımda düşürür."""
    o.paketle(surum=YENI, onerilen=YENI, revizyon=2)
    o.mp.setenv("PEMF_FW_AUTO_UPDATE", "1")
    o.soru, o.sorun, o.surumler = [], [], {PAKET_IKILISI: YENI}
    alt = o.sy._kos

    def _kos(cli, a, timeout=300.0):
        a = list(a)
        adim = "liste" if a[:1] == ["-l"] else "yaz" if "-w" in a else "oku" if "-r" in a else "baslat"
        if adim == "liste":
            o.soru.append(1)
        for s in o.sorun:
            sonuc = s(adim, a)
            if sonuc is not None:
                return sonuc
        return alt(cli, a, timeout)

    o.mp.setattr(o.sy, "_kos", _kos)

    def _satir(_isaret=0, _sure=0.0):
        bellek = bytes(o.kart.flash)
        for imaj, surum in o.surumler.items():
            if bellek.startswith(imaj):
                return BANNER.format(surum)
        return BANNER.format(ESKI) if bellek.startswith(o.kart.eski) else None

    o.satir = _satir
    o.kaynak = o.sy.BannerKaynagi(isaret=lambda: 0, bekle=lambda i, s: o.satir(i, s))
    o.cihaz = cihaz

    def denetle(surum=ESKI, bagli=True, uygula=True, kart_degisti=None):
        return o.fm.acilis_denetimi(
            firmware_surum=surum, stm_bagli=bagli, uygula=uygula, banner_kaynagi=o.kaynak, kart_degisti=kart_degisti
        )

    o.denetle = denetle
    o.sonraki_takis = o.fm.kart_ayrildi
    o.eski_kartta = lambda: bytes(o.kart.flash[: len(o.kart.eski)]) == o.kart.eski
    return o


def _klinik_calisiyor(d) -> None:
    assert d["istemciGeriAlinmali"] is False and d["uyum"] is True, f"önerilen yazma kliniği durdurdu: {d}"


def _yazma_hatasi(adim, a):
    return (1, "sahte: yazılamadı") if adim == "yaz" and Path(a[a.index("-w") + 1]).name == "pemf_fw.bin" else None


# ══ karar ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize(
    ("kart", "onerilen", "imaj", "bagli", "eylem"),
    [
        ("2.5", "2.7", "2.7", True, su.FIRMWARE_ONERILEN),
        ("2.6.9", "2.7", "2.7", True, su.FIRMWARE_ONERILEN),
        ("2.7", "2.7", "2.7", True, su.EYLEM_YOK),
        ("2.8", "2.7", "2.7", True, su.EYLEM_YOK),  # yeni kart geri çevrilmez
        ("2.6", "", "2.7", True, su.EYLEM_YOK),  # 2.4.4 ve öncesi: öneri okunmaz
        ("2.6", "2.7", "2.6", True, su.EYLEM_YOK),  # önerilenin imajı kuralda yok
        ("2.6", "yeni", "yeni", True, su.EYLEM_YOK),
        ("2.6", "2.7", "2.7", False, su.EYLEM_YOK),
        ("2.4", "2.7", "2.7", True, su.FIRMWARE_GUNCELLE),  # zorunlu kural AYNEN
    ],
)
def test_KRITIK_Y843_onerilen_YALNIZ_uyumlu_ve_KESIN_eski_kartta(kart, onerilen, imaj, bagli, eylem):
    kural = [{"clientMin": "1.9.51", "clientMax": "", "firmwareMin": "2.5", "firmwareMax": ""}]
    p = su.plan_yap("2.4.5", kart, kural, yeni_firmware=imaj, stm_bagli=bagli, onerilen=onerilen)
    assert p.eylem == eylem, p


def test_KRITIK_Y843_onerilen_istemciyle_UYUMSUZSA_yazilmaz():
    kural = [{"clientMin": "2.4.5", "clientMax": "", "firmwareMin": "2.5", "firmwareMax": "2.6"}]
    assert su.plan_yap("2.4.5", "2.6", kural, yeni_firmware="2.7", onerilen="2.7").eylem == su.EYLEM_YOK


def test_KRITIK_Y843_INTERNETSIZ_uyumlu_eski_kart_onerilene_YENILENIR(y):
    d = y.denetle()
    assert d["uygulandi"] is True and d["firmwareSurum"] == YENI and y.d.ikili_istek == 0, d
    assert d["onerilen"]["durum"] == y.fm.OD_YAZILDI and d["kural"] == {"kaynak": "paket", "revizyon": 2}
    _klinik_calisiyor(d)
    durumlar = [m["data"]["durum"] for m in y.yayin if m["type"] == "kart_guncelleme"]
    assert durumlar == ["guncelleniyor", "uyumlu"], durumlar
    assert not y.fm._yarim_kaydi_var() and not (y.kok / "son_yakma.json").exists()


def test_KRITIK_Y843_guncel_karta_HIC_dokunulmaz_numarasi_bile_SORULMAZ(y):
    d = y.denetle(YENI)
    assert y.kart.yazilan == [] and y.soru == [] and d["onerilen"] is None
    assert y.ekran() == _ekran("uyumlu", kart=YENI, hedef="")


def test_KRITIK_Y843_otomatik_yazim_KAPALIYSA_yalniz_olculur(y):
    d = y.denetle(uygula=False)
    assert y.kart.yazilan == [] and y.soru == [] and d["onerilen"]["durum"] == y.fm.OD_OLCULDU
    _klinik_calisiyor(d)
    assert y.ekran() == _ekran("uyumlu", kart=ESKI, hedef="")


# ══ yazma tutmazsa ════════════════════════════════════════════════════════════════════════════════════════════════════════════


def _geri_okuma_farkli(y):
    def _s(adim, a):
        if (
            adim == "oku"
            and int(a[a.index("-r") + 2]) == len(PAKET_IKILISI)
            and bytes(y.kart.flash).startswith(PAKET_IKILISI)
        ):
            Path(a[a.index("-r") + 3]).write_bytes(b"\0" * len(PAKET_IKILISI))
            return 0, "sahte: bozuk okundu"
        return None

    return _s


ARIZALAR = {
    "yazici_hatasi": lambda y: y.sorun.append(_yazma_hatasi),
    "geri_okuma": lambda y: y.sorun.append(_geri_okuma_farkli(y)),
    "kart_konusmuyor": lambda y: y.surumler.clear(),
    "baska_surum": lambda y: y.surumler.update({PAKET_IKILISI: "2.9"}),
}


@pytest.mark.parametrize("ariza", ARIZALAR)
def test_KRITIK_Y843_yazma_TUTMAZSA_eski_yazilima_doner_klinik_CALISIR_iki_denemede_birakir(y, ariza):
    ARIZALAR[ariza](y)
    d = y.denetle()
    _klinik_calisiyor(d)
    assert y.eski_kartta() and not y.fm._yarim_kaydi_var(), f"{ariza}: kart eski yazılımına dönmedi"
    assert d["uygulandi"] is False and d["onerilen"]["durum"] == y.fm.OD_TUTMADI and d["onerilen"]["neden"], d
    assert y.ekran() == _ekran("eski_surumle", "yok", kart=ESKI, hedef=YENI) and y.fm.bekleme_nedeni() in (
        "",
        "ag_kurali",
    )
    # aynı takışta (internet geldi, denetim yinelendi): yazılmaz, satır kalır
    n, soru = len(y.kart.yazilan), len(y.soru)
    d = y.denetle()
    assert (len(y.kart.yazilan), len(y.soru)) == (n, soru) and d["onerilen"]["durum"] == y.fm.OD_DENENDI
    assert y.ekran() == _ekran("eski_surumle", "yok", kart=ESKI, hedef=YENI)
    # sonraki takış: ikinci ve SON deneme
    y.sonraki_takis()
    d = y.denetle()
    _klinik_calisiyor(d)
    assert y.eski_kartta() and y.ekran() == _ekran("eski_surumle", "destek", kart=ESKI, hedef=YENI)
    kayit = json.loads((y.kok / "son_yakma.json").read_text(encoding="utf-8"))
    assert kayit["sayi"] == 2 and kayit["neden"].startswith("[")
    # program yeniden açıldı: kart rahat bırakılır, ekranda satır yok, destek paketi nedeni taşır
    n = len(y.kart.yazilan)
    _yeni_surec(y)
    d = y.denetle()
    assert len(y.kart.yazilan) == n and d["onerilen"]["durum"] == y.fm.OD_BIRAKILDI and "[" in d["onerilen"]["neden"], d
    assert y.ekran() == _ekran("uyumlu", kart=ESKI, hedef="")
    _klinik_calisiyor(d)
    soru = len(y.soru)
    y.denetle()
    assert len(y.soru) == soru, "bırakılan kart her denetimde yeniden başlatılıyor"
    # başka kartın hakkı ayrıdır
    y.sonraki_takis()
    _sn(y, BASKA_SN)
    y.denetle()
    assert len(y.kart.yazilan) > n, "A kartının denemeleri B kartını engelledi"


def test_KRITIK_Y843_ikinci_deneme_TUTARSA_kart_yenilenir(y):
    y.sorun.append(_yazma_hatasi)
    y.denetle()
    y.sorun.clear()
    y.sonraki_takis()
    assert y.denetle()["uygulandi"] is True and y.ekran() == _ekran("uyumlu", kart=YENI, hedef=YENI)


def test_KRITIK_Y843_geri_donus_sirasinda_basilan_ACIL_DURDUR_karti_yarim_BIRAKMAZ(y):
    def _kilitlenir(adim, a):
        sonuc = _yazma_hatasi(adim, a)
        if sonuc is not None:
            y.kart.flash[:16] = b"\xff" * 16
            y.cihaz.kilit["kapali"] = True
        return sonuc

    y.sorun.append(_kilitlenir)
    y.denetle()
    assert y.eski_kartta() and not y.fm._yarim_kaydi_var()


def test_KRITIK_Y843_yedek_ALINAMAZSA_yazilmaz_klinik_calisir(y):
    y.sorun.append(lambda adim, a: (1, "sahte: okunamadı") if adim == "oku" else None)
    d = y.denetle()
    _klinik_calisiyor(d)
    assert y.kart.yazilan == [] and f"[{y.sy.YEDEK_ALINAMADI}]" in d["onerilen"]["neden"]
    assert y.ekran() == _ekran("eski_surumle", "yok", kart=ESKI, hedef=YENI)
    y.sonraki_takis()
    y.denetle()
    assert y.ekran() == _ekran("eski_surumle", "destek", kart=ESKI, hedef=YENI)
    soru = len(y.soru)
    y.sonraki_takis()
    assert y.denetle()["onerilen"] == {
        "hedef": YENI,
        "durum": y.fm.OD_BIRAKILDI,
        "neden": "bu karta 2 kez yazılamadı, bir daha denenmez: ayrıntı kayıtta yok",
    }
    assert len(y.soru) == soru + 1 and y.kart.yazilan == []


# ══ yazılamıyor: kart çalışıyor, kimseden bir şey istenmez ════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize("neden", ["yakici_yok", "stlink_yok", "stlink_yazarken_gitti", "imaj_yok"])
def test_KRITIK_Y843_yazma_araci_ya_da_imaj_YOKSA_bant_CIKMAZ(y, neden):
    if neden == "yakici_yok":
        y.mp.setattr(y.sy, "programmer_cli", lambda: None)
    elif neden == "imaj_yok":
        (y.dizin / "firmware-images" / "kart.bin").unlink()
    else:
        gercek, cagri = y.sy.stlink_sec, []

        def _sec(*a):
            cagri.append(1)
            return gercek(*a) if neden == "stlink_yazarken_gitti" and len(cagri) == 1 else (None, "sahte: yok")

        y.mp.setattr(y.sy, "stlink_sec", _sec)
    d = y.denetle()
    _klinik_calisiyor(d)
    assert y.kart.yazilan == [] and d["onerilen"]["durum"] == y.fm.OD_YAZILAMIYOR and d["onerilen"]["neden"]
    assert y.ekran() == _ekran("uyumlu", kart=ESKI, hedef="")
    assert y.ls._build_ws_snapshot()["kartGuncelleme"]["kod"] is None
    assert y.fm.bekleme_nedeni() == (y.fm.BK_INTERNET if neden == "imaj_yok" else y.fm.BK_AG_KURALI)


def _mesgul_et(y, engel):
    c = y.cihaz
    if engel == "seans":
        c.mp.setitem(c.api._active_session, "is_active", True)
    elif engel == "bobin":
        c.mp.setattr(c.api.state, "hardware", SimpleNamespace(calisan_bobin_durumu=lambda: {3: {}}))
    elif engel == "kilit":
        c.kilit["kapali"] = True
    else:
        ai = sys.modules.setdefault("pemf_backend.api.ai_router", SimpleNamespace())
        c.mp.setattr(ai, "_ai_hazirlik_thread", SimpleNamespace(is_alive=lambda: True), raising=False)


@pytest.mark.parametrize("engel", ["seans", "bobin", "kilit", "hazirlik"])
@pytest.mark.parametrize("an", ["once", "imaj_alinirken"])
def test_KRITIK_Y843_BOSTA_degilken_kartin_numarasi_bile_SORULMAZ(y, engel, an):
    """`st-info --probe` kartı yeniden başlatır: süren seansın bobinlerini durdururdu."""
    if an == "once":
        _mesgul_et(y, engel)
    else:
        gercek = y.fm._ikili_al
        y.mp.setattr(y.fm, "_ikili_al", lambda g: (gercek(g), _mesgul_et(y, engel))[0])
    d = y.denetle()
    assert y.soru == [] and y.kart.yazilan == [], f"{engel}: süren işin kartına dokunuldu"
    _klinik_calisiyor(d)
    assert d["onerilen"]["durum"] == y.fm.OD_BOSTA and y.fm.bekleme_nedeni() == y.fm.BK_BOSTA
    assert y.ekran() == _ekran("uyumlu", kart=ESKI, hedef=""), "beklerken kullanıcıdan bir şey istenmez"


def test_KRITIK_Y843_yazmadan_hemen_ONCE_mesgul_olursa_da_yazilmaz(y):
    cagri = []

    def _engel():
        cagri.append(1)
        return "" if len(cagri) < 3 else "sahte: seans başladı"

    y.mp.setattr(y.fm, "onerilen_engeli", _engel)
    d = y.denetle()
    assert y.kart.yazilan == [] and d["onerilen"]["durum"] == y.fm.OD_BOSTA and y.fm.bekleme_nedeni() == y.fm.BK_BOSTA


def test_KRITIK_Y843_karar_verilirken_kart_DEGISIRSE_yazilmaz(y):
    d = y.denetle(kart_degisti=lambda: True)
    assert y.kart.yazilan == [] and y.soru == [] and "ESKİ kartındır" in d["onerilen"]["neden"]


# ══ yarıda kalan yazma ════════════════════════════════════════════════════════════════════════════════════════════════════════


def _kablo_cekilir(y):
    """Yazma ortasında kablo gider: bellek yarım, ST-Link artık yok (geri dönüş de yapılamaz)."""

    def _s(adim, a):
        if y.kablo and adim == "yaz":
            y.kart.flash[:64] = b"\xff" * 64
            y.kablo = False
            return 1, "sahte: LIBUSB_ERROR_NO_DEVICE"
        return None if y.kablo else (1, "sahte: ST-Link yok")

    y.kablo = True
    y.sorun.append(_s)


def _yarida_kes(y) -> dict:
    _kablo_cekilir(y)
    d = y.denetle()
    assert y.ekran() == _ekran("yarim_kaldi", "kabloyu_tak", kart="", hedef=YENI), y.ekran()
    assert d["istemciGeriAlinmali"] is False and d["onerilen"]["durum"] == y.fm.OD_TUTMADI
    y.fm.kart_ayrildi()
    assert y.ekran()["durum"] == "yarim_kaldi", "kablo çekilince neden bobinlerin kapalı olduğu ekrandan silindi"
    assert y.fm.yarim_karti_onar(y.kaynak) is False and y.ekran()["durum"] == "yarim_kaldi", "ST-Link yokken onarım"
    return json.loads((y.kok / "yarim_yakma.json").read_text(encoding="utf-8"))


def test_KRITIK_Y843_yarida_kalan_kart_TAKILINCA_kendiliginden_YENIDEN_yazilir(y):
    kayit = _yarida_kes(y)
    assert kayit["sayi"] == 1 and kayit["kart"] == TEK_SN and kayit["url"]
    y.sorun.clear()
    y.yayin.clear()
    assert y.fm.yarim_karti_onar(y.kaynak) is True
    assert bytes(y.kart.flash).startswith(PAKET_IKILISI), "yarım kart yeni yazılımla tamamlanmadı"
    assert not y.fm._yarim_kaydi_var() and y.fm.durum()["yarimYakma"]["sonuc"] == "tamamlandi"
    assert [m["data"]["durum"] for m in y.yayin if m["type"] == "kart_guncelleme"] == ["guncelleniyor", "uyumlu"]
    yedekler = [p.name for p in y.kok.glob("pemf_yedek_*.bin")]
    assert yedekler == [Path(kayit["yedek"]).name], "yarım bellek yedek diye saklandı"


def test_KRITIK_Y843_IKINCI_kez_kesilirse_YEDEKTEN_eski_yazilima_doner(y):
    _yarida_kes(y)
    y.kablo = True  # takıldı; yeniden yazarken bir kez daha çekildi
    assert y.fm.yarim_karti_onar(y.kaynak) is False
    assert json.loads((y.kok / "yarim_yakma.json").read_text(encoding="utf-8"))["sayi"] == 2
    assert y.ekran()["durum"] == "yarim_kaldi", "yeniden takılınca onarılacak kart için 'destek' deniyor"
    y.sorun.clear()
    n = len(y.kart.yazilan)
    assert y.fm.yarim_karti_onar(y.kaynak) is True
    assert y.eski_kartta() and all(ad.startswith("pemf_yedek_") for ad in y.kart.yazilan[n:]), y.kart.yazilan
    assert y.fm.durum()["yarimYakma"]["sonuc"] == "geri_donuldu"
    y.fm.kart_ayrildi()
    assert y.denetle()["onerilen"]["durum"] == y.fm.OD_BIRAKILDI, "iki kez kesilen yazma üçüncü kez denendi"


@pytest.mark.parametrize("ariza", ["geri_okuma", "kart_konusmuyor"])
def test_KRITIK_Y843_yeniden_yazma_da_TUTMAZSA_yakma_akisinin_geri_donusu_YETER(y, ariza):
    _yarida_kes(y)
    y.sorun.clear()
    ARIZALAR[ariza](y)
    n = len(y.kart.yazilan)
    assert y.fm.yarim_karti_onar(y.kaynak) is True
    assert y.eski_kartta() and len(y.kart.yazilan) == n + 2, "yedek iki kez yazıldı ya da hiç yazılmadı"
    kayit = json.loads((y.kok / "son_yakma.json").read_text(encoding="utf-8"))
    assert kayit["sayi"] == 2 and not y.fm._yarim_kaydi_var()


def test_KRITIK_Y843_imaj_ALINAMAZSA_yarim_kart_yedekten_doner_hakki_KALIR(y):
    _yarida_kes(y)
    y.sorun.clear()
    imaj = y.dizin / "firmware-images" / "kart.bin"
    imaj.unlink()
    assert y.fm.yarim_karti_onar(y.kaynak) is True and y.eski_kartta()
    imaj.write_bytes(PAKET_IKILISI)
    assert y.denetle()["onerilen"]["durum"] == y.fm.OD_DENENDI, "onarımın hemen ardından aynı takışta yeniden yazıldı"
    y.sonraki_takis()
    assert y.denetle()["uygulandi"] is True


def test_KRITIK_Y843_onarilamayan_kart_dongude_YAZILMAZ_destek_istenir(y):
    _yarida_kes(y)
    y.kablo = True
    y.sorun[:] = [lambda adim, a: (1, "sahte: bozuk bellek") if adim == "yaz" else None]
    assert y.fm.yarim_karti_onar(y.kaynak) is False
    assert y.ekran() == _ekran("basarisiz", "destek", kart="", hedef=YENI)
    soru = len(y.soru)
    y.sorun.clear()
    assert y.fm.yarim_karti_onar(y.kaynak) is False and y.kart.yazilan == [], "tutmayan onarım yinelendi"
    assert len(y.soru) == soru + 1


def test_KRITIK_Y843_yarim_kart_KILITLIYKEN_yazilmaz_ekran_kilidi_soyler(y):
    _yarida_kes(y)
    y.sorun.clear()
    y.cihaz.kilit["kapali"] = True
    soru = len(y.soru)
    assert y.fm.yarim_karti_onar(y.kaynak) is False and y.kart.yazilan == [] and len(y.soru) == soru
    assert y.ekran() == _ekran("guncellenecek", "kilidi_ac", kart="", hedef=YENI)
    y.cihaz.kilit["kapali"] = False
    assert y.fm.yarim_karti_onar(y.kaynak) is True


def test_KRITIK_Y843_BASKA_sessiz_karta_yarim_kaydi_UYGULANMAZ(y):
    _yarida_kes(y)
    y.sorun.clear()
    _sn(y, BASKA_SN)
    assert y.fm.yarim_karti_onar(y.kaynak) is False and y.kart.yazilan == []


def test_KRITIK_Y843_2_4_4un_KARTSIZ_yarim_kaydi_takili_karta_ayni_yazilimi_yazar(y):
    """2.4.4 yazarken kesildi, 2.4.5 kuruldu: kayıt kartın numarasını ve `sayi`yi taşımaz; kart konuşmaz."""
    y.kok.mkdir(parents=True, exist_ok=True)
    y.kart.flash[:64] = b"\xff" * 64
    kayit = {"sha256": SHA, "hedef": YENI, "yedek": str(y.kok / "pemf_yedek_1.bin"), "zaman": "2026"}
    (y.kok / "yarim_yakma.json").write_text(json.dumps(kayit), encoding="utf-8")
    assert y.fm.yarim_karti_onar(y.kaynak) is True and bytes(y.kart.flash).startswith(PAKET_IKILISI)
    (y.kok / "yarim_yakma.json").write_text("{bozuk", encoding="utf-8")
    n = len(y.kart.yazilan)
    assert y.fm.yarim_karti_onar(y.kaynak) is False and len(y.kart.yazilan) == n


def test_KRITIK_Y843_program_COKERSE_yarim_kart_sonraki_acilista_yeniden_yazilir_kart_konussa_da(y):
    def _ol(_ikili):
        y.kart.flash[:8] = b"\xff" * 8
        raise _Oldu

    y.kart.yazmada = _ol
    with pytest.raises(_Oldu):
        y.denetle()
    y.kart.yazmada = None
    _yeni_surec(y)
    d = y.denetle()  # yarım kart eski sürümü söyleyebildi
    assert d["yarimYakma"]["sonuc"] == "tamamlandi" and d["firmwareSurum"] == YENI and d["onerilen"] is None, d
    assert y.ekran() == _ekran("uyumlu", kart=YENI, hedef="")


def test_KRITIK_Y843_yarim_kayit_ve_kart_yokken_acilis_ekrani_kabloyu_soyler_kapaliysa_SOZ_vermez(y):
    _yarida_kes(y)
    _yeni_surec(y)
    d = y.denetle("", bagli=False)
    assert d["yarimYakma"]["sonuc"] == "elle" and y.ekran()["durum"] == "yarim_kaldi" and y.fm.yarim_kart_var()
    y.mp.setenv("PEMF_FW_AUTO_UPDATE", "0")
    assert y.fm.yarim_kart_var() is False
    y.denetle("", bagli=False)
    assert y.ekran()["durum"] is None, "otomatik yazım kapalıyken 'program tamamlayacak' deniyor"
    y.mp.setattr(y.fm, "_yedek_dizini", lambda: None)
    assert y.fm._yarim_kaydi_var() is False


# ══ hangi kural geçerli ═══════════════════════════════════════════════════════════════════════════════════════════════════════

GERI = [{"clientMin": "1.9.50", "clientMax": "", "firmwareMin": "2.3", "firmwareMax": "2.4"}]


def _yayinla(y, varlik) -> None:
    y.internet = True
    y.mp.setattr(y.fm, "manifest_oku", lambda: json.loads(json.dumps(varlik)) if y.internet else None)


def test_KRITIK_Y843_herkes_yayindan_ONCEKI_yazilima_dondurulur_internet_kesilince_GERI_YAZILMAZ(y):
    """Geri dönüş imajı pakettedir (indirme yok); yayındaki kural saklanır → internetsiz açılış kartı yeniden 2.5'e çevirmez."""
    onceki = b"ONCEKI-FW-2.4-" * 50
    y.surumler[onceki] = ESKI
    (y.dizin / "firmware-images" / "a-geri.bin").write_bytes(onceki)
    y.denetle()
    assert bytes(y.kart.flash).startswith(PAKET_IKILISI)
    geri = {**_varlik(onceki, surum=ESKI), "uyumluluk": GERI, "revizyon": 3}
    _yayinla(y, geri)
    d = y.denetle(YENI)
    assert d["uygulandi"] is True and d["firmwareSurum"] == ESKI and y.d.ikili_istek == 0, d
    assert d["kural"] == {"kaynak": "ag", "revizyon": 3}
    _yeni_surec(y)
    _yayinla(y, geri)
    y.internet = False
    n = len(y.kart.yazilan)
    d = y.denetle(ESKI)
    assert len(y.kart.yazilan) == n and d["kural"] == {"kaynak": "kayitli", "revizyon": 3}, d


def test_KRITIK_Y843_yalniz_KART_yazilimi_yayinlanabilir(y):
    yeni = b"YAYIN-FW-2.6-" * 50
    y.surumler[yeni] = "2.6"
    _yayinla(y, _varlik(yeni, surum="2.6", onerilen="2.6", revizyon=3))
    y.mp.setattr(y.fm, "firmware_indir", lambda url, sha: (_yaz(y, yeni), "") if sha == _sha(yeni) else (None, "?"))
    d = y.denetle()
    assert d["uygulandi"] is True and d["firmwareSurum"] == "2.6", d


def _yaz(y, veri: bytes) -> Path:
    yol = y.um._private_temp_path("pemf_fw.bin")
    yol.write_bytes(veri)
    return yol


def test_KRITIK_Y843_eski_revizyonsuz_YAYIN_paketteki_oneriyi_EZMEZ(y):
    """Bugün yayında duran kural (2.6, revizyonsuz) internetli klinikte 2.7 önerisini iptal ederdi."""
    _yayinla(y, {**_varlik(b"yayindaki", surum=ESKI), "uyumluluk": KURAL})
    assert y.denetle()["uygulandi"] is True
    assert not (y.kok / "son_kural.json").exists(), "revizyonsuz kural saklandı"


def test_KRITIK_Y843_kural_SAKLANAMAZSA_denetim_dusmez_ayni_kural_yeniden_YAZILMAZ(y, caplog):
    varlik = _varlik(PAKET_IKILISI, surum=YENI, onerilen=YENI, revizyon=5)
    _yayinla(y, varlik)
    gercek, yazilan = y.fm._kayit_yaz, []

    def _kayit(kok_, ad, veri):
        yazilan.append(ad)
        if ad == y.fm.SON_KURAL_DOSYASI and len(yazilan) == 1:
            raise OSError("disk dolu (sahte)")
        return gercek(kok_, ad, veri)

    y.mp.setattr(y.fm, "_kayit_yaz", _kayit)
    for _ in range(3):
        assert y.fm._etkin_kural() == (varlik, True)
    assert yazilan == [y.fm.SON_KURAL_DOSYASI] * 2 and "saklanamadı" in caplog.text


def test_KRITIK_Y843_2_4_4_yeni_alanlari_GORMEZDEN_gelir_uyumlu_kart_YAZILMAZ():
    """2.4.4'ün okuduğu alanlar (`firmware.stm32`, `uyumluluk`) yerinde; `onerilen` / `revizyon` okunmaz → 2.5 / 2.6 kart yazılmaz."""
    varlik = json.loads((kok() / "assets/release/firmware_uyum.json").read_text(encoding="utf-8"))
    girdi = varlik["firmware"]["stm32"]
    assert {"version", "url", "sha256"} <= set(girdi) and isinstance(varlik["revizyon"], int)
    for kart, eylem in (
        ("2.4", su.FIRMWARE_GUNCELLE),
        ("2.5", su.EYLEM_YOK),
        ("2.6", su.EYLEM_YOK),
        ("2.7", su.EYLEM_YOK),
    ):
        assert su.plan_yap("2.4.4", kart, varlik["uyumluluk"], yeni_firmware=girdi["version"]).eylem == eylem, kart


# ══ arka plan: boşta bekleme · yarım kart nöbeti ══════════════════════════════════════════════════════════════════════════════


def test_KRITIK_Y843_seans_bitince_HEMEN_degil_program_BOS_kalinca_yazilir(tetik):  # noqa: F811
    engel = ["seans"]
    tetik.mp.setattr(tetik.fm, "onerilen_engeli", lambda: engel[0])
    tetik.mp.setattr(tetik.bs, "DONANIM_BOSTA_S", 0.3)
    tetik.sonuc = lambda: tetik.fm._kart_durumu_yaz("uyumlu", bekler="" if len(tetik.karar) > 1 else "bosta")
    tetik.kur()
    tetik.tak()
    assert _bekle(lambda: tetik.fm.bekleme_nedeni() == "bosta")
    engel[0] = ""
    time.sleep(0.15)
    engel[0] = "yeni seans"  # boşluk dolmadan yeni seans: sayaç baştan başlar
    time.sleep(0.25)
    assert len(tetik.karar) == 1, "seans aralarında karta yazma başladı"
    engel[0] = ""
    t0 = time.monotonic()
    assert _bekle(lambda: len(tetik.karar) == 2) and time.monotonic() - t0 >= 0.25


def test_KRITIK_Y843_konusmayan_yarim_kart_NOBETI(tetik, monkeypatch):  # noqa: F811
    monkeypatch.setenv("PEMF_FW_AUTO_UPDATE", "1")
    var, onarim = [True], []
    monkeypatch.setattr(tetik.bs, "DONANIM_YARIM_YOKLAMA_S", 0.01)
    monkeypatch.setattr(tetik.fm, "yarim_kart_var", lambda: var[0])
    tetik.core.stm_banner_isareti = lambda: 0

    def _onar(_kaynak):
        onarim.append(1)
        if len(onarim) == 1:
            raise RuntimeError("sahte")
        var[0] = len(onarim) < 3
        return not var[0]

    monkeypatch.setattr(tetik.fm, "yarim_karti_onar", _onar)
    tetik.kur()  # kur() sonunda kart bağlı
    time.sleep(0.1)
    n = len(onarim)
    time.sleep(0.05)
    assert len(onarim) == n, "bağlı (çalışan) karta onarım yazıldı"
    onarim.clear()
    var[0] = True
    tetik.core.stm_is_connected = False
    assert _bekle(lambda: len(onarim) == 3), "nöbet hatadan sonra durdu ya da onarımı denemedi"
    time.sleep(0.05)
    assert len(onarim) == 3, "onarılan kart yeniden yazıldı"
    var[0] = False


def test_KRITIK_Y843_nobet_kilidi_beklerken_BAGLANAN_karta_dokunmaz(tetik, monkeypatch):  # noqa: F811
    monkeypatch.setenv("PEMF_FW_AUTO_UPDATE", "1")
    onarim = []
    monkeypatch.setattr(tetik.bs, "DONANIM_YARIM_YOKLAMA_S", 0.01)
    monkeypatch.setattr(tetik.bs, "_yarim_karti_onar_safe", lambda *_a: onarim.append(1))
    baglanti = iter([False, False])  # kurulum + nöbetin ilk bakışı; kilidi aldığında kart BAĞLI

    class _Cekirdek:
        @property
        def stm_is_connected(self):
            return next(baglanti, True)

        @stm_is_connected.setter
        def stm_is_connected(self, _v):
            pass

    monkeypatch.setattr(tetik.fm, "yarim_kart_var", lambda: True)
    tetik.bs._donanim_guncellemesi_kur(_Cekirdek(), logging.getLogger("y843"), tetik.bus)
    time.sleep(0.1)
    assert onarim == []


def test_KRITIK_Y843_nobet_otomatik_yazim_KAPALIYKEN_kurulmaz(tetik, monkeypatch):  # noqa: F811
    monkeypatch.setenv("PEMF_FW_AUTO_UPDATE", "0")
    once = {t.name for t in threading.enumerate() if t.name.endswith("yarim-kart")}
    monkeypatch.setattr(tetik.bs, "DONANIM_YARIM_YOKLAMA_S", 60.0)
    tetik.kur()
    assert {t.name for t in threading.enumerate() if t.name.endswith("yarim-kart")} == once


@pytest.mark.parametrize(
    ("satir", "kimlik", "bagli", "beklenen"),
    [
        ("BANNER", None, False, "BANNER"),
        ("", "KIMLIK", True, "KIMLIK"),
        ("", "KIMLIK", False, None),
        ("", None, True, None),
    ],
)
def test_KRITIK_Y843_onarilan_kartin_kaniti_acilis_satiri_ya_da_KIMLIK_yaniti(
    monkeypatch, satir, kimlik, bagli, beklenen
):
    import pemf_backend.backend_service as bs
    from pemf_backend.update import firmware_manager as fm

    monkeypatch.setattr(bs, "DONANIM_ONARIM_BEKLEME_S", 0.03)
    core = SimpleNamespace(
        stm_is_connected=bagli,
        stm_banner_isareti=lambda: 7,
        stm_banner_bekle=lambda isaret, sure: time.sleep(0.01) or (satir if isaret == 7 else None),
        stm_bu_baglanti_kimligi=lambda: (None, SimpleNamespace(ham=kimlik) if kimlik else None),
    )
    gorulen = []
    monkeypatch.setattr(fm, "yarim_karti_onar", lambda k: gorulen.append(k.bekle(k.isaret(), 0.0)) or True)
    bs._yarim_karti_onar_safe(core, logging.getLogger("y843"))
    assert gorulen == [beklenen]

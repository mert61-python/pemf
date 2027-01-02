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
from pemf_testkit.time_limit import bekle

ESKI, YENI = "2.4", "2.5"
SHA = _sha(PAKET_IKILISI)


@pytest.fixture()
def y(o, cihaz):  # noqa: F811
    """Uyumlu 2.4 kartı takılı, paket 2.5 öneriyor. Kartın açılış satırı BELLEĞİNDEKİ yazılımdan türer; ST-Link'e her soru kartı yeniden
    başlatır (`y.soru`). `y.ariza(adım)` yakıcıyı o adımda düşürür."""
    o.paketle(surum=YENI, onerilen=YENI, revizyon=2)
    o.mp.setenv("PEMF_FW_AUTO_UPDATE", "1")
    o.mp.setenv(
        "PEMF_STM_PORT", "socket://sahte"
    )  # USB listesi bu bilgisayarındır; kartın varlığını sahte yakıcı söyler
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
    assert not y.fm._yarim_kayitlari() and not (y.kok / "son_yakma.json").exists()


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
    assert y.eski_kartta() and not y.fm._yarim_kayitlari(), f"{ariza}: kart eski yazılımına dönmedi"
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
    assert y.eski_kartta() and not y.fm._yarim_kayitlari()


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


def test_KRITIK_Y843_numara_sorulurken_KAPANAN_kilit_yazdirmaz(y):
    """Boşta görünen programda numara sorusunun kapısı kilidi görür: karta dokunulmaz, boş kalınması beklenir."""
    gercek = y.fm._kart_kimligi
    y.mp.setattr(y.fm, "_kart_kimligi", lambda *a, **k: (y.cihaz.kilit.update(kapali=True), gercek(*a, **k))[1])
    d = y.denetle()
    assert y.soru == [] and y.kart.yazilan == [] and d["onerilen"]["durum"] == y.fm.OD_BOSTA, d
    assert y.fm.bekleme_nedeni() == y.fm.BK_BOSTA and d["onerilen"]["neden"]
    _klinik_calisiyor(d)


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
    assert not y.fm._yarim_kayitlari() and y.fm.durum()["yarimYakma"]["sonuc"] == "tamamlandi"
    assert [m["data"]["durum"] for m in y.yayin if m["type"] == "kart_guncelleme"] == ["guncelleniyor", "uyumlu"]
    yedekler = [p.name for p in y.kok.glob("pemf_yedek_*.bin")]
    assert yedekler == [Path(kayit["yedek"]).name], "yarım bellek yedek diye saklandı"


# ══ F09: eski yazılımın son ret yanıtları ═════════════════════════════════════════════════════════════════════════════════════


@pytest.fixture()
def ret(y):
    """Kart üç komutu üst üste reddetti (Başlat 409: «kart uyumsuz»). `ret(n)` n ret daha yollar, «reddediyor mu»yu döner."""
    from pemf_backend.device import live_state as ls

    def _ret(n=3):
        for _ in range(n):
            ls.stm_komut_reddi_bildir("STM_NACK: CRC")
        return ls.stm_komutlari_reddediyor()

    ls.stm_komut_kabulu_bildir()
    yield _ret
    ls.stm_komut_kabulu_bildir()


@pytest.mark.parametrize("yol", ["zorunlu", "onerilen", "yarim_kalan"])
def test_KRITIK_F09_kart_YENILENINCE_eski_retler_silinir_yeni_uc_ret_yine_KILITLER(y, ret, yol):
    """Kart güncellenmişken Başlat 10 sn daha «kart uyumsuz, teknik desteği arayın» diyordu. Ekran «uyumlu» demeden önce silinir."""
    from pemf_backend.device import live_state as ls

    if yol == "yarim_kalan":
        _yarida_kes(y)
        y.sorun.clear()
    uyumluyken = []
    asil = y.fm._kart_durumu_yaz
    y.mp.setattr(
        y.fm,
        "_kart_durumu_yaz",
        lambda durum, *a, **k: (
            uyumluyken.append(ls.stm_komutlari_reddediyor()) if durum == y.fm.KD_UYUMLU else None,
            asil(durum, *a, **k),
        ),
    )
    assert ret() is True
    if yol == "yarim_kalan":
        assert y.fm.yarim_karti_onar(y.kaynak) is True
    else:
        d = y.denetle(surum="2.3" if yol == "zorunlu" else ESKI)
        assert d["uygulandi"] is True and d["eylem"] == (
            su.FIRMWARE_GUNCELLE if yol == "zorunlu" else su.FIRMWARE_ONERILEN
        ), d
    assert bytes(y.kart.flash).startswith(PAKET_IKILISI) and ls.stm_komutlari_reddediyor() is False
    assert uyumluyken and not any(uyumluyken), "ekran «uyumlu» dediği anda Başlat hâlâ reddediyor"
    assert ret(2) is False and ret(1) is True, "yeni yazılım da reddediyorsa Başlat yeniden kapanmalı"


@pytest.mark.parametrize("ariza", ARIZALAR)
@pytest.mark.parametrize("yarim", [False, True])
def test_KRITIK_F09_yazma_TUTMADIYSA_retler_KALIR(y, ret, ariza, yarim):
    """Kart eski yazılımda (ya da sürümü hedef değil): ret kararı yalnız doğrulanan yazmayla kalkar."""
    if yarim:
        _yarida_kes(y)
        y.sorun.clear()
    ARIZALAR[ariza](y)
    assert ret() is True
    y.fm.yarim_karti_onar(y.kaynak) if yarim else y.denetle()
    assert ret(0) is True


def test_KRITIK_F09_hedef_surumu_soyleyen_ama_DOGRULANAMAYAN_kartta_retler_KALIR(y, ret):
    """Açılış satırı paket boyunu söylemiyor: yazma doğrulanmış sayılmaz (sürüm adı tek başına yetmez)."""
    y.satir = lambda *_a: BANNER.format(YENI).replace(" proto=3 pkt=121", "")
    assert ret() is True
    d = y.denetle(surum="2.3")
    assert y.kart.yazilan and d["uygulandi"] is False and ret(0) is True, d


def test_KRITIK_F09_yazilmayan_kartta_retler_KALIR(y, ret):
    assert ret() is True
    y.denetle(surum=YENI)  # güncel kart gerçekten reddediyor
    assert ret(0) is True and y.kart.yazilan == []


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
    assert kayit["sayi"] == 2 and not y.fm._yarim_kayitlari()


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
    with y.mp.context() as m:  # yarıda kalan başlatma denemesi canlı durumda birkaç saniye «sürülüyor» görünür
        m.setattr(y.um, "_has_active_treatment", lambda: True)
        assert y.fm.yarim_karti_onar(y.kaynak) is False and y.kart.yazilan == []
        assert y.ekran()["durum"] == "yarim_kaldi", "konuşmayan karta «seans bitince yapılır» yazıldı"
    assert y.fm.yarim_karti_onar(y.kaynak) is True


@pytest.mark.parametrize("imaj", ["var", "yok"])
def test_KRITIK_Y843_onarim_hazirlanirken_KAPANAN_kilit_yazdirmaz_guncelleniyor_DENMEZ_hak_harcanmaz(y, imaj):
    """Kilit, imaj alınırken kapanır: ne aynı yazılım (imaj var) ne yedek (imaj yok) yazılır; kayıt onarılacak hâlde kalır."""
    _yarida_kes(y)
    y.sorun.clear()
    y.yayin.clear()
    gercek, n = y.fm._ikili_al, len(y.kart.yazilan)

    def _al(girdi):
        sonuc = gercek(girdi)
        y.cihaz.kilit["kapali"] = True
        if imaj == "var":
            return sonuc
        y.fm._gecici_sil(sonuc[0])
        return None, "sahte: imaj yok"

    y.mp.setattr(y.fm, "_ikili_al", _al)
    assert y.fm.yarim_karti_onar(y.kaynak) is False and len(y.kart.yazilan) == n, "kilit kapalıyken karta yazıldı"
    assert "guncelleniyor" not in [m["data"]["durum"] for m in y.yayin if m["type"] == "kart_guncelleme"]
    kayit = json.loads((y.kok / "yarim_yakma.json").read_text(encoding="utf-8"))
    assert kayit["sayi"] == 1 and y.fm.durum()["yarimYakma"]["sonuc"] == "basarisiz", kayit
    y.mp.setattr(y.fm, "_ikili_al", gercek)
    y.cihaz.kilit["kapali"] = False
    assert y.fm.yarim_karti_onar(y.kaynak) is True and bytes(y.kart.flash).startswith(PAKET_IKILISI), "kilit açıldı"


def test_KRITIK_Y843_onarimi_erteleyen_kilit_HEMEN_acilsa_da_yedek_YAZILMAZ_yeni_yazilim_bekler(y):
    """Yeniden yazma karta dokunmadan durduysa (kilit) tutmamış SAYILMAZ: eski yazılıma dönülmez, sonraki yoklamada yeniden denenir."""
    _yarida_kes(y)
    y.sorun.clear()
    gercek, n = y.sy.yakma_akisi, len(y.kart.yazilan)

    def _akis(*a, **k):
        y.cihaz.kilit["kapali"] = True
        sonuc = gercek(*a, **k)
        y.cihaz.kilit["kapali"] = False
        return sonuc

    y.mp.setattr(y.sy, "yakma_akisi", _akis)
    assert y.fm.yarim_karti_onar(y.kaynak) is False and len(y.kart.yazilan) == n, (
        "karta dokunulmadan duran onarım yedeğe geçti"
    )
    y.mp.setattr(y.sy, "yakma_akisi", gercek)
    assert y.fm.yarim_karti_onar(y.kaynak) is True and bytes(y.kart.flash).startswith(PAKET_IKILISI)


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
    (y.kok / "pemf_yedek_1.bin").write_bytes(y.kart.eski)  # Y876: yedeği olmayan karta yazılmaz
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
    assert y.fm._yarim_kayitlari() == []


# ══ hangi kural geçerli ═══════════════════════════════════════════════════════════════════════════════════════════════════════

GERI = [{"clientMin": "1.9.50", "clientMax": "", "firmwareMin": "2.3", "firmwareMax": ESKI}]
#: `fw_rollback_v2.6.json` biçimi: üst sınır 2.4.4 ve öncesi içindir, 2.4.5 `geri` ile önerilen yoldan döner
GERI_CAGRISI = {"onerilen": ESKI, "geri": True, "uyumluluk": GERI}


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
    geri = {**_varlik(onceki, surum=ESKI), **GERI_CAGRISI, "revizyon": 3}
    _yayinla(y, geri)
    d = y.denetle(YENI)
    assert d["uygulandi"] is True and d["firmwareSurum"] == ESKI and y.d.ikili_istek == 0, d
    assert d["kural"] == {"kaynak": "ag", "revizyon": 3} and d["eylem"] == su.FIRMWARE_ONERILEN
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
    engel, bakis, saat = ["seans"], [0], [100.0]

    def _engel():
        bakis[0] += 1
        return engel[0]

    def _gor(yeni_engel=None, sn=0.0):
        """Engeli / saati değiştirir, bekleyenin yeni hâli en az iki kez görmesini bekler (gerçek süreye bağlı değil)."""
        engel[0] = engel[0] if yeni_engel is None else yeni_engel
        saat[0] += sn
        n = bakis[0]
        assert _bekle(lambda: bakis[0] >= n + 2 or len(tetik.karar) == 2)

    tetik.mp.setattr(tetik.fm, "onerilen_engeli", _engel)
    tetik.mp.setattr(tetik.bs, "DONANIM_BOSTA_S", 60.0)
    tetik.mp.setattr(tetik.bs, "time", SimpleNamespace(monotonic=lambda: saat[0], sleep=time.sleep))
    tetik.sonuc = lambda: tetik.fm._kart_durumu_yaz("uyumlu", bekler="" if len(tetik.karar) > 1 else "bosta")
    tetik.kur()
    tetik.tak()
    assert _bekle(lambda: tetik.fm.bekleme_nedeni() == "bosta")
    _gor("", 500.0)
    _gor(sn=59.0)
    _gor("yeni seans", 0.5)  # boşluk dolmadan yeni seans: sayaç baştan başlar
    _gor("", 30.0)
    _gor(sn=59.0)
    assert len(tetik.karar) == 1, "seans aralarında karta yazma başladı"
    _gor(sn=1.0)
    assert _bekle(lambda: len(tetik.karar) == 2)


def test_KRITIK_Y843_konusmayan_yarim_kart_NOBETI(tetik, monkeypatch):  # noqa: F811
    monkeypatch.setenv("PEMF_FW_AUTO_UPDATE", "1")
    var, onarim = [True], []
    monkeypatch.setattr(tetik.bs, "DONANIM_YARIM_YOKLAMA_S", 0.01)
    monkeypatch.setattr(tetik.fm, "onarilacak_kart_var", lambda: var[0])
    tetik.core.stm_banner_isareti = lambda: 0

    def _onar(_kaynak, sessizlik_s):
        onarim.append(sessizlik_s)
        if len(onarim) == 1:
            raise RuntimeError("sahte")
        var[0] = len(onarim) < 3
        return not var[0]

    monkeypatch.setattr(tetik.fm, "yarim_karti_onar", _onar)
    tetik.kur()  # kur() sonunda kart bağlı
    time.sleep(0.1)
    n = len(onarim)
    bekle(lambda: len(onarim) == n)
    time.sleep(0.05)
    assert len(onarim) == n, "bağlı (çalışan) karta onarım yazıldı"
    onarim.clear()
    var[0] = True
    tetik.core.stm_is_connected = False
    assert _bekle(lambda: len(onarim) == 3), "nöbet hatadan sonra durdu ya da onarımı denemedi"
    bekle(lambda: onarim == [tetik.bs.DONANIM_SESSIZLIK_S] * 3)
    time.sleep(0.05)
    assert onarim == [tetik.bs.DONANIM_SESSIZLIK_S] * 3, "onarılan kart yeniden yazıldı ya da el sıkışma beklenmedi"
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

    monkeypatch.setattr(tetik.fm, "onarilacak_kart_var", lambda: True)
    tetik.bs._donanim_guncellemesi_kur(_Cekirdek(), logging.getLogger("y843"), tetik.bus)
    time.sleep(0.1)
    assert onarim == []


def test_KRITIK_Y843_yeni_kurulum_ONCEKI_nobeti_bitirir_isaretle_DURUR(tetik, monkeypatch):  # noqa: F811
    monkeypatch.setenv("PEMF_FW_AUTO_UPDATE", "1")
    monkeypatch.setattr(tetik.bs, "DONANIM_YARIM_YOKLAMA_S", 0.01)

    def _nobetler():
        return {t for t in threading.enumerate() if t.name.endswith("yarim-kart")}

    once = _nobetler()
    tetik.kur()
    ilk = _nobetler() - once
    tetik.kur()
    assert len(ilk) == 1 and _bekle(lambda: not ilk & _nobetler()), "iki nöbet yan yana: aynı kart iki kez yazılır"
    ikinci = _nobetler() - once
    bekle(lambda: len(ikinci) == 1 and ikinci <= _nobetler())
    time.sleep(0.05)
    assert len(ikinci) == 1 and ikinci <= _nobetler(), "nöbet kendiliğinden bitti"
    tetik.bs._yarim_nobet_dur.set()
    assert _bekle(lambda: not ikinci & _nobetler())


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
    monkeypatch.setattr(fm, "yarim_karti_onar", lambda k, _s: gorulen.append(k.bekle(k.isaret(), 0.0)) or True)
    bs._yarim_karti_onar_safe(core, logging.getLogger("y843"))
    assert gorulen == [beklenen]


def _baska_kartin_yarim_kaydi(y, ayrik: bool) -> None:
    ad = f"yarim_yakma_{BASKA_SN}.json" if ayrik else "yarim_yakma.json"
    y.kok.mkdir(parents=True, exist_ok=True)
    kayit = {"kart": BASKA_SN, "hedef": YENI, "sha256": "ab" * 32, "yedek": str(y.kok / "yok.bin"), "sayi": 1}
    (y.kok / ad).write_text(json.dumps(kayit), encoding="utf-8")


@pytest.mark.parametrize("ayrik", [False, True], ids=["ana_kayit", "kenara_alinmis"])
@pytest.mark.parametrize("engel", ["seans", "bobin"])
def test_KRITIK_Y843_BASKA_kartin_yarim_kaydi_suren_isin_kartina_numara_SORDURMAZ(y, engel, ayrik):
    """Bozulan kart değiştirildi, kaydı duruyor; internet seansın ortasında gelince denetim yeniden koşar."""
    _baska_kartin_yarim_kaydi(y, ayrik)
    _mesgul_et(y, engel)
    y.denetle(surum=YENI)
    assert y.soru == [], f"{engel} sürerken kartın numarası {len(y.soru)} kez soruldu (soru kartı yeniden başlatır)"
    assert y.fm.bekleme_nedeni() == y.fm.BK_BOSTA and y.ekran() == _ekran("uyumlu", kart=YENI, hedef="")
    y.cihaz.mp.setitem(y.cihaz.api._active_session, "is_active", False)
    y.cihaz.mp.setattr(y.cihaz.api.state, "hardware", None)
    y.denetle(surum=YENI)
    assert len(y.soru) == 1 and y.fm.bekleme_nedeni() == y.fm.BK_AG_KURALI, (
        "iş bitince denetim numarayı sorup kapanmadı"
    )
    y.denetle(surum=YENI)
    assert len(y.soru) == 1, "aynı takışta her denetim kartı yeniden başlatıyor"
    y.fm.kart_takildi()
    y.denetle(surum=YENI)
    assert len(y.soru) == 2, "yeniden bağlanan kart (başkası olabilir) öncekinin numarasıyla tanındı"


def test_KRITIK_KF1_ZORUNLU_yolda_da_kilitliyken_numara_SORULMAZ_geri_alma_istenmez(y):
    """Aynı imaj BAŞKA kartta denenmiş; uyumsuz kart takılı ve kilit kapalı: «bu kartta denendi» sayılıp istemci geri aldırılmaz."""
    y.kok.mkdir(parents=True, exist_ok=True)
    kayit = {"sha256": SHA, "kart": BASKA_SN, "hedef": YENI}
    (y.kok / "son_yakma.json").write_text(json.dumps({**kayit, "denemeler": [kayit]}), encoding="utf-8")
    y.cihaz.kilit["kapali"] = True
    d = y.denetle(surum="2.3")
    assert y.soru == [] and y.kart.yazilan == [] and d["istemciGeriAlinmali"] is False, d
    assert (
        y.ekran() == _ekran("guncellenecek", "kilidi_ac", kart="2.3", hedef=YENI) and y.fm.bekleme_nedeni() == "mesgul"
    )
    y.cihaz.kilit["kapali"] = False
    assert y.denetle(surum="2.3")["uygulandi"] is True


def test_KRITIK_KF1_ZORUNLU_yolda_imaj_inerken_kapanan_kilit_numara_SORDURMAZ(y):
    from pemf_backend.common import path_utils  # noqa: F401 — geçici dizin gerçek

    gercek, yol = y.fm._ikili_al, []
    y.mp.setattr(y.fm, "_ikili_al", lambda g: (yol.append(gercek(g)), y.cihaz.kilit.update(kapali=True), yol[0])[-1])
    y.denetle(surum="2.3")
    assert y.soru == [] and y.kart.yazilan == [] and not yol[0][0].exists(), "numara soruldu ya da geçici imaj kaldı"
    assert y.ekran() == _ekran("guncellenecek", "kilidi_ac", kart="2.3", hedef=YENI)


def _komutlar(y):
    """Karta giden bütün komutlar: numara sorma, okuma, yazma, geri okuma, yeniden başlatma."""
    d = y.kok.parent
    ikili = d / "kf1.bin"
    ikili.write_bytes(b"KF1" * 100)
    cli = y.sy.programmer_cli()
    return {
        "numara": lambda: y.sy.stlink_sec(cli)[0] is not None,
        "oku": lambda: y.sy.yedek_al(cli, d / "kf1-yedek.bin", 64)[0],
        "yaz": lambda: y.sy.yak(cli, ikili)[0],
        "geri_oku": lambda: y.sy.geri_oku(cli, ikili, d / "kf1-geri.bin")[0],
        "baslat": lambda: y.sy.baslat(cli)[0],
    }


@pytest.mark.parametrize("engel", ["seans", "bobin", "kilit"])
@pytest.mark.parametrize("komut", ["numara", "oku", "yaz", "geri_oku", "baslat"])
def test_KRITIK_KF1_cihaz_mesgulken_karta_HICBIR_komut_gitmez_ortak_kapi(y, engel, komut):
    """Kapı komutu ÇALIŞTIRAN yerdedir: hangi işlev, hangi denetimi unutarak çağırırsa çağırsın."""
    from pemf_backend.device import firmware_flash_window as pencere

    gorulen, acilan = [], []
    y.sorun.append(lambda adim, a: gorulen.append((adim, pencere.acik_mi())))
    gercek_ac = pencere.ac
    y.mp.setattr(pencere, "ac", lambda: acilan.append(1) or gercek_ac())
    _mesgul_et(y, engel)
    _komutlar(y)[komut]()
    assert gorulen == [], f"{engel} sürerken karta komut gitti: {gorulen}"
    assert acilan == [], "süren seans sırasında yakma penceresi açıldı"


@pytest.mark.parametrize("komut", ["numara", "oku", "yaz", "geri_oku", "baslat"])
def test_KRITIK_KF1_komut_surerken_pencere_ACIK_bitince_kapali(y, komut):
    """Soru ile komut arasında seans başlayamaz: komut sürerken başlatma reddedilir."""
    from pemf_backend.device import firmware_flash_window as pencere

    gorulen = []
    y.sorun.append(lambda adim, a: gorulen.append(pencere.acik_mi()))
    _komutlar(y)[komut]()
    assert gorulen == [True] and pencere.acik_mi() is False


def test_KRITIK_KF1_baslamis_yazma_KILITLE_yarim_birakilmaz_sonraki_pencere_yeniden_sorar(y):
    from pemf_backend.device import firmware_flash_window as pencere

    k = _komutlar(y)
    with pencere.ac():
        assert k["oku"]() is True
        y.cihaz.kilit["kapali"] = True  # yazma sürerken basılan ACİL DURDUR
        assert k["yaz"]() is True and k["baslat"]() is True, "başlamış yazma yarıda kaldı"
    n = len(y.kart.yazilan)
    with pencere.ac():
        assert k["yaz"]() is False, "önceki pencerenin izni kilitliyken sürüyor"
    assert len(y.kart.yazilan) == n and pencere.acik_mi() is False


def test_KRITIK_KF1_kapi_soruyla_komut_ARASINDA_baslayan_seansi_gorur(y):
    """Pencere açılmadan sorulan ilk yanıt eskiyebilir: pencere açılınca bir kez daha sorulur."""
    from pemf_backend.device import firmware_flash_window as pencere

    yanit = iter([(True, ""), (False, "seans başladı")])
    y.mp.setattr(pencere, "_on_kontrol", lambda: next(yanit))
    with pytest.raises(y.fm.KartMesgul, match="seans başladı"):
        y.fm._kart_kimligi()
    assert y.soru == [] and pencere.acik_mi() is False


def test_KF1_ayri_surecteki_servis_araci_kendi_on_kontroluyle_kosar(y):
    """`tools/dev/stm_flash_cli.py` sunucunun durumunu HTTP ile sorar; kapı bağlanmamışsa komut engellenmez."""
    from pemf_backend.device import firmware_flash_window as pencere

    y.mp.setattr(pencere, "_on_kontrol", None)
    _mesgul_et(y, "seans")
    assert _komutlar(y)["numara"]() is True


# ══ bağımsız inceleme (31-12): iki kart, sağır kart, bekleyen onarım ══════════════════════════════════════════════════════════


def _a_yarim(y, *, ayrik=False, **ek) -> Path:
    """Sökülmüş A kartının (BASKA_SN) yarım kaydı."""
    y.kok.mkdir(parents=True, exist_ok=True)
    yol = y.kok / (f"yarim_yakma_{BASKA_SN}.json" if ayrik else "yarim_yakma.json")
    kayit = {"kart": BASKA_SN, "hedef": YENI, "sha256": SHA, "yedek": str(y.kok / "a.bin"), "sayi": 1, **ek}
    yol.write_text(json.dumps(kayit), encoding="utf-8")
    return yol


def test_KRITIK_INC2_B_kartinda_YAZMADAN_duran_deneme_A_kartinin_yarim_kaydini_SILMEZ(y):
    kayit = _a_yarim(y)
    y.sorun.append(lambda adim, a: (1, "sahte: okunamadı") if adim == "oku" else None)
    assert f"[{y.sy.YEDEK_ALINAMADI}]" in y.denetle()["onerilen"]["neden"]
    assert kayit.exists(), "A bir daha kendiliğinden onarılamaz"


def test_KRITIK_INC3_numara_OKUNAMAZSA_baska_kartin_kaydi_TAMAMLANMIS_sayilmaz(y):
    kayit = _a_yarim(y)
    y.mp.setattr(y.sy, "stlink_sec", lambda *_a: (None, "sahte: iki ST-Link"))
    d = y.denetle(YENI)
    assert kayit.exists() and d["yarimYakma"] is None and y.ekran()["durum"] == "uyumlu", d


@pytest.mark.parametrize("yol", ["tutmayan_yazma", "yarida_kalan", "yazmadan_duran"])
def test_KRITIK_INC4_onerilen_deneme_ZORUNLU_yazmayi_kapatmaz(y, yol):
    """2.7 önerilirken tutmadı; sonraki kural onu zorunlu kıldı: kart bir kez daha yazılır, istemci geri aldırılmaz."""
    if yol == "tutmayan_yazma":
        y.sorun.append(_yazma_hatasi)
        y.denetle()
    elif yol == "yazmadan_duran":
        y.sorun.append(lambda adim, a: (1, "sahte: okunamadı") if adim == "oku" else None)
        y.denetle()
    else:
        _yarida_kes(y)
        y.sorun.clear()
        (y.dizin / "firmware-images" / "kart.bin").rename(y.dizin / "sakla")
        assert y.fm.yarim_karti_onar(y.kaynak) is True and y.eski_kartta()
        (y.dizin / "sakla").rename(y.dizin / "firmware-images" / "kart.bin")
    y.sorun.clear()
    zorunlu = [{**KURAL[0], "firmwareMin": YENI}]
    y.paketle(surum=YENI, onerilen=YENI, revizyon=3, uyumluluk=zorunlu)
    d = y.denetle()
    assert d["uygulandi"] is True and d["istemciGeriAlinmali"] is False, d


def _sagir_kart(y) -> None:
    """USB takılı kaldı ama hem yazma hem geri dönüş düştü (ör. antivirüs yazma aracını sildi): kart yarım, COM kapısı açık."""

    def _s(adim, a):
        if adim == "yaz":
            y.kart.flash[:64] = b"\xff" * 64
            return 1, "sahte: araç kayboldu"
        return None

    y.sorun.append(_s)
    y.denetle()
    assert y.ekran() == _ekran("yarim_kaldi", "kabloyu_tak", kart="", hedef=YENI)


def _bobin_baslar(y) -> tuple[bool, str]:
    from pemf_backend.device.hardware_controller import HardwareController

    hc = HardwareController.__new__(HardwareController)
    hc.logger = logging.getLogger("y843")
    hc.core = SimpleNamespace(stm_uyumlu=True)
    y.mp.setattr(y.ls, "stm_surus_hazir", lambda: True)
    y.mp.setattr(y.ls, "stm_komutlari_reddediyor", lambda: False)
    engel = hc._stm_baslatma_engeli()
    return not engel, engel


def test_KRITIK_INC5_takiliyken_yarim_kalan_kartta_bobin_baslatilmaz_konusmasi_YETMEZ(y):
    assert _bobin_baslar(y)[0] is True
    _sagir_kart(y)
    acik, metin = _bobin_baslar(y)
    assert acik is False and "yarım kaldı" in metin and "ACİL DURDUR çalışır" in metin, metin
    from pemf_backend.device import firmware_flash_window as pencere

    assert "EMERGENCY STOP works" in pencere.baslatma_engeli("en")
    y.mp.setattr(pencere.ceviri, "t", lambda *a, **k: 1 / 0)
    assert pencere.baslatma_engeli() == pencere.YARIM_ENGELI
    assert y.fm.yarim_kart_konustu(0) is False, "eski açılış satırı kanıt sayıldı"
    assert y.fm.yarim_kart_konustu(1) is True and y.fm.yarim_kart_konustu(2) is False
    assert pencere.baslatma_engeli() != "", "yazımı doğrulanmamış kart açılış satırı basınca bobin açıldı"
    y.kart.flash[: len(PAKET_IKILISI)] = PAKET_IKILISI
    y.denetle(YENI)  # denetim: kart hedef yazılımı söylüyor, belleği de tam (Y876)
    assert pencere.baslatma_engeli() == "" and y.fm._yarim_kayitlari() == []


@pytest.mark.parametrize("nasil", ["baglandi", "baska_kart", "onarildi", "onarim_tutmadi"])
def test_KRITIK_INC5_engel_kart_SAGLAM_gorulunce_kalkar_onarim_tutmazsa_KALIR(y, nasil):
    _sagir_kart(y)
    if nasil == "baglandi":
        y.sorun.clear()
        y.fm.kart_takildi()
        assert _bobin_baslar(y)[0] is False, "denetim bitmeden bobin açıldı"
        assert y.denetle(ESKI)["yarimYakma"]["sonuc"] == "tamamlandi"
    elif nasil == "baska_kart":
        y.sonraki_takis()
        _sn(y, BASKA_SN)
        y.fm.kart_takildi()
        y.denetle(YENI)
    elif nasil == "onarildi":
        y.sorun.clear()
        assert y.fm.yarim_karti_onar(y.kaynak) is True
    else:
        assert y.denetle(ESKI)["yarimYakma"]["sonuc"] == "basarisiz"
        assert y.fm.yarim_kart_var() is True, "takılı kartın kendi kaydı gizlendi"
        y.denetle(ESKI)
    assert _bobin_baslar(y)[0] is (nasil != "onarim_tutmadi")


def test_KRITIK_INC5_bozuk_yarim_kayit_yokken_baglanan_kartta_engel_YOK(y):
    y.fm.kart_takildi()
    assert _bobin_baslar(y)[0] is True


@pytest.mark.parametrize("usbde", [True, False])
def test_KRITIK_INC5_tutmayan_onarimin_hakki_kablo_GERCEKTEN_cikinca_yenilenir(y, usbde):
    """Kart kendini yeniden başlatınca da bağlantı bir an kopar; hak o zaman yenilenseydi kart döngüde yazılırdı."""
    y.fm._surec_kurtarmalari.add(TEK_SN)
    y.mp.setattr(y.fm, "_stlink_gorunuyor", lambda: usbde)
    y.fm.kart_ayrildi()
    assert y.fm._surec_kurtarmalari == ({TEK_SN} if usbde else set())


def test_KRITIK_INC5_nobet_takiliyken_konusan_kartin_denetimini_yeniden_kosar(tetik, monkeypatch):  # noqa: F811
    monkeypatch.setenv("PEMF_FW_AUTO_UPDATE", "1")
    monkeypatch.setattr(tetik.bs, "DONANIM_YARIM_YOKLAMA_S", 0.01)
    sayac = [5]
    tetik.core.stm_banner_isareti = lambda: sayac[0]
    monkeypatch.setattr(tetik.fm, "_yarim_takili", {"isaret": 5})
    tetik.kur()
    time.sleep(0.05)
    assert tetik.karar == [], "konuşmayan kart için denetim koştu"
    sayac[0] = 6
    assert _bekle(lambda: len(tetik.karar) == 1), "kart konuştu, denetim koşmadı"
    bekle(lambda: len(tetik.karar) == 1)
    time.sleep(0.05)
    assert len(tetik.karar) == 1


def test_KRITIK_INC6_calisan_B_kartinda_A_kartinin_yarim_yazisi_CIKMAZ(y):
    _a_yarim(y, ayrik=True)
    y.sorun.append(_yazma_hatasi)
    y.denetle()
    assert y.eski_kartta() and y.ekran() == _ekran("eski_surumle", "yok", kart=ESKI, hedef=YENI), y.ekran()
    y.fm.kart_ayrildi()
    assert y.ekran()["durum"] is None, "çalışan kart çıkarılınca başka kartın «yarım kaldı» yazısı çıktı"
    y.sorun[:] = [lambda adim, a: (1, "sahte: yok")]
    assert y.fm.yarim_karti_onar(y.kaynak) is False and y.ekran()["durum"] is None


def test_KRITIK_INC6_numarasi_SORULAMAYAN_calisan_kart_cikinca_baska_kartin_yazisi_CIKMAZ(y):
    """Seans sürerken B'nin numarası sorulamaz → A'nın kaydı ekrandan düşürülemez; çalışan B çıkınca yine de «yarım kaldı» yazmaz."""
    _a_yarim(y)
    _mesgul_et(y, "seans")
    y.denetle(surum=YENI)
    assert y.soru == [] and y.fm.yarim_kart_var() and y.ekran() == _ekran("uyumlu", kart=YENI, hedef="")
    y.fm.kart_ayrildi()
    assert y.ekran()["durum"] is None, "çalışan kart çıkarılınca başka kartın «yarım kaldı» yazısı çıktı"


def test_KRITIK_INC6_kenardaki_kaydin_onarimi_tutmazsa_DESTEK_yazar(y):
    _a_yarim(y)
    (y.kok / f"yarim_yakma_{TEK_SN}.json").write_text(
        json.dumps({"kart": TEK_SN, "hedef": YENI, "sha256": SHA, "yedek": str(y.kok / "yok.bin"), "sayi": 2}), "utf-8"
    )
    assert y.fm.yarim_karti_onar(y.kaynak) is False
    assert y.ekran() == _ekran("basarisiz", "destek", kart="", hedef=YENI)


def test_KRITIK_INC7_kilit_acilinca_ekran_KABLOYU_soyler(y):
    _yarida_kes(y)
    y.cihaz.kilit["kapali"] = True
    y.fm.yarim_karti_onar(y.kaynak)
    assert y.ekran()["eylem"] == "kilidi_ac"
    y.cihaz.kilit["kapali"] = False
    y.fm.yarim_karti_onar(y.kaynak)  # ST-Link hâlâ yok
    assert y.ekran() == _ekran("yarim_kaldi", "kabloyu_tak", kart="", hedef=YENI)


def test_KRITIK_INC8_yarim_kartin_yedegi_BUDANMAZ(y):
    y.kok.mkdir(parents=True, exist_ok=True)
    adlar = [f"pemf_yedek_20260101_00000{i}.bin" for i in range(9)]
    for ad in adlar:
        (y.kok / ad).write_bytes(b"x")
    _a_yarim(y, yedek=str(y.kok / adlar[1]))
    _a_yarim(y, ayrik=True, yedek=str(y.kok / adlar[2]))
    y.fm._yedekleri_buda(y.kok, 3)
    assert sorted(p.name for p in y.kok.glob("pemf_yedek_*.bin")) == [*adlar[:3], *adlar[-3:]]


def test_KRITIK_INC8_yedegi_OLMAYAN_yarim_kart_dongude_denenmez_kablo_cikinca_bir_kez_daha(y):
    kayit = _yarida_kes(y)
    Path(kayit["yedek"]).unlink()
    y.sorun[:] = [_yazma_hatasi]
    assert y.fm.yarim_karti_onar(y.kaynak) is False
    n = len(y.soru)
    assert y.fm.yarim_karti_onar(y.kaynak) is False and len(y.soru) == n + 1
    assert y.ekran() == _ekran("basarisiz", "destek", kart="", hedef=YENI)
    y.sorun[:] = [lambda adim, a: (1, "sahte: ST-Link yok")]  # kablo çıktı
    y.fm.yarim_karti_onar(y.kaynak)
    # Y876: yedeği yoksa kabloyu takmak işe yaramaz → ekran desteği söylemeyi sürdürür
    assert y.ekran()["durum"] == "basarisiz" and y.fm._surec_kurtarmalari == set()


def test_KRITIK_INC9_yeni_takilan_SESSIZ_kart_hemen_yazilmaz_el_sikismasi_bozulmaz(y):
    """Kablo doğrularken çekildi: yazma aslında bitti. Takılan sağlam kart açılana dek sessizdir."""
    _yarida_kes(y)
    y.sorun.clear()
    n = len(y.soru)
    assert y.fm.yarim_karti_onar(y.kaynak, 0.3) is False and y.kart.yazilan == [] and len(y.soru) == n + 1
    assert y.ekran() == _ekran("guncellenecek", "yok", kart="", hedef=YENI)
    for _ in range(3):
        assert y.fm.yarim_karti_onar(y.kaynak, 0.3) is False
    assert len(y.soru) == n + 1, "beklerken her yoklama kartı yeniden başlatıyor"
    y.fm.kart_takildi()  # kart konuştu
    assert y.fm.yarim_karti_onar(y.kaynak, 0.3) is False and y.kart.yazilan == [], (
        "önceki takışın bekleme süresi kullanıldı"
    )
    time.sleep(0.35)
    assert y.fm.yarim_karti_onar(y.kaynak, 0.3) is True and bytes(y.kart.flash).startswith(PAKET_IKILISI)


def test_KRITIK_INC9_onarilamayan_kart_her_yoklamada_yeniden_BASLATILMAZ_destek_yazisi_KALIR(y):
    _yarida_kes(y)
    y.sorun[:] = [lambda adim, a: (1, "sahte: bozuk bellek") if adim == "yaz" else None]
    assert y.fm.yarim_karti_onar(y.kaynak, 0.5) is False  # görüldü
    y.fm._sessiz["t"] -= 1
    assert y.fm.yarim_karti_onar(y.kaynak, 0.5) is False and y.ekran()["durum"] == "basarisiz"
    n = len(y.soru)
    for _ in range(4):
        assert y.fm.yarim_karti_onar(y.kaynak, 0.5) is False
    assert len(y.soru) == n + 1, "tutmayan onarımdan sonra kart her yoklamada (3 sn) sıfırlanıyor"
    assert y.ekran()["durum"] == "basarisiz"


def test_KRITIK_INC9_baska_sessiz_kart_her_yoklamada_yeniden_BASLATILMAZ(y):
    _yarida_kes(y)
    y.sorun.clear()
    _sn(y, BASKA_SN)
    sorulan = []
    gercek = y.sy.stlink_sec
    y.mp.setattr(y.sy, "stlink_sec", lambda *a: sorulan.append(1) or gercek(*a))
    for _ in range(4):
        assert y.fm.yarim_karti_onar(y.kaynak, 5.0) is False
    assert sorulan == [1] and y.kart.yazilan == []


# ══ geri dönüş kuralı · değiştirilen kart (KF-2, KF-3) ════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize(
    ("kart", "ek", "eylem", "uyum"),
    [
        (YENI, {}, su.FIRMWARE_ONERILEN, True),
        (ESKI, {}, su.EYLEM_YOK, True),
        ("2.2", {}, su.FIRMWARE_GUNCELLE, False),  # en düşük sınırın altı yine ZORUNLU
        (YENI, {"geri": None}, su.FIRMWARE_GUNCELLE, False),  # işaretsiz üst sınır: zorunlu kural AYNEN
        (YENI, {"geri": "evet"}, su.FIRMWARE_GUNCELLE, False),
        (YENI, {"onerilen": ""}, su.FIRMWARE_GUNCELLE, False),
        (YENI, {"uyumluluk": [{**GERI[0], "clientMin": "9.0"}]}, su.BEKLE, False),
    ],
)
def test_KRITIK_KF3_geri_cagrisi_calisan_karti_ONERILEN_yoldan_dondurur(y, kart, ek, eylem, uyum):
    _yayinla(y, {**_varlik(b"onceki", surum=ESKI), **GERI_CAGRISI, "revizyon": 9, **ek})
    d = y.denetle(kart, uygula=False)
    assert (d["eylem"], d["uyum"]) == (eylem, uyum), d


def test_KRITIK_KF3_geri_donus_TUTMAZSA_kart_simdiki_yazilimiyla_calisir_istemci_GERI_ALINMAZ(y):
    y.kart.flash[: len(PAKET_IKILISI)] = PAKET_IKILISI  # kartta 2.5
    y.kart.eski = bytes(y.kart.flash)
    onceki = b"ONCEKI-FW-2.4-" * 50
    (y.dizin / "firmware-images" / "a-geri.bin").write_bytes(onceki)
    _yayinla(y, {**_varlik(onceki, surum=ESKI), **GERI_CAGRISI, "revizyon": 9})
    y.sorun.append(_yazma_hatasi)
    for eylem in ("yok", "destek"):
        d = y.denetle(YENI)
        _klinik_calisiyor(d)
        assert y.eski_kartta() and y.ekran() == _ekran("eski_surumle", eylem, kart=YENI, hedef=ESKI), y.ekran()
        y.sonraki_takis()
    assert y.denetle(YENI)["onerilen"]["durum"] == y.fm.OD_BIRAKILDI


@pytest.mark.parametrize("ayrik", [False, True], ids=["ana_kayit", "kenara_alinmis"])
def test_KRITIK_KF2_degistirilen_kartin_kablosu_ISTENMEZ_yeniden_takilirsa_onarilir(y, ayrik):
    yol = _a_yarim(y, ayrik=ayrik)
    assert y.fm.yarim_kart_var() is True
    y.denetle(surum=YENI)  # çalışan başka kart
    y.sonraki_takis()
    assert y.ekran()["durum"] is None
    _yeni_surec(y)
    y.denetle("", bagli=False)  # program kartsız açıldı
    assert y.ekran()["durum"] is None and y.fm.yarim_kart_var() is False, "değiştirilen kartın kablosu isteniyor"
    assert y.fm.onarilacak_kart_var() is True and json.loads(yol.read_text(encoding="utf-8"))["gosterme"] is True
    yazma = []
    gercek = y.fm._kayit_yaz
    y.mp.setattr(y.fm, "_kayit_yaz", lambda *a: yazma.append(a) or gercek(*a))
    y.denetle(surum=YENI)
    assert yazma == [], "kayıt her denetimde yeniden yazılıyor"
    # eski kart çekmeceden çıktı: görülür görülmez yeniden söylenir ve onarılır
    (y.kok / "a.bin").write_bytes(y.kart.eski)
    y.kart.flash[:64] = b"\xff" * 64
    _sn(y, BASKA_SN)
    y.fm.kart_ayrildi()
    assert y.fm.yarim_karti_onar(y.kaynak, 0.05) is False and y.ekran()["durum"] == "guncellenecek"
    assert y.fm.yarim_kart_var() is True
    time.sleep(0.06)
    assert y.fm.yarim_karti_onar(y.kaynak, 0.05) is True and not yol.exists()


def test_KF2_isaretlenemeyen_kayit_denetimi_dusurmez(y, caplog):
    _a_yarim(y)

    def _yazilamaz(*_a):
        raise OSError("disk dolu (sahte)")

    y.mp.setattr(y.fm, "_kayit_yaz", _yazilamaz)
    assert y.denetle(surum=YENI)["uyum"] is True and "işaretlenemedi" in caplog.text


@pytest.mark.parametrize(
    ("port", "liste", "beklenen"),
    [
        ("socket://x", [], True),
        ("COM7", [], False),
        ("COM7", [(0x0483, 0x374B)], True),
        (
            "COM7",
            [(0x0483, 0x5740), (0x1A86, 0x374B)],
            False,
        ),  # LattePanda'nın kendi yardımcı işlemcisi ST-Link değildir
        ("", None, True),
    ],
)
def test_KRITIK_KF2_USB_listesinde_STLINK_yoksa_numara_SORGUSU_acilmaz(y, monkeypatch, port, liste, beklenen):
    from serial.tools import list_ports

    def _liste():
        if liste is None:
            raise OSError("sahte")
        return [SimpleNamespace(vid=v, pid=p) for v, p in liste]

    monkeypatch.setenv("PEMF_STM_PORT", port)
    monkeypatch.setattr(list_ports, "comports", _liste)
    assert y.fm._stlink_gorunuyor() is beklenen
    _a_yarim(y)
    y.fm.yarim_karti_onar(y.kaynak, 5.0)
    assert len(y.soru) == int(beklenen)

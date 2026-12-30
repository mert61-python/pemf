# -*- coding: utf-8 -*-
"""Y809 (2.4.5, SONRAKI-245 "D") — KART YAZILIMI DENETİMİ: internetsiz klinikte de, program açıkken takılan her kartta da.

ÖLÇÜLEN KUSUR (taban `b6aa90918`): (a) uyum kuralı ve kart yazılımı yalnız yayından okunuyordu → internetsiz klinikte eski kart hiç
güncellenmiyor, sürüş kapalı kalıyordu; (b) karar süreç başına BİR kez veriliyordu → "ertelendi" denen denetim internet gelince yinelenmiyor,
program açıkken takılan başka kart hiç denetlenmiyordu; (c) ekranda yalnız yakıcı / ST-Link hatası görünüyordu, ötekiler sessizdi.

KAPI: GERÇEK `acilis_denetimi` → `_firmware_uygula` → `stm_flash.yakma_akisi`; EN ALT katlar sahte (ağ `_pinli_ac`, yakıcı `_kos`, kartın
açılış satırı). Yeniden deneme bölümü GERÇEK `_donanim_guncellemesi_kur` + sahte olay yolu. GERÇEK ST-Link / COM / ağ YOK."""

from __future__ import annotations

import hashlib
import json
import logging
import threading
import time
import urllib.error
from pathlib import Path
from types import SimpleNamespace

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.firmware_auto_preconditions_Y80_Y81_Y82_LN import (  # noqa: F401 — `ortam` fikstürü
    KURAL,
    _ac,
    _yeni_surec,
    ortam,
)
from pemf_testkit.stlink_fake import TEK_SN
from pemf_testkit.stlink_fake import liste as stlink_liste

PAKET_IKILISI = b"PAKET-FW-2.4-" * 60
BASKA_SN = "0670FF999888777666555444"


def _sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def _varlik(ikili: bytes, surum: str = "2.4", ad: str = "kart.bin", **ek) -> dict:
    url = f"https://github.com/mert61-python/pemf-update/releases/download/firmware-uyum/{ad}"
    return {"firmware": {"stm32": {"version": surum, "url": url, "sha256": _sha(ikili)}}, "uyumluluk": KURAL, **ek}


@pytest.fixture()
def o(ortam, monkeypatch, tmp_path):  # noqa: F811
    """`ortam` + uygulamayla gelen kural / imaj (`PEMF_FW_PAKET` açık, paket kökü geçici dizin) + internet anahtarı (`o.internet`)."""
    from pemf_backend.common import path_utils
    from pemf_backend.device import live_state as ls

    monkeypatch.delenv("PEMF_FW_PAKET", raising=False)
    monkeypatch.setattr(path_utils, "packaged_resource_path", lambda *p: tmp_path / "paket" / Path(*p))
    dizin = tmp_path / "paket" / "board_firmware"
    (dizin / "firmware-images").mkdir(parents=True)
    ortam.dizin = dizin
    ortam.internet = False
    ortam.ls = ls
    ortam.mp = monkeypatch
    ag = ortam.um._pinli_ac

    def _pinli_ac(url, timeout, headers=None):
        if not ortam.internet:
            raise urllib.error.URLError("sahte: internet yok")
        return ag(url, timeout, headers)

    monkeypatch.setattr(ortam.um, "_pinli_ac", _pinli_ac)

    def paketle(ikili: bytes = PAKET_IKILISI, **ek) -> None:
        (dizin / "firmware_uyum.json").write_text(json.dumps(_varlik(ikili, **ek)), encoding="utf-8")
        (dizin / "firmware-images" / "kart.bin").write_bytes(ikili)

    ortam.paketle = paketle
    ortam.yayin = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m, *a, **k: ortam.yayin.append(m))
    ortam.ekran = lambda: {
        k: (ls._build_ws_snapshot().get("kartGuncelleme") or {}).get(k)
        for k in ("durum", "eylem", "kartSurum", "hedefSurum")
    }
    paketle()
    return ortam


def _ekran(durum, eylem="yok", kart="2.3", hedef="2.4"):
    return {"durum": durum, "eylem": eylem, "kartSurum": kart, "hedefSurum": hedef}


def _sn(o, sn: str) -> None:
    """Takılı kartın ST-Link'i (her Nucleo kartının ST-Link'i kendi üstündedir → seri no = kart)."""
    gercek = o.kart.kos
    o.mp.setattr(
        o.sy, "_kos", lambda cli, a, timeout=300.0: (0, stlink_liste(sn)) if list(a)[:1] == ["-l"] else gercek(cli, a)
    )


# ══ (a) uygulamayla gelen kural + imaj ═══════════════════════════════════════════════════════════════════════════════════════════


def test_KRITIK_Y809_INTERNETSIZ_eski_kart_PAKETTEKI_imajla_guncellenir(o):
    o.d.kart_bildirir = "2.4"
    d = _ac(o)
    assert d["uygulandi"] is True and d["firmwareSurum"] == "2.4", f"internetsiz klinikte eski kart güncellenmedi: {d}"
    assert bytes(o.kart.flash[: len(PAKET_IKILISI)]) == PAKET_IKILISI, "karta paketteki imaj yazılmadı"
    assert o.d.ikili_istek == 0 and o.ekran() == _ekran("uyumlu", kart="2.4")
    durumlar = [m["data"]["durum"] for m in o.yayin if m["type"] == "kart_guncelleme"]
    assert durumlar == ["guncelleniyor", "uyumlu"], f"ekran yazım boyunca «güncelleniyor» demeli: {durumlar}"


def test_KRITIK_Y809_gecici_kopya_SILINIR_paket_dosyasi_DURUR(o):
    acilan = []
    gercek = o.um._private_temp_path
    o.mp.setattr(o.um, "_private_temp_path", lambda ad: acilan.append(gercek(ad)) or acilan[-1])
    _ac(o)
    assert acilan and not any(Path(y).parent.exists() for y in acilan), f"geçici dizin kaldı: {acilan}"
    assert (o.dizin / "firmware-images" / "kart.bin").read_bytes() == PAKET_IKILISI


@pytest.mark.parametrize("ariza", ["bozuk", "yok", "buyuk", "kopyalanamaz"])
def test_KRITIK_Y809_paket_imaji_DOGRULANAMAZSA_karta_YAZILMAZ_internet_beklenir(o, ariza):
    imaj = o.dizin / "firmware-images" / "kart.bin"
    if ariza == "bozuk":
        imaj.write_bytes(PAKET_IKILISI + b"!")
    elif ariza == "yok":
        imaj.unlink()
    elif ariza == "buyuk":
        o.mp.setattr(o.fm, "_MAX_FIRMWARE_BYTES", 10)
    else:

        def _patla(*_a):
            raise PermissionError(13, "sahte")

        o.mp.setattr(o.fm.shutil, "copyfile", _patla)
    d = _ac(o)
    assert o.kart.yazilan == [] and d["uygulandi"] is False, f"doğrulanmamış imaj karta yazıldı ({ariza}): {d}"
    assert o.ekran() == _ekran("internet_bekleniyor", "internet") and o.fm.bekleme_nedeni() == o.fm.BK_INTERNET


def test_KRITIK_Y809_imaj_ag_yalitimi_KAPALIYKEN_indirilmez(o):
    (o.dizin / "firmware-images" / "kart.bin").unlink()
    o.mp.setenv("PEMF_FW_MANIFEST_AG", "0")
    istek = []
    o.mp.setattr(o.um, "_pinli_ac", lambda url, *a, **k: istek.append(url))
    d = _ac(o)
    assert istek == [], f"PEMF_FW_MANIFEST_AG=0 iken ağa çıkıldı: {istek}"
    assert o.kart.yazilan == [] and o.fm.INDIRME_HATASI in d["hata"]


def test_KRITIK_Y809_ag_varsa_YAYINDAKI_kural_ve_imaj_ONE_GECER(o):
    o.internet = True
    o.d.kart_bildirir = "2.4"
    d = _ac(o)
    assert d["uygulandi"] is True and o.d.ikili_istek == 1
    assert bytes(o.kart.flash[: len(o.d.ikili)]) == o.d.ikili, "yayındaki daha yeni imaj yerine paketteki yazıldı"
    assert o.fm.bekleme_nedeni() == o.fm.BK_YOK


@pytest.mark.parametrize(
    ("ag", "paket", "kazanan"),
    [(1, 2, "paket"), (2, 2, "ag"), (3, 2, "ag"), (None, 2, "ag"), (1, None, "ag"), (True, 2, "ag"), ("1", 2, "ag")],
)
def test_KRITIK_Y809_revizyon_yalniz_IKISI_de_tam_sayiysa_karsilastirilir(o, ag, paket, kazanan):
    ek = lambda r: {} if r is None else {"revizyon": r}  # noqa: E731
    o.mp.setattr(o.fm, "manifest_oku", lambda: _varlik(b"ag", **ek(ag)))
    o.paketle(**ek(paket))
    varlik, ag_okundu = o.fm._etkin_kural()
    assert varlik["firmware"]["stm32"]["sha256"] == _sha(PAKET_IKILISI if kazanan == "paket" else b"ag")
    assert ag_okundu is True


def test_KRITIK_Y809_varlik_yayinda_YOKSA_404_paketteki_kural(o):
    o.mp.setattr(o.fm, "manifest_oku", lambda: {})
    o.d.kart_bildirir = "2.4"
    assert _ac(o)["uygulandi"] is True
    assert o.fm.bekleme_nedeni() == o.fm.BK_YOK, "404 ağ OKUNDU demektir; internet beklenmez"


@pytest.mark.parametrize("icerik", ["{bozuk", "[1]", None])
def test_KRITIK_Y809_paket_kurali_OKUNAMAZSA_eskisi_gibi_ERTELENIR(o, icerik):
    kural = o.dizin / "firmware_uyum.json"
    if icerik is None:
        kural.unlink()
    else:
        kural.write_text(icerik, encoding="utf-8")
    d = _ac(o)
    assert d["eylem"] == o.fm.su.BEKLE and "ERTELENDİ" in d["gerekce"] and o.kart.yazilan == [], d
    assert o.ekran() == _ekran("internet_bekleniyor", "internet", hedef="")
    assert _ac(o, bagli=False, surum="")["eylem"] == o.fm.su.BEKLE and o.ekran() == _ekran(None, kart="", hedef="")


def test_KRITIK_Y809_suit_paket_kuralini_GORMEZ(monkeypatch):
    import os

    from pemf_backend.update import firmware_manager as fm

    assert os.environ.get(fm.PAKET_ANAHTARI) == "0", "süit gerçek kart yazılımı imajına ulaşabiliyor (plugin.py)"
    assert fm.paket_kurali() is None
    monkeypatch.delenv(fm.PAKET_ANAHTARI)
    kural = fm.paket_kurali()
    girdi = kural["firmware"]["stm32"]
    imaj = kok() / "assets" / "release" / "firmware-images" / girdi["url"].rsplit("/", 1)[-1]
    assert _sha(imaj.read_bytes()) == girdi["sha256"], "kaynaktaki kural ile imaj eşleşmiyor"
    yol = fm._paketten_al(girdi["sha256"])
    try:
        assert yol is not None and yol.read_bytes() == imaj.read_bytes() and yol != imaj
    finally:
        fm._gecici_sil(yol)


# ══ sınırlar: seans / bobin / kilit · Y80 kart başına · yarım yakma kart başına ═════════════════════════════════════════════════


@pytest.fixture()
def cihaz(o, monkeypatch):
    """GERÇEK süreç içi ön kontrol (`ortam` onu sahteliyordu)."""
    from pemf_backend.api import api_server as api
    from pemf_backend.device import estop_latch

    monkeypatch.setattr(
        o.fm, "_surec_ici_guvenlik_kontrolu", lambda: (lambda e: (not e[0], e[1]))(o.fm.guvenlik_engeli())
    )
    monkeypatch.setattr(o.um, "_has_active_treatment", lambda: False)
    monkeypatch.setattr(api.state, "hardware", None, raising=False)
    monkeypatch.setitem(api._active_session, "is_active", False)
    kilit = {"kapali": False}
    monkeypatch.setattr(estop_latch, "mandalli_mi", lambda: kilit["kapali"])
    return SimpleNamespace(api=api, kilit=kilit, mp=monkeypatch)


@pytest.mark.parametrize(
    ("engel", "eylem"),
    [
        ("seans", "seansi_bitir"),
        ("bobin", "seansi_bitir"),
        ("tedavi", "seansi_bitir"),
        ("kilit", "kilidi_ac"),
        ("okunamaz", "seansi_bitir"),
    ],
)
def test_KRITIK_Y809_seans_bobin_ya_da_KILIT_varken_yakma_BASLAMAZ(o, cihaz, engel, eylem):
    if engel == "seans":
        cihaz.mp.setitem(cihaz.api._active_session, "is_active", True)
    elif engel == "bobin":
        cihaz.mp.setattr(cihaz.api.state, "hardware", SimpleNamespace(calisan_bobin_durumu=lambda: {3: {}}))
    elif engel == "tedavi":
        cihaz.mp.setattr(o.um, "_has_active_treatment", lambda: True)
    elif engel == "kilit":
        cihaz.kilit["kapali"] = True
    else:
        cihaz.mp.setattr(cihaz.api.state, "hardware", SimpleNamespace())
    o.internet = True
    d = _ac(o)
    assert o.kart.yazilan == [] and o.d.ikili_istek == 0, f"{engel}: yakma başladı / imaj indirildi: {d}"
    assert d["uygulandi"] is False and f"[{o.sy.DONANIM_MESGUL}]" in d["hata"]
    assert o.ekran() == _ekran("guncellenecek", eylem) and o.fm.bekleme_nedeni() == o.fm.BK_MESGUL


def test_KRITIK_Y809_engel_IMAJ_alinirken_dogarsa_da_YAZILMAZ(o, cihaz):
    gercek = o.fm._ikili_al

    def _al(girdi):
        cihaz.kilit["kapali"] = True
        return gercek(girdi)

    o.mp.setattr(o.fm, "_ikili_al", _al)
    _ac(o)
    assert o.kart.yazilan == [] and o.ekran() == _ekran("guncellenecek", "kilidi_ac")


def test_KRITIK_Y809_karar_verilirken_KART_DEGISIRSE_yazilmaz(o):
    d = o.fm.acilis_denetimi(firmware_surum="2.3", stm_bagli=True, banner_kaynagi=o.banner(), kart_degisti=lambda: True)
    assert o.kart.yazilan == [] and "ESKİ kartındır" in d["hata"], d
    o.d.kart_bildirir = "2.4"
    d = o.fm.acilis_denetimi(
        firmware_surum="2.3", stm_bagli=True, banner_kaynagi=o.banner(), kart_degisti=lambda: False
    )
    assert d["uygulandi"] is True


def test_KRITIK_Y809_kart_SECILDIKTEN_sonra_degisirse_yeni_karta_DOKUNULMAZ(o):
    """Yazma, kararı verilen kartın ST-Link'ine sabitlenir: arada takılan başka kart onun imajını almaz."""
    gercek = o.fm._kart_durumu_yaz

    def _yaz(durum, *a, **k):
        if durum == o.fm.KD_GUNCELLENIYOR:
            _sn(o, BASKA_SN)
        return gercek(durum, *a, **k)

    o.mp.setattr(o.fm, "_kart_durumu_yaz", _yaz)
    d = _ac(o)
    assert o.kart.yazilan == [] and d["uygulandi"] is False, f"kararı verilmemiş karta yazıldı: {d}"
    assert f"[{o.sy.STLINK_SECILEMEDI}]" in d["hata"], d


def test_KRITIK_Y80_ayni_imaj_KART_BASINA_bir_kez(o):
    _ac(o)  # kart A: yakıldı ama hedefi bildirmedi
    assert len(o.kart.yazilan) == 1
    assert _ac(o)["uygulandi"] is False and len(o.kart.yazilan) == 1, "aynı kart aynı imajla ikinci kez yakıldı"
    assert o.ekran() == _ekran("basarisiz", "destek")
    _yeni_surec(o)
    _sn(o, BASKA_SN)
    _ac(o)
    assert len(o.kart.yazilan) == 2, "A kartının başarısız denemesi B kartının güncellenmesini engelledi"
    kayit = json.loads((o.kok / "son_yakma.json").read_text(encoding="utf-8"))
    assert [k["kart"] for k in kayit["denemeler"]] == [TEK_SN, BASKA_SN] and kayit["kart"] == BASKA_SN
    _yeni_surec(o)
    _sn(o, TEK_SN)
    _ac(o)
    assert len(o.kart.yazilan) == 2, "B yakıldıktan sonra A'nın kaydı unutuldu"


def test_KRITIK_Y80_KARTSIZ_eski_kayit_ve_okunamayan_kimlik_ENGELLER(o):
    o.kok.mkdir(parents=True, exist_ok=True)
    kayit = o.kok / "son_yakma.json"
    kayit.write_text(json.dumps({"sha256": _sha(PAKET_IKILISI), "hedef": "2.4", "zaman": "2026"}), encoding="utf-8")
    _ac(o)
    assert o.kart.yazilan == [], "2.4.4'ün kaydı (kart yazmaz) yok sayıldı"
    kayit.write_text(
        json.dumps(
            {
                "sha256": _sha(PAKET_IKILISI),
                "kart": BASKA_SN,
                "denemeler": [{"sha256": _sha(PAKET_IKILISI), "kart": BASKA_SN}, 5],
            }
        ),
        encoding="utf-8",
    )
    o.mp.setattr(o.sy, "stlink_sec", lambda *_a: (None, "sahte: iki prob"))
    _ac(o)
    assert o.kart.yazilan == [], "takılı kartın kimliği okunamazken yakıldı"


def test_KRITIK_Y809_kart_kimligi_OKUNAMAZSA_denetim_DUSMEZ_karari_yakma_akisi_verir(o):
    gercek = o.sy.stlink_sec
    cagri = []

    def _sec(*a):
        cagri.append(1)
        if len(cagri) == 1:
            raise OSError("sahte: yakıcı başlatılamadı")
        return gercek(*a)

    o.mp.setattr(o.sy, "stlink_sec", _sec)
    o.d.kart_bildirir = "2.4"
    assert _ac(o)["uygulandi"] is True and len(cagri) == 2


def test_KRITIK_Y80_kayit_YAZILAMASA_da_ayni_surecte_yeniden_YAKILMAZ(o):
    gercek = o.fm._kayit_yaz

    def _yaz(kok_, ad, veri):
        if ad == o.fm.SON_YAKMA_DOSYASI:
            raise OSError("disk dolu (sahte)")
        return gercek(kok_, ad, veri)

    o.mp.setattr(o.fm, "_kayit_yaz", _yaz)
    _ac(o)
    _ac(o)
    assert len(o.kart.yazilan) == 1, "kayıt yazılamadı → kart her takılışta yeniden yakılır"


def test_KRITIK_Y809_yedek_ALINAMAYAN_kart_ayni_surecte_yinelenmez_GERI_ALMA_sinyali_vermez(o):
    okuma = []
    gercek = o.sy._kos

    def _kos(cli, a, timeout=300.0):
        if "-r" in a:
            okuma.append(1)
            return 1, "sahte: okunamadı"
        return gercek(cli, a, timeout)

    o.mp.setattr(o.sy, "_kos", _kos)
    assert f"[{o.sy.YEDEK_ALINAMADI}]" in _ac(o)["hata"]
    d = _ac(o)
    assert len(okuma) == 1 and o.kart.yazilan == [], "kart her takılışta 2 MB yeniden okunuyor"
    assert d["istemciGeriAlinmali"] is False and "yeniden açılınca" in d["hata"], d
    assert o.ekran() == _ekran("basarisiz", "destek") and not (o.kok / "son_yakma.json").exists()
    _yeni_surec(o)
    _ac(o)
    assert len(okuma) == 2, "uygulama yeniden açılınca yeniden denenmeli"


class _Oldu(BaseException):
    pass


def _yarim_birak(o) -> dict:
    def _ol(_ikili):
        o.kart.flash[:16] = b"\xff" * 16
        raise _Oldu

    o.kart.yazmada = _ol
    with pytest.raises(_Oldu):
        _ac(o)
    o.kart.yazmada = None
    _yeni_surec(o)
    return json.loads((o.kok / "yarim_yakma.json").read_text(encoding="utf-8"))


def test_KRITIK_Y809_yarim_kalan_kartin_yedegi_BASKA_karta_YAZILMAZ_ve_kaydi_EZILMEZ(o):
    kayit = _yarim_birak(o)
    assert kayit["kart"] == TEK_SN
    _sn(o, BASKA_SN)
    o.d.kart_bildirir = "2.4"
    d = _ac(o)
    assert Path(kayit["yedek"]).name not in o.kart.yazilan, "A kartının yedeği B kartına yazıldı"
    assert d["yarimYakma"] is None and d["uygulandi"] is True, d
    ayrik = o.kok / f"yarim_yakma_{TEK_SN}.json"
    assert json.loads(ayrik.read_text(encoding="utf-8")) == kayit, "A'nın yarım yakma kaydı ezildi"
    assert _ac(o, surum="2.4")["yarimYakma"] is None  # B yeniden takıldı: ayrık kayıt başkasının
    # kart konuşmuyorsa ayrık kayıt elle kurtarmanın yolunu söyler
    d = _ac(o, bagli=False, surum="")
    assert d["yarimYakma"]["sonuc"] == "elle" and kayit["yedek"] in d["yarimYakma"]["ayrinti"]
    _sn(o, TEK_SN)
    o.d.kart_bildirir = "2.3"
    d = _ac(o)
    assert d["yarimYakma"]["sonuc"] == "geri_donuldu" and Path(kayit["yedek"]).name in o.kart.yazilan, d
    assert not ayrik.exists()


def test_KRITIK_Y809_TUTMAYAN_kurtarma_her_baglantida_YINELENMEZ(o):
    _yarim_birak(o)
    o.mp.setattr(o.sy, "programmer_cli", lambda: Path(r"C:\sahte\STM32_Programmer_CLI.exe"))
    gercek = o.sy._kos
    yazma = []

    def _kos(cli, a, timeout=300.0):
        if "-w" in a:
            yazma.append(a)
            return 1, "sahte: yazılamadı"
        return gercek(cli, a, timeout)

    o.mp.setattr(o.sy, "_kos", _kos)
    o.mp.setattr(o.fm, "_firmware_uygula", lambda *a, **k: o.fm.durum())
    assert _ac(o)["yarimYakma"]["sonuc"] == "basarisiz"
    d = _ac(o)
    assert len(yazma) == 1 and d["yarimYakma"]["sonuc"] == "basarisiz", "tutmayan kurtarma kartı yeniden yazdı (döngü)"
    assert _ac(o, surum="2.5")["uyum"] is True and o.ekran() == _ekran("basarisiz", "destek", kart="2.5", hedef="")


def test_KRITIK_Y809_kurtarma_KILITLIYKEN_baslamaz_kilit_acilinca_denenir(o, cihaz):
    _yarim_birak(o)
    o.mp.setattr(o.fm, "_surec_ici_guvenlik_kontrolu", lambda: (lambda e: (not e[0], e[1]))(o.fm.guvenlik_engeli()))
    cihaz.kilit["kapali"] = True
    d = _ac(o, surum="2.5")
    assert d["yarimYakma"]["sonuc"] == "basarisiz" and o.kart.yazilan == [], d
    assert o.ekran() == _ekran("guncellenecek", "kilidi_ac", kart="2.5", hedef="")
    cihaz.kilit["kapali"] = False
    assert _ac(o)["yarimYakma"]["sonuc"] == "geri_donuldu"


# ══ (c) ekrandaki durum ═══════════════════════════════════════════════════════════════════════════════════════════════════════


def test_KRITIK_Y809_yazma_GEREKMEYEN_kararlarin_ekrani(o):
    assert _ac(o, surum="2.5")["uyum"] is True and o.ekran() == _ekran("uyumlu", kart="2.5", hedef="")
    assert o.fm.bekleme_nedeni() == o.fm.BK_AG_KURALI, (
        "paketteki kuralla karar verildi → internet gelince bir kez bakılır"
    )
    _ac(o, surum="")
    assert o.ekran() == _ekran(None, kart="", hedef="") and o.fm.bekleme_nedeni() == o.fm.BK_YOK
    _ac(o, uygula=False)
    assert o.ekran() == _ekran("basarisiz", "destek"), "otomatik yazım kapalı"
    _ac(o, bagli=False, surum="")
    assert o.ekran() == _ekran(None, kart="", hedef="")


def test_KRITIK_Y809_yakici_ve_STLINK_yoksa_ekranda_eylem_ve_BANT(o):
    o.mp.setattr(o.sy, "stlink_sec", lambda *_a: (None, "sahte: iki prob"))
    _ac(o)
    assert o.ekran() == _ekran("guncellenecek", "stlink")
    assert o.ls._build_ws_snapshot()["kartGuncelleme"]["kod"] == "FW-STLINK"
    o.mp.setattr(o.sy, "programmer_cli", lambda: None)
    _ac(o)
    assert o.ekran() == _ekran("guncellenecek", "yakici")
    assert o.ls._build_ws_snapshot()["kartGuncelleme"]["kod"] == "FW-YAKICI"
    _ac(o, surum="2.5")
    assert o.ls._build_ws_snapshot()["kartGuncelleme"]["kod"] is None, "uyumlu kart takılınca bant kalktı mı"


def test_KRITIK_Y809_ozeti_TUTMAYAN_indirme_BASARISIZ_internet_beklemez(o):
    o.mp.setattr(o.fm, "firmware_indir", lambda url, sha: (None, "SHA256 tutmadı (sahte)"))
    (o.dizin / "firmware-images" / "kart.bin").unlink()
    _ac(o)
    assert o.ekran() == _ekran("basarisiz", "destek") and o.kart.yazilan == []


def test_KRITIK_Y809_ekrana_yalniz_SOZLESMEDEKI_durum_ve_eylem_gider(o):
    """Arayüz makine değerine göre dallanır: tanınmayan değer ekrana ham gitmez, denetimin bütün değerleri sözleşmededir."""
    o.ls.kart_guncelleme_yaz({"durum": "uydurma", "eylem": "uydurma", "kartSurum": None})
    assert o.ekran() == _ekran(None, "yok", kart="", hedef="")
    degerler = {ad: getattr(o.fm, ad) for ad in dir(o.fm) if ad.startswith(("KD_", "EY_"))}
    assert {v for k, v in degerler.items() if k.startswith("KD_") and v} == set(o.ls.KART_DURUMLARI)
    assert {v for k, v in degerler.items() if k.startswith("EY_")} == set(o.ls.KART_EYLEMLERI)


def test_KRITIK_Y809_beklenmeyen_hata_ekrani_GUNCELLENIYORda_ASILI_birakmaz(o):
    def _patla(*_a, **_k):
        raise RuntimeError("sahte")

    o.mp.setattr(o.sy, "yakma_akisi", _patla)
    with pytest.raises(RuntimeError):
        _ac(o)
    assert o.ekran() == _ekran("basarisiz", "destek", hedef="")
    o.mp.setattr(o.fm, "_etkin_kural", _patla)
    with pytest.raises(RuntimeError):
        _ac(o, bagli=False, surum="")
    assert o.ekran() == _ekran(None, kart="", hedef="")


def test_KRITIK_Y809_kart_CIKARILINCA_durum_KALMAZ_yazarken_DOKUNULMAZ(o):
    from pemf_backend.device import firmware_flash_window as pencere

    _ac(o, surum="2.5")
    with pencere.ac():
        o.fm.kart_ayrildi()
        assert o.ekran()["durum"] == "uyumlu", "yakma sürerken (kart yeniden başlar) durum silindi"
    o.fm.kart_ayrildi()
    assert o.ekran() == _ekran(None, kart="", hedef="") and o.fm.bekleme_nedeni() == o.fm.BK_YOK


# ══ (b) her bağlantıda · ertelenen denetim ════════════════════════════════════════════════════════════════════════════════════


class _Bus:
    def __init__(self):
        self.geri = {}

    def subscribe(self, olay, geri, _abone, **_k):
        self.geri[olay] = geri


def _bekle(kosul, sure=5.0):
    son = time.monotonic() + sure
    while time.monotonic() < son and not kosul():
        time.sleep(0.01)
    return kosul()


@pytest.fixture()
def tetik(monkeypatch):
    """GERÇEK `_donanim_guncellemesi_kur`; denetimin kendisi kayıtçı, sonucu `t.sonuc` (firmware_manager'ın yazdığı durum) belirler."""
    import pemf_backend.backend_service as bs
    from pemf_backend.device import live_state as ls
    from pemf_backend.update import firmware_manager as fm

    monkeypatch.setattr(bs, "DONANIM_KARAR_YEDEK_S", 60.0)
    monkeypatch.setattr(bs, "DONANIM_TEKRAR_YOKLAMA_S", 0.01)
    monkeypatch.setitem(ls._live_state, "internet", "offline")
    monkeypatch.setitem(ls._live_state, "kartGuncelleme", None)
    monkeypatch.setattr(fm, "_kart", {"durum": None, "eylem": "yok", "ag_okundu": True})
    t = SimpleNamespace(bs=bs, fm=fm, ls=ls, mp=monkeypatch, karar=[], engel=[""], es=0, enfazla=0, dur=None)
    t.core = SimpleNamespace(stm_is_connected=True)
    t.sonuc = lambda: fm._kart_durumu_yaz("uyumlu")
    monkeypatch.setattr(fm, "guvenlik_engeli", lambda: (t.engel[0], "sahte"))

    def _safe(core, _logger, *, yalniz_olcum=False, kart_degisti=None):
        t.es += 1
        t.enfazla = max(t.enfazla, t.es)
        if t.dur is not None:
            t.dur.wait(5)
        t.karar.append(kart_degisti())
        t.sonuc()
        t.es -= 1

    monkeypatch.setattr(bs, "_donanim_guncellemesi_safe", _safe)
    t.bus = _Bus()

    def kur():
        t.core.stm_is_connected = False
        bs._donanim_guncellemesi_kur(t.core, logging.getLogger("y809"), t.bus)
        t.core.stm_is_connected = True

    t.kur = kur
    t.tak = lambda: t.bus.geri["hardware.stm.connected"](object())

    def cikar():
        t.core.stm_is_connected = False
        t.bus.geri["hardware.stm.disconnected"](object())

    t.cikar = cikar
    yield t
    fm._kart_durumu_yaz(None)  # bekleyen yeniden deneme iş parçacığı bitsin
    _bekle(lambda: not [x for x in threading.enumerate() if x.name == "donanim-guncellemesi-tekrar"])


def test_KRITIK_Y809_program_acikken_takilan_HER_kart_denetlenir(tetik):
    tetik.kur()
    for n in (1, 2, 3):
        tetik.tak()
        assert _bekle(lambda n=n: len(tetik.karar) == n), f"{n}. bağlantıda kart denetlenmedi: {tetik.karar}"
    assert tetik.karar == [False] * 3


def test_KRITIK_Y809_denetim_surerken_gelen_baglantilar_TEK_denetimde_birlesir_yan_yana_KOSMAZ(tetik):
    tetik.dur = threading.Event()
    tetik.kur()
    tetik.tak()
    assert _bekle(lambda: tetik.es == 1)
    for _ in range(4):
        tetik.tak()
    tetik.dur.set()
    assert _bekle(lambda: len(tetik.karar) == 2)
    time.sleep(0.1)
    assert tetik.karar == [True, False] and tetik.enfazla == 1, (
        f"ilk karar 'kart değişti' görmeli, sonrakiler TEK denetimde birleşmeli: {tetik.karar}"
    )


@pytest.mark.parametrize("eylem", ["seansi_bitir", "kilidi_ac"])
def test_KRITIK_Y809_seans_bitince_ya_da_kilit_acilinca_denetim_YENIDEN_kosar(tetik, eylem):
    tetik.engel[0] = eylem
    tetik.sonuc = lambda: tetik.fm._kart_durumu_yaz("guncellenecek", tetik.engel[0] or "yok")
    tetik.kur()
    tetik.tak()
    assert _bekle(lambda: len(tetik.karar) == 1)
    time.sleep(0.15)
    assert len(tetik.karar) == 1, "engel sürerken denetim yinelendi"
    tetik.engel[0] = ""
    assert _bekle(lambda: len(tetik.karar) == 2), "engel kalktı ama denetim yeniden koşmadı"


def test_KRITIK_Y809_internet_GELINCE_bir_kez_yeniden_denenir_yayina_ulasilamasa_da_DONMEZ(tetik):
    tetik.sonuc = lambda: tetik.fm._kart_durumu_yaz("internet_bekleniyor", "internet")
    tetik.kur()
    tetik.tak()
    assert _bekle(lambda: len(tetik.karar) == 1)
    time.sleep(0.1)
    assert len(tetik.karar) == 1, "internet yokken yinelendi"
    tetik.ls._live_state["internet"] = "online"
    assert _bekle(lambda: len(tetik.karar) == 2), "internet geldi ama ertelenen denetim koşmadı"
    time.sleep(0.15)
    assert len(tetik.karar) == 2, "internet var, yayına ulaşılamıyor → her yoklamada yeniden denendi"
    tetik.ls._live_state["internet"] = "offline"
    time.sleep(0.1)
    tetik.ls._live_state["internet"] = "online"
    assert _bekle(lambda: len(tetik.karar) == 3), "ikinci kez gelen internet görülmedi"


def test_KRITIK_Y809_internet_haberi_GELMESE_de_aralikla_denenir_uyumlu_kartta_DENENMEZ(tetik):
    tetik.mp.setattr(tetik.bs, "DONANIM_INTERNET_YEDEK_S", 0.2)
    tetik.sonuc = lambda: (
        tetik.fm._kart_durumu_yaz("internet_bekleniyor", "internet") if len(tetik.karar) < 2 else _uyumlu()
    )

    def _uyumlu():
        tetik.fm._kart["ag_okundu"] = False  # paketteki kuralla karar
        tetik.fm._kart_durumu_yaz("uyumlu")

    tetik.kur()
    tetik.tak()
    assert _bekle(lambda: len(tetik.karar) == 2), "aralıklı yeniden deneme yok"
    time.sleep(0.5)
    assert len(tetik.karar) == 2, "uyumlu kart internetsiz klinikte aralıkla yeniden denetleniyor (günlük gürültüsü)"
    tetik.ls._live_state["internet"] = "online"
    assert _bekle(lambda: len(tetik.karar) == 3), "paket kuralıyla verilen karar internet gelince yenilenmedi"


def test_KRITIK_Y809_kart_CIKARILINCA_bekleyen_deneme_DUSER_ve_ekran_temizlenir(tetik):
    tetik.engel[0] = "kilidi_ac"
    tetik.sonuc = lambda: tetik.fm._kart_durumu_yaz("guncellenecek", "kilidi_ac")
    tetik.kur()
    tetik.tak()
    assert _bekle(lambda: tetik.fm.bekleme_nedeni() == "mesgul")
    tetik.cikar()
    assert tetik.ls._live_state["kartGuncelleme"]["durum"] is None
    tetik.engel[0] = ""
    time.sleep(0.15)
    assert len(tetik.karar) == 1, "takılı olmayan kart için denetim koştu"


def test_KRITIK_Y809_denetim_SURERKEN_cikarilan_kartin_sonucu_ekranda_KALMAZ(tetik):
    tetik.dur = threading.Event()
    tetik.kur()
    tetik.tak()
    assert _bekle(lambda: tetik.es == 1)
    tetik.cikar()  # olay sonuçtan ÖNCE gelir; sonuç geç yazılır
    tetik.dur.set()
    assert _bekle(lambda: tetik.karar == [True])
    assert _bekle(lambda: (tetik.ls._live_state["kartGuncelleme"] or {}).get("durum") is None and tetik.es == 0)
    time.sleep(0.05)
    assert tetik.ls._live_state["kartGuncelleme"]["durum"] is None, "çıkarılmış kart «uyumlu» görünüyor"


def test_KRITIK_Y809_ONCEKI_kartin_surumu_yeni_karta_YAPISMAZ(monkeypatch):
    """GERÇEK çekirdek: B kartı sessiz bağlanır (açılış satırı ve kimlik yanıtı yok) → karar A'nın sürümüyle VERİLMEZ."""
    import pemf_backend.backend_service as bs
    from pemf_backend import headless_core as hcm
    from pemf_backend.update import firmware_manager as fm

    c = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    c.logger = logging.getLogger("y809-cekirdek")
    c._stm_state_lock = threading.RLock()
    c.stm_kimlik, c.stm_uyumlu, c.stm_uyumsuzluk_sebebi, c.stm_is_connected = None, None, "", False
    c.stm_connected_signal = SimpleNamespace(emit=lambda _v: None)
    c._publish_event = lambda *a, **k: None
    gorulen = []
    monkeypatch.setattr(fm, "acilis_denetimi", lambda **k: gorulen.append(k["firmware_surum"]) or {})
    monkeypatch.setattr(bs, "DONANIM_BANNER_BEKLEME_S", 0.05)

    def _satir(s, gecerli=True):
        c._handle_stm_line(s, retry_last_payload=lambda: None, baglanti_etkin=lambda: gecerli)

    def _denetle():
        bs._donanim_guncellemesi_safe(c, logging.getLogger("y809"))
        return gorulen[-1]

    banner = "-> STM_READY: DDS v{} (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands..."
    kimlik = "-> STM_ID: DDS v{} (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121"
    _satir(banner.format("2.3"))
    _satir(kimlik.format("2.3"))
    assert _denetle() == "2.3"
    c._set_stm_connected(False)
    c._set_stm_connected(True)
    assert _denetle() == "", "yeni takılan kart ÖNCEKİ kartın sürümüyle değerlendirildi (yanlış karta yazardı)"
    _satir(kimlik.format("2.3"), gecerli=False)
    _satir(banner.format("2.3"), gecerli=False)
    assert _denetle() == "", "kapanmış bağlantının geciken satırı yeni kartın kimliği sayıldı"
    _satir(kimlik.format("2.6"))
    assert _denetle() == "2.6"

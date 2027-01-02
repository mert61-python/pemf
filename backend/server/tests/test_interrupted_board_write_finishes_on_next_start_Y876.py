# -*- coding: utf-8 -*-
"""Y876-5 (2.4.6) — KART YAZIMI YARIDA KALIRSA SONRAKİ AÇILIŞTA KENDİLİĞİNDEN TAMAMLANIR; yalnız elde sağlam yedek varken, sayılı hakla.

KARAR (sahip 02-01-2027): yazma sürerken program ölürse, ST-Link takılı ve elde yedek varken sonraki açılış kartı kendisi yeniden yazar; yalnız bu
durumda ve bir kez. Kart bağlı değilse asla yazılmaz (Y76); aynı ikili aynı karta hakkından fazla yazılmaz (Y80).

KAPI: GERÇEK `acilis_denetimi` / `yarim_karti_onar` → `stm_flash`; sahte olan yalnız en alt kat (yakıcı süreci ve kartın belleği). Kart,
belleğindekine göre konuşur: açılış satırı gerçek imajdaki gibi sona yakındır, arkasındaki kuyruk yazılmadan da kart «yeni sürümüm» der."""

from __future__ import annotations

import hashlib
import importlib
import json
import os
from pathlib import Path

import pytest
from pemf_backend.device import firmware_flash_window as pencere

from pemf_testkit.shared.board_check_Y809 import (  # noqa: F401 — `o` / `cihaz` / `ortam` fikstürleri
    BASKA_SN,
    _Oldu,
    cihaz,
    o,
    ortam,
)
from pemf_testkit.shared.firmware_auto_preconditions_Y80_Y81_Y82_LN import BANNER, KURAL
from pemf_testkit.stlink_fake import TEK_SN
from pemf_testkit.stlink_fake import liste as stlink_liste

ESKI, YENI = "2.4", "2.5"
KUYRUK = 300


def _imaj(surum: str, tohum: int) -> bytes:
    """Gerçek imajın düzeni: kod + açılış satırı + kuyruk (başlangıç değerleri). v2.7'de satır 37 016 baytın 34 226'ncısındadır."""
    kod = bytes((i * 7 + tohum) % 251 for i in range(6000))
    return kod + BANNER.format(surum).encode() + b"\0" + bytes((i * 5 + tohum) % 249 for i in range(2 * KUYRUK))


ESKI_IMAJ, YENI_IMAJ = _imaj(ESKI, 1), _imaj(YENI, 2)


def _ozet(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


class Klinik:
    """Takılı kart + program. `kes`: sıradaki yazmalarda programın öldüğü an. `ac()`: program yeniden açılır (yeni süreç, aynı disk)."""

    def __init__(self, o, cihaz):  # noqa: F811
        self.o, self.fm, self.kart, self.kok, self.mp, self.cihaz = o, o.fm, o.kart, o.kok, o.mp, cihaz
        self.sn = [TEK_SN]  # takılı ST-Link'ler
        self.kes: list[str] = []
        self.yazma: list[str] = []  # karta başlayan her yazma: "yeni" / "eski"
        self.yazarken: list[dict] = []  # o anda diskte duran kayıt
        self.soru = 0
        self.kart.flash[:] = ESKI_IMAJ + b"\xff" * (16384 - len(ESKI_IMAJ))
        self.kart.yazmada = self._yazmada
        alt = self.kart.kos

        def _kos(cli, a, timeout=300.0):
            if list(a)[:1] == ["-l"]:
                self.soru += 1
                return (0, stlink_liste(*self.sn)) if self.sn else (1, "sahte: ST-Link yok")
            return alt(cli, a, timeout) if self.sn else (1, "sahte: ST-Link yok")

        self.mp.setattr(o.sy, "_kos", _kos)
        self.kaynak = o.sy.BannerKaynagi(isaret=lambda: 0, bekle=lambda _i, _s: self.satir())

    def _yazmada(self, ikili: Path) -> None:
        veri = ikili.read_bytes()
        self.yazma.append("yeni" if veri == YENI_IMAJ else "eski")
        self.yazarken.append(self.kayit())
        if not self.kes:
            return
        evre, n = self.kes.pop(0), len(veri.rstrip(b"\xff"))
        kalan = {"baslamadi": None, "silindi": 0, "yarisi": n // 2, "kuyruk": n - KUYRUK, "bitti": n}[evre]
        if kalan is not None:
            self.kart.flash[:n] = veri[:kalan] + b"\xff" * (n - kalan)
        raise _Oldu

    def satir(self) -> str | None:
        """Kartın açılış satırı; kod ya da satır silinmişse kart susar."""
        b = bytes(self.kart.flash)
        i = b.find(b"-> STM_READY")
        return None if i < 0 or b[:64] == b"\xff" * 64 else b[i : b.index(b"...", i) + 3].decode()

    def surum(self) -> str:
        return self.fm._banner_surumu(self.satir() or "")

    def bellek(self) -> str:
        b = bytes(self.kart.flash).rstrip(b"\xff")
        return {ESKI_IMAJ: "eski", YENI_IMAJ: "yeni"}.get(b, "yarim")

    def kayit(self) -> dict:
        return self.fm._kayit_oku(self.kok, self.fm.YARIM_YAKMA_DOSYASI) or {}

    def kayit_degistir(self, **alan) -> None:
        k = {a: d for a, d in {**self.kayit(), **alan}.items() if d is not None}
        (self.kok / "yarim_yakma.json").write_text(json.dumps(k), encoding="utf-8")

    def ekran(self) -> tuple[str, str]:
        e = self.o.ekran()
        return e["durum"], e["eylem"]

    def yeni_surec(self) -> None:
        """Bellekteki hâl gider, disk kalır."""
        # sağlam: modul-hali — yeni süreç böyle taklit edilir; `k` bitişte yeniden yükler, sonraki teste hâl kalmaz
        importlib.reload(self.fm)

    def ac(self, uygula: bool = True) -> dict:
        """Program açılır: konuşan kart denetlenir, susan kart nöbette onarılır. Yazarken ölürse None."""
        self.yeni_surec()
        pencere.yarim_isaretle(False)
        self.mp.setitem(self.o.ls._live_state, "kartGuncelleme", None)
        try:
            if self.surum():
                self.fm.kart_takildi()
                return self.fm.acilis_denetimi(
                    firmware_surum=self.surum(), stm_bagli=True, uygula=uygula, banner_kaynagi=self.kaynak
                )
            self.fm.yarim_karti_onar(self.kaynak)
            return self.fm.durum()
        except _Oldu:
            return {}

    def olc(self) -> dict:
        """Kart 20 sn'de bağlanmadı: yedek ölçüm (Y76: karta dokunulmaz)."""
        return self.fm.acilis_denetimi(firmware_surum="", stm_bagli=False, uygula=False, yedek_olcum=True)


@pytest.fixture()
def k(o, cihaz):  # noqa: F811
    """Uyumlu 2.4 kart takılı, paket 2.5 öneriyor."""
    o.paketle(YENI_IMAJ, surum=YENI, onerilen=YENI, revizyon=2)
    o.mp.setenv("PEMF_FW_AUTO_UPDATE", "1")
    # USB listesi bu bilgisayarındır; kartın varlığını sahte yakıcı söyler.
    o.mp.setenv("PEMF_STM_PORT", "socket://sahte")
    klinik = Klinik(o, cihaz)
    yield klinik
    klinik.yeni_surec()
    pencere.yarim_isaretle(False)


def _imajsiz(k) -> None:
    (k.o.dizin / "firmware-images" / "kart.bin").unlink()


# ══ a · b: program yazarken öldü ══════════════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize("evre", ["baslamadi", "silindi", "yarisi", "kuyruk"])
def test_KRITIK_Y876_yazarken_olen_program_sonraki_acilista_karti_TAMAMLAR(k, evre):
    k.kes = [evre]
    assert k.ac() == {} and k.kayit()["sayi"] == 1
    d = k.ac()
    assert k.bellek() == "yeni" and k.yazma == ["yeni", "yeni"], f"{evre}: bellek {k.bellek()}, yazma {k.yazma}"
    assert d["yarimYakma"]["sonuc"] == "tamamlandi" and k.ekran() == ("uyumlu", "yok") and k.kayit() == {}
    assert pencere.baslatma_engeli() == ""


def test_KRITIK_Y876_yazma_bitmis_dogrulama_yarim_kalmissa_IKINCI_kez_yazilmaz(k):
    k.kes = ["bitti"]
    k.ac()
    d = k.ac()
    assert k.yazma == ["yeni"] and d["yarimYakma"]["sonuc"] == "tamamlanmis" and k.kayit() == {}
    assert not list(k.kok.glob("*karsilastirma*")), "karşılaştırma dosyası diskte kaldı"


def test_KRITIK_Y876_yeni_surumu_SOYLEYEN_eksik_yazilmis_kartta_bobin_ACILMAZ(k):
    """Kuyruk (başlangıç değerleri) yazılmadan da kart açılış satırını basar: sürüm sözü yazmanın bittiğini göstermez."""
    k.kes = ["kuyruk"]
    k.ac()
    assert k.surum() == YENI and k.bellek() == "yarim", "düzenek: kart eksik bellekle konuşmuyor"
    k.kes = ["baslamadi"]
    k.ac()
    assert k.yazma == ["yeni", "yeni"], "eksik yazılmış kart sağlam sayıldı"
    k.mp.setattr(k.o.sy, "yak", lambda *_a: (False, "sahte: yazılamıyor"))
    k.ac()
    assert pencere.baslatma_engeli() != "" and k.ekran() == ("basarisiz", "destek")


def test_KRITIK_Y876_onarilamayan_kart_her_acilis_satirinda_yeniden_OKUNMAZ(k):
    """Okuma kartı yeniden başlatır, kart yine «yeni sürümüm» der: her seferinde okunsaydı kart durmadan yeniden başlardı."""
    k.kes = ["kuyruk"]
    k.ac()
    Path(k.kayit()["yedek"]).unlink()
    okuma, gercek = [], k.o.sy.yedek_al
    k.mp.setattr(k.o.sy, "yedek_al", lambda *a: (okuma.append(1), gercek(*a))[1])
    k.ac()
    for _ in range(3):
        d = k.fm.acilis_denetimi(firmware_surum=k.surum(), stm_bagli=True, uygula=True, banner_kaynagi=k.kaynak)
        assert d["yarimYakma"]["sonuc"] == "basarisiz" and k.ekran() == ("basarisiz", "destek")
    assert len(okuma) == 1 and k.yazma == ["yeni"] and pencere.baslatma_engeli() != ""


def test_KRITIK_Y876_eksik_yazilmis_kart_IMAJ_ve_internet_olmadan_da_taninir(k):
    k.kes = ["kuyruk"]
    k.ac()
    _imajsiz(k)
    assert k.ac()["yarimYakma"]["sonuc"] == "geri_donuldu" and k.bellek() == "eski"


@pytest.mark.parametrize("evre, beklenen", [("bitti", "tamamlanmis"), ("kuyruk", "tamamlandi")])
def test_KRITIK_Y876_boyutu_tasimayan_2_4_5_kaydi_IMAJLA_karsilastirilir(k, evre, beklenen):
    k.kes = [evre]
    k.ac()
    k.kayit_degistir(boyut=None, yedek_sha256=None)
    assert k.ac()["yarimYakma"]["sonuc"] == beklenen and k.bellek() == "yeni"


@pytest.mark.parametrize("neden", ["imaj_yok", "okunamadi", "yakici_yok", "numara_yok", "otomatik_kapali"])
def test_KRITIK_Y876_bellek_KARSILASTIRILAMAZSA_kartin_sozu_gecerli_kart_yazilmaz(k, neden):
    k.kes = ["bitti"]
    k.ac()
    if neden == "imaj_yok":
        k.kayit_degistir(boyut=None)
        _imajsiz(k)
    elif neden == "yakici_yok":  # kart tanındıktan sonra kayboldu
        cli = [k.o.sy.programmer_cli()]
        k.mp.setattr(k.o.sy, "programmer_cli", lambda: cli.pop() if cli else None)
    elif neden == "numara_yok":
        gercek = k.o.sy.stlink_sec
        k.mp.setattr(
            k.o.sy, "stlink_sec", lambda cli, sn=None: (None, "sahte: liste alınamadı") if sn else gercek(cli, sn)
        )
    elif neden == "okunamadi":
        k.mp.setattr(k.o.sy, "yedek_al", lambda *_a: (False, "sahte: okunamadı"))
    soru = k.soru
    d = k.ac(uygula=neden != "otomatik_kapali")
    assert d["yarimYakma"]["sonuc"] == "tamamlanmis" and k.yazma == ["yeni"] and k.kayit() == {}
    assert neden != "otomatik_kapali" or k.soru <= soru + 1, "otomatik yazım kapalıyken kartın belleği okundu"


@pytest.mark.parametrize("kilitli", ["unlink", "read_bytes"])
def test_KRITIK_Y876_karsilastirma_dosyasi_KILITLIYSE_saglam_kart_kapanmaz(k, kilitli):
    """Virüs tarayıcısı okunan dosyayı tutuyor: bu «bakılamadı» demektir, kartın eksik olduğunu göstermez."""
    k.kes = ["bitti"]
    k.ac()
    gercek = getattr(Path, kilitli)

    def _kilitli(yol, *a, **b):
        if yol.name == "karsilastirma.bin" and (kilitli == "read_bytes" or yol.exists()):
            raise PermissionError(13, "sahte: dosya kilitli", str(yol))
        return gercek(yol, *a, **b)

    k.mp.setattr(Path, kilitli, _kilitli)
    d = k.ac()
    assert d["yarimYakma"]["sonuc"] == "tamamlanmis" and k.kayit() == {} and k.yazma == ["yeni"]
    assert pencere.baslatma_engeli() == "" and k.ekran() == ("uyumlu", "yok")


def test_KRITIK_Y876_imaj_YOK_internet_YOK_yedekten_eski_yazilima_doner(k):
    k.kes = ["yarisi"]
    k.ac()
    _imajsiz(k)
    d = k.ac()
    assert k.bellek() == "eski" and k.yazma == ["yeni", "eski"] and d["yarimYakma"]["sonuc"] == "geri_donuldu"


# ══ b: yedek ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════


def _yedegi_boz(k, nasil: str) -> None:
    yol = Path(k.kayit()["yedek"])
    if nasil == "yok":
        yol.unlink()
    elif nasil == "yolu_yok":
        k.kayit_degistir(yedek=None)
    elif nasil == "kirpik":
        yol.write_bytes(yol.read_bytes()[:4000])
    elif nasil == "degismis":
        b = bytearray(yol.read_bytes())
        b[1234] ^= 1
        yol.write_bytes(b)
    elif nasil == "ozetsiz_bos":  # 2.4.5'in kaydı özet taşımaz; elektrik kesilince dosya sıfırla dolu kalabilir
        yol.write_bytes(bytes(16384))
        k.kayit_degistir(yedek_sha256=None)


BOZUK_YEDEK = ["yok", "yolu_yok", "kirpik", "degismis"]


@pytest.mark.parametrize(
    "nasil, evre", [*((n, "yarisi") for n in [*BOZUK_YEDEK, "ozetsiz_bos"]), ("ozetsiz_bos", "baslamadi")]
)
def test_KRITIK_Y876_SAGLAM_yedek_yoksa_karta_HIC_yazilmaz_destek_istenir(k, nasil, evre):
    k.kes = [evre]
    k.ac()
    _yedegi_boz(k, nasil)
    for _ in range(3):
        d = k.ac()
        assert k.yazma == ["yeni"], f"yedek {nasil}: karta yazıldı {k.yazma}"
        assert d["yarimYakma"]["sonuc"] == "basarisiz" and "[YEDEK_" in d["yarimYakma"]["ayrinti"], d["yarimYakma"]
        assert k.ekran() == ("basarisiz", "destek") and k.kayit(), "elle kurtarmanın kaydı silindi"
    assert pencere.baslatma_engeli() != "", "doğrulanmamış kartta bobin açık"


def _zorunlu(k) -> None:
    k.o.paketle(YENI_IMAJ, surum=YENI, onerilen=YENI, revizyon=2, uyumluluk=[{**KURAL[0], "firmwareMin": YENI}])


@pytest.mark.parametrize("zorunlu", [False, True])
@pytest.mark.parametrize("nasil", BOZUK_YEDEK)
def test_KRITIK_Y876_yazma_HIC_baslamamissa_yedek_kayipken_de_saglam_kart_ACILIR(k, nasil, zorunlu):
    """Kartın belleği yazmadan önceki hâliyle birebir aynı: kart sağlamdır, desteğe gerek yok. O açılışta karta yazılmaz; sonraki açılış
    yeni ve sağlam bir yedek alıp olağan güncellemeyi yapar."""
    if zorunlu:
        _zorunlu(k)
    k.kes = ["baslamadi"]
    k.ac()
    _yedegi_boz(k, nasil)
    d = k.ac()
    assert d["yarimYakma"] == {"sonuc": "geri_donuldu", "ayrinti": "YAZMA_BASLAMAMIS"} and k.kayit() == {}
    assert k.yazma == ["yeni"] and k.bellek() == "eski", f"yedek {nasil}: karta yazıldı {k.yazma}"
    assert pencere.baslatma_engeli() == "" and not d["istemciGeriAlinmali"]
    # Zorunlu güncellemesi bekleyen kartı uyum kapısı kapalı tutar; önerilende kart eski yazılımıyla çalışır.
    assert k.ekran() == (("basarisiz", "destek") if zorunlu else ("eski_surumle", "yok"))
    k.ac()
    assert k.yazma == ["yeni", "yeni"] and k.bellek() == "yeni" and k.ekran() == ("uyumlu", "yok")
    assert k.fm._yedek_sorunu({"yedek": str(max(k.kok.glob("pemf_yedek_*.bin"), key=os.path.getmtime))}) == ""


@pytest.mark.parametrize("neden", ["bellek_farkli", "okunamadi", "ozet_yok"])
def test_KRITIK_Y876_yedek_kayipken_bellek_AYNI_cikmazsa_kart_KAPALI_kalir(k, neden):
    k.kes = ["baslamadi"]
    k.ac()
    _yedegi_boz(k, "yok")
    okuma, gercek = [], k.o.sy.yedek_al
    k.mp.setattr(k.o.sy, "yedek_al", lambda *a: (okuma.append(1), gercek(*a))[1])
    if neden == "bellek_farkli":  # kart eski sürümü söylüyor ama açılış satırının ardındaki bir bayt başka
        k.kart.flash[len(ESKI_IMAJ) - 5] ^= 1
    elif neden == "ozet_yok":
        k.kayit_degistir(yedek_sha256=None)
    else:
        k.mp.setattr(k.o.sy, "yedek_al", lambda *_a: (okuma.append(1), (False, "sahte: okunamadı"))[1])
    k.ac()
    for _ in range(
        3
    ):  # okuma kartı yeniden başlatır, kart yine konuşur: her seferinde okunsaydı durmadan yeniden başlardı
        d = k.fm.acilis_denetimi(firmware_surum=k.surum(), stm_bagli=True, uygula=True, banner_kaynagi=k.kaynak)
        assert d["yarimYakma"]["sonuc"] == "basarisiz" and k.ekran() == ("basarisiz", "destek")
    assert len(okuma) == (0 if neden == "ozet_yok" else 1) and k.yazma == ["yeni"] and k.kayit()
    assert pencere.baslatma_engeli() != "", "doğrulanmamış kartta bobin açık"


def test_KRITIK_Y876_yazilip_GERI_ALINMIS_kartin_hakki_yenilenmez(k):
    """Bellek eski hâliyle aynı ama yazmalar gerçekten yapılmıştı: harcanan hak kalıcı kayda geçer (Y80)."""
    k.kes = ["yarisi", "yarisi", "bitti"]
    for _ in range(3):
        k.ac()
    _yedegi_boz(k, "yok")
    assert k.ac()["yarimYakma"] == {"sonuc": "geri_donuldu", "ayrinti": "YEDEK_ZATEN_KARTTA"} and k.kayit() == {}
    assert pencere.baslatma_engeli() == "" and k.ac()["onerilen"]["durum"] == k.fm.OD_BIRAKILDI
    assert k.yazma == ["yeni", "yeni", "eski"]


def test_KRITIK_Y876_ozetsiz_2_4_5_kaydi_dolu_yedekle_TAMAMLANIR(k):
    k.kes = ["yarisi"]
    k.ac()
    k.kayit_degistir(yedek_sha256=None)
    k.ac()
    assert k.bellek() == "yeni"


def test_KRITIK_Y876_yedek_ve_hak_karta_yazmadan_ONCE_diske_INER(k):
    """Elektrik kesilince önbellekteki kayıt kaybolur: hak yenilenir ya da yarım yazma hiç tanınmaz. Yazma başladığında üçü de diskte olmalı:
    yedeğin içeriği, kaydın içeriği, kaydın adı (geçici addan taşındıktan sonraki)."""
    inen: list[str] = []
    gercek = os.fsync

    def _fsync(fd):
        gercek(fd)
        boy = os.fstat(fd)
        inen.extend(y.name for y in k.kok.iterdir() if os.path.samestat(boy, y.stat()))

    k.mp.setattr(k.fm.os, "fsync", _fsync)
    gorulen: list[list[str]] = []
    alt = k.kart.yazmada
    k.kart.yazmada = lambda ikili: (gorulen.append(list(inen)), inen.clear(), alt(ikili))
    k.kes = ["yarisi", "yarisi", "yarisi"]
    for _ in range(3):
        k.ac()
    assert k.yazma == ["yeni", "yeni", "eski"]
    assert [(y["sayi"], y.get("geri", 0)) for y in k.yazarken] == [(1, 0), (2, 0), (2, 1)], (
        "hak yazmadan sonra düşülüyor"
    )
    yedek = Path(k.kayit()["yedek"]).name
    assert yedek in gorulen[0], "yedek diske inmeden karta yazıldı"
    for g in gorulen:
        gecici = [i for i, ad in enumerate(g) if ad.startswith("yarim_yakma") and ad.endswith(".tmp")]
        assert gecici and "yarim_yakma.json" in g[gecici[-1] :], f"kayıt diske inmeden karta yazıldı: {g}"
    assert all("son_yakma.json" in g for g in gorulen[:2]), "yeni yazılımın denemesi diske inmeden karta yazıldı"


def test_KRITIK_Y876_yedek_diske_INDIRILEMEZSE_karta_yazilmaz(k):
    def _fsync(_fd):
        raise OSError("sahte: disk")

    k.mp.setattr(k.fm.os, "fsync", _fsync)
    k.ac()
    assert k.yazma == [] and k.bellek() == "eski"


# ══ c: hak ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize("zorunlu", [False, True])
@pytest.mark.parametrize("evre", ["silindi", "kuyruk", "baslamadi"])
def test_KRITIK_Y876_her_acilis_yarida_kesilirse_HAK_biter_bir_daha_yazilmaz(k, evre, zorunlu):
    if zorunlu:
        _zorunlu(k)
    k.kes = [evre] * 20
    for _ in range(9):
        k.ac()
    assert k.yazma.count("yeni") <= k.fm.YAZMA_HAKKI and k.yazma.count("eski") <= k.fm.YAZMA_HAKKI, k.yazma
    n = len(k.yazma)
    k.kes = []
    d = k.ac()
    assert len(k.yazma) == n, "hak bittikten sonra yeniden yazıldı"
    if k.bellek() != "yarim":
        assert d["yarimYakma"] is None or d["yarimYakma"]["sonuc"] == "geri_donuldu", d
        return
    assert k.ekran() == ("basarisiz", "destek") and pencere.baslatma_engeli() != ""
    assert d["yarimYakma"]["ayrinti"] == f"[HAK_BITTI] {k.kayit()['yedek']}"


def test_KRITIK_Y876_geri_yazma_BITMISSE_dogrulanmadan_olen_program_bir_daha_YAZMAZ(k):
    k.kes = ["yarisi", "yarisi", "bitti"]
    for _ in range(3):
        k.ac()
    assert k.bellek() == "eski" and k.yazma == ["yeni", "yeni", "eski"]
    d = k.ac()
    assert k.yazma == ["yeni", "yeni", "eski"] and d["yarimYakma"]["sonuc"] == "geri_donuldu" and k.kayit() == {}
    assert pencere.baslatma_engeli() == "" and d["onerilen"]["durum"] == k.fm.OD_DENENDI
    assert k.ac()["onerilen"]["durum"] == k.fm.OD_BIRAKILDI, "iki kez kesilen yazma üçüncü kez denendi"


def test_KRITIK_Y876_hakki_biten_kartta_acilis_ekrani_KABLOYLA_oyalamaz(k):
    k.kes = ["silindi"] * 9
    for _ in range(6):
        k.ac()
    k.yeni_surec()
    k.sn = []
    k.olc()
    assert k.ekran() == ("basarisiz", "destek"), "bir daha yazılmayacak kart için «kendiliğinden tamamlanır» deniyor"
    k.fm.yarim_karti_onar(k.kaynak)
    assert k.ekran() == ("basarisiz", "destek")


def test_KRITIK_Y876_geri_donus_hakki_YAZILAMAZSA_karta_yazilmaz(k):
    k.kes = ["yarisi", "yarisi"]
    k.ac()
    k.ac()
    k.yeni_surec()
    gercek = k.fm._kayit_yaz

    def _dolu(kok, ad, veri):
        if "geri" in veri:
            raise OSError("sahte: disk dolu")
        gercek(kok, ad, veri)

    k.mp.setattr(k.fm, "_kayit_yaz", _dolu)
    assert k.fm.yarim_karti_onar(k.kaynak) is False
    assert k.yazma == ["yeni", "yeni"] and k.ekran() == ("basarisiz", "destek")


def _disk_dolu(k, dolu) -> None:
    """Kayıt yazılamaz (dolu disk / salt okunur dosya); `dolu(ad)` sorulur. Yeni süreçte de sürer."""
    gercek = os.replace

    def _replace(kaynak, hedef):
        if dolu(Path(hedef).name):
            raise PermissionError(13, "sahte: diske yazılamıyor")
        gercek(kaynak, hedef)

    k.mp.setattr(os, "replace", _replace)


def _yeni_yazilim_tutmaz(k) -> None:
    """Karta yazılan yeni yazılım geri okumada aynı çıkmaz → yakma akışı eski yazılıma kendisi döner."""
    gercek = k.o.sy.geri_oku
    k.mp.setattr(
        k.o.sy,
        "geri_oku",
        lambda cli, ikili, hedef: (
            (False, "sahte: tutmadı") if ikili.read_bytes() == YENI_IMAJ else gercek(cli, ikili, hedef)
        ),
    )


@pytest.mark.parametrize("zorunlu", [False, True])
def test_KRITIK_Y876_deneme_kaydi_YAZILAMIYORSA_karta_hic_yazilmaz(k, zorunlu):
    """Tutmayan yazma geri alınınca yarım kaydı silinir; deneme kaydı da yazılamazsa kart her açılışta yeniden yazılırdı."""
    if zorunlu:
        _zorunlu(k)
    _yeni_yazilim_tutmaz(k)
    _disk_dolu(k, lambda ad: ad == k.fm.SON_YAKMA_DOSYASI)
    for _ in range(4):
        d = k.ac()
        hata = (d["onerilen"] or {}).get("neden") or d["hata"]
        assert k.yazma == [] and f"[{k.o.sy.YARIM_KAYIT_YAZILAMADI}]" in hata, (k.yazma, hata)
    assert k.bellek() == "eski" and k.kayit() == {} and pencere.baslatma_engeli() == ""


@pytest.mark.parametrize("zorunlu, hak", [(False, 2), (True, 1)])
def test_KRITIK_Y876_disk_YAZMADAN_SONRA_dolarsa_da_hak_sayilir(k, zorunlu, hak):
    if zorunlu:
        _zorunlu(k)
    _yeni_yazilim_tutmaz(k)
    # Yalnız geri dönüşten sonraki sonuç kaydı yazılamaz; sonraki açılışta diskte yer vardır.
    _disk_dolu(k, lambda ad: ad == k.fm.SON_YAKMA_DOSYASI and k.yazma[-1:] == ["eski"] and not k.kayit())
    for _ in range(5):
        k.ac()
    assert k.yazma == ["yeni", "eski"] * hak, k.yazma


def _bozuk_yazilir(k) -> None:
    """Yeni yazılımın son baytları kartta tutmaz: geri okuma farkı görür, akış kendisi eski yazılıma döner."""
    gercek = k.o.sy.yak

    def _yak(cli, ikili):
        sonuc = gercek(cli, ikili)
        if ikili.read_bytes() == YENI_IMAJ:
            k.kart.flash[len(YENI_IMAJ) - 8 : len(YENI_IMAJ)] = b"\xff" * 8
        return sonuc

    k.mp.setattr(k.o.sy, "yak", _yak)


def _yakici_hatasi(k) -> None:
    """Yakıcı yeni yazılımda hata verir: önerilen yazmada eskiye dönüşü yönetici yapar."""
    _bozuk_yazilir(k)
    bozuk = k.o.sy.yak
    k.mp.setattr(
        k.o.sy,
        "yak",
        lambda cli, ikili: (bozuk(cli, ikili), (False, "sahte: yakıcı hatası"))[ikili.read_bytes() == YENI_IMAJ],
    )


def _geri_yazma_kesilir(k, evre: str) -> None:
    asil = k._yazmada

    def _yazmada(ikili):
        k.kes = [] if ikili.read_bytes() == YENI_IMAJ else [evre]
        asil(ikili)

    k.kart.yazmada = _yazmada


@pytest.mark.parametrize("zorunlu", [False, True])
@pytest.mark.parametrize("evre", ["silindi", "kuyruk"])
@pytest.mark.parametrize("tutmaz", [_bozuk_yazilir, _yakici_hatasi])
def test_KRITIK_Y876_eskiye_donus_HER_SEFERINDE_kesilirse_en_cok_iki_yeni_iki_eski_yazilir(k, tutmaz, evre, zorunlu):
    """Sahip 02-01-2027: en çok iki yeni + iki eski yazma. Yazma akışının kendi geri dönüşü sayılmıyordu (ölçüldü: 2 yeni + 4 eski)."""
    if zorunlu:
        _zorunlu(k)
    tutmaz(k)
    _geri_yazma_kesilir(k, evre)
    for _ in range(7):
        k.ac()
    assert sorted(k.yazma) == ["eski", "eski", "yeni", "yeni"], k.yazma
    diskte = [d.get("geri") for ad, d in zip(k.yazma, k.yazarken, strict=True) if ad == "eski"]
    assert diskte == [1, 2], f"hak karta yazmadan ÖNCE diske inmedi: {diskte}"
    k.kart.yazmada = k._yazmada
    k.kes = []
    d = k.ac()
    assert len(k.yazma) == 4 and d["yarimYakma"]["ayrinti"].startswith("[HAK_BITTI]"), (k.yazma, d["yarimYakma"])
    assert k.kayit()["geri"] == 2 and k.ekran() == ("basarisiz", "destek") and pencere.baslatma_engeli() != ""


@pytest.mark.parametrize("zorunlu", [False, True])
def test_KRITIK_Y876_tutmayan_yazmadan_sonra_KESILMEYEN_donus_karti_eski_yazilimla_calistirir(k, zorunlu):
    if zorunlu:
        _zorunlu(k)
    _bozuk_yazilir(k)
    k.ac()
    assert k.yazma == ["yeni", "eski"] and k.yazarken[1]["geri"] == 1
    assert k.bellek() == "eski" and k.kayit() == {} and pencere.baslatma_engeli() == ""


@pytest.mark.parametrize("tutmaz, sonraki", [(_bozuk_yazilir, ["yeni", "eski"]), (_yakici_hatasi, ["yeni", "eski"])])
def test_KRITIK_Y876_donus_hakki_KAYDEDILEMEZSE_eski_yazilim_yazilmaz_yer_acilinca_TAMAMLANIR(k, tutmaz, sonraki):
    tutmaz(k)
    dolu = [True]
    _disk_dolu(k, lambda ad: ad == k.fm.YARIM_YAKMA_DOSYASI and k.yazma[-1:] == ["yeni"] and dolu[0])
    k.ac()
    assert k.yazma == ["yeni"] and k.kayit()["sayi"] == 1 and pencere.baslatma_engeli() != "", k.yazma
    dolu[0] = False
    k.ac()
    assert k.yazma == ["yeni", *sonraki] and k.bellek() == "eski", k.yazma
    assert k.kayit() == {} and pencere.baslatma_engeli() == ""


@pytest.mark.parametrize("tutar", [False, True])
def test_KRITIK_Y876_donus_hakki_BITMISKEN_yinelenen_yeni_yazilim_tutmazsa_UCUNCU_eski_yazilmaz(k, tutar):
    """İmaj yokken iki geri dönüş de kesildi; imaj gelince kalan yeni yazma hakkı karta yine şans verir."""
    k.kes = ["yarisi"] * 3
    k.ac()
    _imajsiz(k)
    k.ac()
    k.ac()
    assert k.yazma == ["yeni", "eski", "eski"] and k.kayit()["geri"] == 2
    k.o.paketle(YENI_IMAJ, surum=YENI, onerilen=YENI, revizyon=2)
    if not tutar:
        _bozuk_yazilir(k)
    k.ac()
    assert k.yazma == ["yeni", "eski", "eski", "yeni"], k.yazma
    if tutar:
        assert k.bellek() == "yeni" and k.kayit() == {} and pencere.baslatma_engeli() == ""
    else:
        assert k.ekran() == ("basarisiz", "destek") and pencere.baslatma_engeli() != "" and k.kayit()["sayi"] == 2


def _sirayla(k, olaylar: str, acilis: int = 9) -> None:
    """Her harf sıradaki karta yazmanın sonu: `y` / `e` (yeni / eski) tam yazılır, `Y` / `E` yarıda kesilir, `-`: o açılışta imaj ve internet yok."""
    imaj = k.o.dizin / "firmware-images" / "kart.bin"
    yeni = [h for h in olaylar if h in "yY"]
    eski = [h for h in olaylar if h in "eE"]
    asil = k._yazmada

    def _yazmada(ikili):
        sira = yeni if ikili.read_bytes() == YENI_IMAJ else eski
        k.kes = ["yarisi"] if sira and sira.pop(0).isupper() else []
        asil(ikili)

    k.kart.yazmada = _yazmada
    for h in olaylar.replace("y", "").replace("Y", "").replace("e", "").replace("E", "").ljust(acilis, "+"):
        if h == "-":
            imaj.rename(k.kok / "sakla.bin")
        k.ac()
        if h == "-":
            (k.kok / "sakla.bin").rename(imaj)


@pytest.mark.parametrize("tutmaz", [_bozuk_yazilir, _yakici_hatasi])
@pytest.mark.parametrize(
    "olaylar, sonuc",
    [
        ("ee", "eski"),  # hiç kesilmez
        ("eE", "yarim"),  # ilk dönüş tamam, ikincisi kesilir: üçüncü eski yazılmaz (ölçülen `yeyee`)
        ("Ee", "eski"),
        ("EE", "yarim"),
        ("YEe+-", "eski"),
        ("Ee+-", "eski"),  # dönüş kesildi, imajsız açılış tamamladı: hakkı biten karta yeni yazılmaz (ölçülen `yeeye`)
        ("EE+-", "yarim"),
        ("YEE+--", "yarim"),
        ("YeE+-", "yarim"),
    ],
)
@pytest.mark.parametrize("zorunlu", [False, True])
def test_KRITIK_Y883_hangi_sirayla_kesilirse_kesilsin_karta_en_cok_iki_yeni_iki_eski_yazilir(
    k, zorunlu, olaylar, sonuc, tutmaz
):
    """Sahip (Y883): aynı karta aynı yazılım için en çok iki yeni + iki eski yazma; denemeler arasında da sıfırlanmaz."""
    if zorunlu:
        _zorunlu(k)
    tutmaz(k)
    _sirayla(k, olaylar)
    assert k.yazma.count("yeni") <= 2 and k.yazma.count("eski") <= 2, k.yazma
    assert (pencere.baslatma_engeli() == "") == (k.bellek() == "eski"), (k.bellek(), pencere.baslatma_engeli())
    if not zorunlu:
        assert k.bellek() == sonuc, (k.bellek(), k.yazma)


def test_KRITIK_Y883_donus_hakki_biten_CALISAN_karta_yeni_yazilim_yazilmaz_bobin_acik(k):
    """İki dönüş de harcandı, kart eski yazılımıyla çalışıyor: yeni yazma tutmazsa geri dönülemezdi. Kural zorunlu olsa da yazılmaz."""
    _bozuk_yazilir(k)
    _sirayla(k, "Ee+-", acilis=2)
    yazilan = ["yeni", "eski", "eski"]
    assert k.yazma == yazilan and k.bellek() == "eski" and pencere.baslatma_engeli() == ""
    # onarılan kart yeniden başladı, aynı program onu denetliyor
    k.fm.acilis_denetimi(firmware_surum=k.surum(), stm_bagli=True, uygula=True, banner_kaynagi=k.kaynak)
    assert k.ekran() == ("eski_surumle", "destek") and k.yazma == yazilan
    d = k.ac()
    assert d["onerilen"]["durum"] == k.fm.OD_BIRAKILDI and d["istemciGeriAlinmali"] is False, d["onerilen"]
    _zorunlu(k)
    assert "(Y80)" in k.ac()["hata"] and k.yazma == yazilan and pencere.baslatma_engeli() == ""


@pytest.mark.parametrize(
    "zorunlu, onceki, yazilan",
    [
        (False, {}, ["yeni", "eski"]),  # sayı taşımayan eski kayıt: bir yeni yazma
        (False, {"sayi": 2}, []),
        (True, {"sayi": 2, "onerilen": True}, []),  # 2.4.5'in kaydı: eski yazma sayısı yok
        (True, {"sayi": 1, "onerilen": True}, ["yeni", "eski"]),
    ],
)
def test_KRITIK_Y883_onceki_surumun_deneme_kaydi_da_sayilir(k, zorunlu, onceki, yazilan):
    if zorunlu:
        _zorunlu(k)
    _bozuk_yazilir(k)
    deneme = {"sha256": _ozet(YENI_IMAJ), "hedef": YENI, "kart": TEK_SN, "kod": 15, **onceki}
    k.fm._kayit_yaz(k.kok, k.fm.SON_YAKMA_DOSYASI, {**deneme, "denemeler": [deneme]})
    for _ in range(4):
        k.ac()
    assert k.yazma == yazilan and k.bellek() == "eski"


@pytest.mark.parametrize("an", ["dönüş biter bitmez", "kayıt silinince"])
def test_KRITIK_Y883_donus_sayisi_program_SONUCU_yazamadan_olse_de_durur(k, an):
    """Yarım kaydı silinip sonuç henüz yazılmamışken ölen program: sayı, karta yazmadan önce açılan denemede durur."""
    _bozuk_yazilir(k)
    k.yeni_surec()
    asil_sil, asil_ac = k.fm._kayit_sil, k.yeni_surec

    def _sil(kok, ad):
        if an == "kayıt silinince":
            asil_sil(kok, ad)
        raise _Oldu

    k.mp.setattr(k.fm, "_kayit_sil", _sil)
    k.yeni_surec = lambda: None
    k.ac()
    k.yeni_surec = asil_ac
    denemeler = k.fm._kayit_oku(k.kok, k.fm.SON_YAKMA_DOSYASI)["denemeler"]
    assert k.yazma == ["yeni", "eski"] and [(d["sayi"], d["geri"]) for d in denemeler] == [(1, 1)]
    _geri_yazma_kesilir(k, "yarisi")
    for _ in range(5):
        k.ac()
    assert k.yazma.count("yeni") <= 2 and k.yazma.count("eski") == 2, k.yazma


@pytest.mark.parametrize("onceki, kalan", [(1, ["yeni", "eski"]), (2, [])])
def test_KRITIK_Y883_onerilen_yazma_ZORUNLUYA_donunce_sayac_sifirlanmaz(k, onceki, kalan):
    """Önerilen deneme zorunlu yazmayı kapatmaz (INC4) ama hak ortaktır: toplam en çok iki yeni."""
    _bozuk_yazilir(k)
    for _ in range(onceki):
        k.ac()
    assert k.yazma == ["yeni", "eski"] * onceki
    _zorunlu(k)
    for _ in range(4):
        d = k.ac()
    assert k.yazma == ["yeni", "eski"] * onceki + kalan, k.yazma
    assert "(Y80)" in d["hata"] and k.bellek() == "eski"


@pytest.mark.parametrize("zorunlu", [False, True])
def test_KRITIK_Y883_iki_yazilim_arasinda_gidip_gelince_sayac_sifirlanmaz(k, zorunlu):
    """Araya başka yazılım girince önceki bir kez daha denenir (Y483); her biri yine en çok iki kez yazılır."""
    imajlar, yazilan = {YENI: YENI_IMAJ, "2.6": _imaj("2.6", 3)}, []
    asil, tam = k._yazmada, k.o.sy.geri_oku

    def _yazmada(ikili):
        yazilan.append(next((s for s, i in imajlar.items() if i == ikili.read_bytes()), "eski"))
        asil(ikili)

    k.kart.yazmada = _yazmada
    k.mp.setattr(
        k.o.sy, "geri_oku", lambda cli, i, h: (False, "sahte") if i.read_bytes() in imajlar.values() else tam(cli, i, h)
    )
    for tur, surum in enumerate([YENI, "2.6"] * 4):
        kural = {**KURAL[0], "firmwareMin": surum} if zorunlu else KURAL[0]
        k.o.paketle(imajlar[surum], surum=surum, onerilen=surum, revizyon=tur + 2, uyumluluk=[kural])
        k.ac()
    assert yazilan == [YENI, "eski", "2.6", "eski"] * 2 and k.bellek() == "eski", yazilan


def test_KRITIK_Y876_araya_giren_YAZILMAYAN_deneme_harcanan_hakki_yenilemez(k):
    """Sonucu kaydedilemeyen yazmadan sonra bir açılışta yedek alınamıyor (karta yazılmıyor): önceki yazma yine sayılır."""
    _yeni_yazilim_tutmaz(k)
    _disk_dolu(k, lambda ad: ad == k.fm.SON_YAKMA_DOSYASI and k.yazma[-1:] == ["eski"] and not k.kayit())
    gercek, acilis = k.o.sy.yedek_al, [0]
    k.mp.setattr(k.o.sy, "yedek_al", lambda *a: (False, "sahte: okunamadı") if acilis[0] % 2 else gercek(*a))
    for acilis[0] in range(8):
        k.ac()
    assert k.yazma == ["yeni", "eski"] * k.fm.YAZMA_HAKKI, k.yazma


@pytest.mark.parametrize("zorunlu", [False, True])
def test_KRITIK_Y876_kaydi_diske_INMEYEN_ve_yazilmayan_deneme_hak_harcamaz(k, zorunlu):
    """Kayıt yerine geçti ama diske indirilemedi → karta yazılmadı; sonraki açılışta olağan güncelleme yapılır."""
    if zorunlu:
        _zorunlu(k)
    gercek = k.fm._diske_indir

    def _indir(yol):
        if yol.name == k.fm.SON_YAKMA_DOSYASI:
            raise OSError("sahte: disk")
        gercek(yol)

    with k.mp.context() as m:
        k.yeni_surec()
        k.fm.kart_takildi()
        m.setattr(k.fm, "_diske_indir", _indir)
        k.fm.acilis_denetimi(firmware_surum=k.surum(), stm_bagli=True, uygula=True, banner_kaynagi=k.kaynak)
    assert k.yazma == [] and not (k.kok / "son_yakma.json").exists()
    k.ac()
    assert k.yazma == ["yeni"] and k.ekran() == ("uyumlu", "yok")


@pytest.mark.parametrize("onceki", ["2.4.5", "2.4.6"])
@pytest.mark.parametrize("zorunlu", [False, True])
def test_KRITIK_Y876_yarida_kesilip_tutmayan_yazmanin_haklari_kayit_YAZILAMASA_da_biter(k, zorunlu, onceki):
    """Yarıda kesildi, yinelenince de tutmadı ve sonuç kaydedilemedi: iki hak da harcanmıştır."""
    if zorunlu:
        _zorunlu(k)
    k.kes = ["yarisi"]
    k.ac()
    if onceki == "2.4.5":  # yazmadan önce denemeyi kaydetmiyordu
        (k.kok / "son_yakma.json").unlink()
    _yeni_yazilim_tutmaz(k)
    _disk_dolu(k, lambda ad: ad == k.fm.SON_YAKMA_DOSYASI and k.yazma[-1:] == ["eski"])
    for _ in range(4):
        d = k.ac()
    assert k.yazma == ["yeni", "yeni", "eski"] and k.bellek() == "eski", k.yazma
    assert "(Y80)" in d["hata"] if zorunlu else d["onerilen"]["durum"] == k.fm.OD_BIRAKILDI
    assert pencere.baslatma_engeli() == ""


@pytest.mark.parametrize("zorunlu", [False, True])
@pytest.mark.parametrize("evre", [None, "yarisi", "bitti"])
def test_KRITIK_Y876_hedefe_ulasan_yazma_deneme_kaydi_BIRAKMAZ(k, evre, zorunlu):
    """Kalsaydı aynı yazılım o karta bir daha kendiliğinden yazılmazdı. Başka kartın ve başka yazılımın sonuçlanmış denemesi durur (Y80)."""
    if zorunlu:
        _zorunlu(k)
    baska = {"sha256": _ozet(YENI_IMAJ), "kart": BASKA_SN, "kod": "YAKMA_HATASI", "sayi": 2}
    k.kok.mkdir(exist_ok=True)
    tutmayan = {"sha256": "ab" * 32, "kart": TEK_SN, "kod": "YAKMA_HATASI", "sayi": 1}
    (k.kok / "son_yakma.json").write_text(json.dumps({**baska, "denemeler": [tutmayan, baska]}), encoding="utf-8")
    k.kes = [evre] if evre else []
    for _ in range(2):
        k.ac()
    assert k.bellek() == "yeni" and k.kayit() == {}
    kayit = json.loads((k.kok / "son_yakma.json").read_text(encoding="utf-8"))
    assert {a: kayit[a] for a in baska} == baska and kayit["denemeler"] == [tutmayan, baska]


def test_Y876_biten_yazmanin_kaydi_KALDIRILAMAZSA_kart_yine_calisir(k, caplog):
    baska = {"sha256": "ab" * 32, "kart": BASKA_SN, "kod": "YAKMA_HATASI", "sayi": 1}
    k.kok.mkdir(exist_ok=True)
    (k.kok / "son_yakma.json").write_text(json.dumps(baska), encoding="utf-8")
    _disk_dolu(k, lambda ad: ad == k.fm.SON_YAKMA_DOSYASI and bool(k.yazma))
    k.ac()
    assert k.ekran() == ("uyumlu", "yok") and pencere.baslatma_engeli() == ""
    assert "biten kart yazmasının kaydı kaldırılamadı" in caplog.text
    k.ac()
    assert k.yazma == ["yeni"]


def test_KRITIK_Y876_yarim_kartin_hakki_YAZILAMAZSA_kart_durmadan_yeniden_BASLATILMAZ(k):
    """Karta her soru onu yeniden başlatır, kart yine açılış satırını basar ve denetim baştan koşar: bir kez denenir, sonra sorulmaz."""
    k.kes = ["baslamadi"]
    k.ac()
    _disk_dolu(k, lambda ad: ad.endswith(".json"))
    k.ac()
    komut, gercek = [], k.o.sy._kos
    k.mp.setattr(k.o.sy, "_kos", lambda *a, **b: (komut.append(a[1]), gercek(*a, **b))[1])
    for _ in range(3):
        d = k.fm.acilis_denetimi(firmware_surum=k.surum(), stm_bagli=True, uygula=True, banner_kaynagi=k.kaynak)
        assert d["yarimYakma"]["sonuc"] == "basarisiz" and k.ekran() == ("basarisiz", "destek")
    assert komut == [] and k.yazma == ["yeni"] and k.kayit()["sayi"] == 1
    assert pencere.baslatma_engeli() != ""


def test_KRITIK_Y876_susan_yarim_kartin_hakki_YAZILAMAZSA_bobin_KAPALI_kalir(k):
    k.kes = ["yarisi"]
    k.ac()
    _disk_dolu(k, lambda ad: ad.endswith(".json"))
    k.ac()
    assert k.yazma == ["yeni"] and k.ekran() == ("basarisiz", "destek") and pencere.baslatma_engeli() != ""


# ══ b2: veri klasörü taşındı ══════════════════════════════════════════════════════════════════════════════════════════════════


def _tasi(k, yazili: str | None = None) -> Path:
    """Kayıt yedeği eski yeriyle yazmıştı; dosya bugünkü veri klasöründe. Gerçek yolunu döndürür."""
    yol = Path(k.kayit()["yedek"])
    k.kayit_degistir(yedek=yazili or f"Q:\\Eski Veri\\firmware_yedek\\{yol.name}")
    return yol


@pytest.mark.parametrize("ozetli", [True, False])
@pytest.mark.parametrize("imajli, sonuc", [(True, "tamamlandi"), (False, "geri_donuldu")])
def test_KRITIK_Y876_veri_klasoru_TASINSA_da_yedek_adiyla_bulunur_kart_onarilir(k, imajli, sonuc, ozetli):
    k.kes = ["yarisi"]
    k.ac()
    _tasi(k)
    if not ozetli:  # 2.4.5 ve öncesinin kaydı
        k.kayit_degistir(yedek_sha256=None)
    if not imajli:
        _imajsiz(k)
    assert k.ac()["yarimYakma"]["sonuc"] == sonuc and k.bellek() == ("yeni" if imajli else "eski")
    assert pencere.baslatma_engeli() == ""


@pytest.mark.parametrize("klasordeki", ["baska", "yok"])
def test_KRITIK_Y876_veri_klasorundeki_yedek_TUTMUYORSA_kayittaki_yol_kullanilir(k, tmp_path, klasordeki):
    k.kes = ["yarisi"]
    k.ac()
    yol = Path(k.kayit()["yedek"])
    eski_yer = tmp_path / "eski" / yol.name
    eski_yer.parent.mkdir()
    eski_yer.write_bytes(yol.read_bytes())
    _tasi(k, str(eski_yer))
    if klasordeki == "baska":
        _yedegi_boz_yerinde(yol)
    else:
        yol.unlink()
    _imajsiz(k)
    assert k.ac()["yarimYakma"]["sonuc"] == "geri_donuldu" and k.bellek() == "eski"


def test_Y876_ozetsiz_eski_kayitta_once_BUGUNKU_veri_klasorundeki_yedek_kullanilir(k, tmp_path):
    k.kok.mkdir(exist_ok=True)
    (tmp_path / "eski").mkdir()
    for yer in (k.kok, tmp_path / "eski"):
        (yer / "y.bin").write_bytes(ESKI_IMAJ)
    assert k.fm._yedek_bul({"yedek": str(tmp_path / "eski" / "y.bin")}) == (k.kok / "y.bin", "")


@pytest.mark.parametrize("nasil, kod", [("yok", "YEDEK_OKUNAMADI"), ("degismis", "YEDEK_BOZUK"), ("bos", "YEDEK_BOS")])
def test_KRITIK_Y876_tasinan_klasordeki_yedek_SAGLAM_degilse_karta_yazilmaz(k, nasil, kod):
    k.kes = ["yarisi"]
    k.ac()
    yol = _tasi(k)
    if nasil == "yok":
        yol.unlink()
    elif nasil == "degismis":
        _yedegi_boz_yerinde(yol)
    else:
        yol.write_bytes(b"\xff" * 16384)
        k.kayit_degistir(yedek_sha256=None)
    assert f"[{kod}]" in k.ac()["yarimYakma"]["ayrinti"]
    assert k.yazma == ["yeni"] and k.ekran() == ("basarisiz", "destek") and pencere.baslatma_engeli() != ""


def _yedegi_boz_yerinde(yol: Path) -> None:
    b = bytearray(yol.read_bytes())
    b[1234] ^= 1
    yol.write_bytes(b)


# ══ c2: ekran ve başlatma reddi aynı çareyi söyler ════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize(
    "dil, kablo, destek",
    [("tr", "USB kablosunu çıkarıp", "Teknik desteği arayın."), ("en", "USB cable", "Call technical support.")],
)
def test_KRITIK_Y876_onarilamayan_kartta_baslatma_reddi_KABLOYLA_oyalamaz(k, dil, kablo, destek):
    k.kes = ["yarisi"]
    k.ac()
    k.yeni_surec()
    k.fm._yarim_isaretle(True)
    k.fm._yarim_ekrani()
    metin = pencere.baslatma_engeli(dil)
    assert k.ekran()[1] == "kabloyu_tak" and kablo in metin and destek not in metin
    _yedegi_boz(k, "yok")
    k.ac()
    metin = pencere.baslatma_engeli(dil)
    assert k.ekran()[1] == "destek" and destek in metin and kablo not in metin, metin


def test_Y876_destek_caresi_kart_SAGLAM_cikinca_biter_sonraki_yarim_kartta_kablo_soylenir():
    pencere.yarim_isaretle(True)
    pencere.yarim_caresi(destek=True)
    assert pencere.baslatma_engeli("tr") == pencere.YARIM_ENGELI_DESTEK
    pencere.yarim_isaretle(False)
    assert pencere.baslatma_engeli("tr") == ""
    pencere.yarim_isaretle(True)
    assert pencere.baslatma_engeli("tr") == pencere.YARIM_ENGELI


def test_KRITIK_Y876_katalog_okunamazsa_da_red_DOGRU_careyi_soyler(k, monkeypatch):
    k.kes = ["yarisi"]
    k.ac()
    _yedegi_boz(k, "yok")
    k.ac()
    monkeypatch.setattr(pencere.ceviri, "t", lambda *_a, **_k: "")
    assert pencere.baslatma_engeli() == pencere.YARIM_ENGELI_DESTEK != pencere.YARIM_ENGELI


# ══ d: hangi kart ═════════════════════════════════════════════════════════════════════════════════════════════════════════════


def test_KRITIK_Y876_STLINK_takili_degilse_yazilmaz_sonradan_takilinca_TAMAMLANIR(k):
    k.kes = ["yarisi"]
    k.ac()
    k.sn = []
    k.ac()
    k.olc()
    assert k.yazma == ["yeni"] and k.ekran() == ("yarim_kaldi", "kabloyu_tak")
    k.sn = [TEK_SN]
    assert k.fm.yarim_karti_onar(k.kaynak) is True and k.bellek() == "yeni"


@pytest.mark.parametrize(
    "hal, beklenen",
    [
        ("takili_degil", ("yarim_kaldi", "kabloyu_tak")),
        ("kilitli", ("guncellenecek", "kilidi_ac")),
        ("gizli_kilitli", ("guncellenecek", "kilidi_ac")),
        ("yedeksiz", ("basarisiz", "destek")),
    ],
)
def test_Y876_kaydi_yalniz_KENDI_dosyasinda_duran_kart_icin_ekran_dogru_yere_gonderir(k, hal, beklenen):
    """İki kart kullanan klinik: ilk kartın kaydı `yarim_yakma_<SN>.json`'a ayrılmıştır, ortak dosya yoktur."""
    k.kes = ["yarisi"]
    k.ac()
    if hal == "yedeksiz":
        _yedegi_boz(k, "yok")
    elif hal == "gizli_kilitli":  # kart değiştirildi, artık ekranda söylenmiyor
        k.kayit_degistir(gosterme=True)
    os.replace(k.kok / "yarim_yakma.json", k.kok / k.fm.YARIM_YAKMA_AYRIK.format(TEK_SN))
    k.sn = []
    k.yeni_surec()
    if "kilitli" in hal:
        k.mp.setattr(k.fm, "guvenlik_engeli", lambda: (k.fm.EY_KILIT, "sahte: ACİL DURDUR kilidi"))
    if hal != "gizli_kilitli":
        k.olc()
        assert k.ekran() == beklenen
    k.mp.setattr(k.fm, "_stlink_sayisi", lambda: 0)
    assert k.fm.yarim_karti_onar(k.kaynak) is False
    assert k.ekran() == beklenen and k.yazma == ["yeni"]


def test_KRITIK_Y876_baska_kart_ve_IKI_kart_takiliyken_yazilmaz(k):
    k.kes = ["yarisi"]
    k.ac()
    for takili in ([BASKA_SN], [TEK_SN, BASKA_SN], [BASKA_SN, "0670FF111111111111111111"]):
        k.sn = takili
        k.ac()
        assert k.yazma == ["yeni"] and k.ekran()[0] != "guncelleniyor", f"{takili} takılıyken yazıldı"
    assert k.kayit()["sayi"] == 1 and "geri" not in k.kayit(), "yazılmayan kartın hakkı harcandı"


def test_KRITIK_Y876_ayni_saniyede_yazilan_BASKA_kart_ilk_kartin_yedegini_EZMEZ(k):
    """Yedeğin adı saniyeye kadardır; bilgisayarın saati geri gidince de aynı ad çıkar."""
    k.mp.setattr(k.o.sy.time, "strftime", lambda *_a: "20270102_000000")
    k.kes = ["silindi", "silindi"]
    k.ac()
    ilk = k.kayit()
    k.sn = [BASKA_SN]
    k.kart.flash[:] = ESKI_IMAJ[:-1] + b"\x07" + b"\xff" * (16384 - len(ESKI_IMAJ))  # başka kartın kendi yazılımı
    k.ac()
    assert k.yazma == ["yeni", "yeni"] and k.kayit()["kart"] == BASKA_SN and k.kayit()["yedek"] != ilk["yedek"]
    assert k.fm._yedek_sorunu(ilk) == "" and k.fm._yedek_sorunu(k.kayit()) == ""


def test_KRITIK_Y876_iki_kart_takiliyken_kartlar_her_yoklamada_yeniden_BASLATILMAZ(k):
    """Numara sormak bütün kartları yeniden başlatır: 3 sn'de bir sorulursa yanındaki sağlam kart el sıkışamaz."""
    k.kes = ["yarisi"]
    k.ac()
    k.sn = [TEK_SN, BASKA_SN]
    k.yeni_surec()
    k.mp.setattr(k.fm, "_stlink_sayisi", lambda: len(k.sn))
    soru = k.soru
    for _ in range(4):
        assert k.fm.yarim_karti_onar(k.kaynak, 30.0) is False
    assert k.soru == soru + 1
    k.sn = [TEK_SN]  # öteki çıkarıldı
    k.fm._sessiz["t"] -= 30
    assert k.fm.yarim_karti_onar(k.kaynak, 30.0) is False, "ilk görülen sessiz kart beklenmeden yazıldı"
    k.fm._sessiz["t"] -= 30
    assert k.fm.yarim_karti_onar(k.kaynak, 30.0) is True and k.bellek() == "yeni"


# ══ güvenlik ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize("engel", ["seans", "kilit"])
@pytest.mark.parametrize("evre", ["yarisi", "kuyruk", "baslamadi"])
def test_KRITIK_Y876_seans_ya_da_KILIT_varken_ne_yazilir_ne_karta_sorulur(k, evre, engel):
    k.kes = [evre]
    k.ac()
    k.cihaz.kilit["kapali"] = engel == "kilit"
    k.cihaz.mp.setitem(k.cihaz.api._active_session, "is_active", engel == "seans")
    soru = k.soru
    k.ac()
    assert k.yazma == ["yeni"] and k.soru == soru and k.kayit()["sayi"] == 1, (
        "engel varken karta gidildi ya da hak harcandı"
    )
    k.cihaz.kilit["kapali"] = False
    k.cihaz.mp.setitem(k.cihaz.api._active_session, "is_active", False)
    k.ac()
    assert k.bellek() == "yeni"


@pytest.mark.parametrize("an", ["okumadan_once", "okurken"])
def test_KRITIK_Y876_karsilastirma_sirasinda_kapanan_KILIT_kaydi_SILDIRMEZ(k, an):
    k.kes = ["kuyruk"]
    k.ac()
    gercek = k.o.sy.stlink_sec

    def _sec(cli, sn=None):
        if an == "okumadan_once" or sn:  # numara karşılaştırmadan önce de (sn yok), karşılaştırırken de sorulur
            k.cihaz.kilit["kapali"] = True
        return gercek(cli, sn)

    with k.mp.context() as m:
        m.setattr(k.o.sy, "stlink_sec", _sec)
        k.ac()
    assert k.kayit()["sayi"] == 1 and k.yazma == ["yeni"] and k.ekran() == ("guncellenecek", "kilidi_ac")
    assert pencere.baslatma_engeli() != "", "belleği doğrulanmamış kartta bobin açıldı"


@pytest.mark.parametrize("evre", ["yarisi", "kuyruk"])
def test_KRITIK_Y876_onarim_boyunca_bobin_KAPALI_ve_ekran_YAZILIYOR_der(k, evre):
    k.kes = [evre]
    k.ac()
    gorulen = []
    alt = k.kart.yazmada
    k.kart.yazmada = lambda ikili: (gorulen.append((pencere.baslatma_engeli(), k.ekran()[0])), alt(ikili))
    k.ac()
    assert [e for _, e in gorulen] == ["guncelleniyor"] and gorulen[0][0], gorulen
    assert pencere.baslatma_engeli() == ""


def test_KRITIK_Y876_otomatik_yazim_KAPALIYSA_yarim_karta_dokunulmaz(k):
    k.kes = ["baslamadi"]
    k.ac()
    d = k.ac(uygula=False)
    assert k.yazma == ["yeni"] and d["yarimYakma"]["sonuc"] == "elle"


def test_KRITIK_Y876_yarim_kart_TAKILINCA_denetim_bitmeden_bobin_ACILMAZ(k):
    k.kes = ["kuyruk"]
    k.ac()
    k.yeni_surec()
    pencere.yarim_isaretle(False)
    k.fm.kart_takildi()
    assert pencere.baslatma_engeli() != "", "kart konuştu, belleği henüz karşılaştırılmadı ama bobin açık"


def test_KRITIK_Y876_geri_yazma_boyunca_pencere_komutlar_arasinda_da_KAPANMAZ(k):
    k.kes = ["yarisi", "yarisi"]
    k.ac()
    k.ac()
    gorulen, alt = [], k.kaynak.bekle
    k.kaynak = k.o.sy.BannerKaynagi(
        isaret=lambda: 0, bekle=lambda i, s: (gorulen.append((pencere.acik_mi(), k.yazma[-1])), alt(i, s))[1]
    )
    k.ac()
    assert gorulen == [(True, "eski")] and k.bellek() == "eski" and pencere.acik_mi() is False


@pytest.mark.parametrize("an", ["stlink_sec", "yedekten_geri_don"], ids=["kart_secilirken", "yazma_baslarken"])
def test_KRITIK_Y876_geri_yazmadan_hemen_once_kapanan_KILIT_hakki_harcamaz(k, an):
    k.kes = ["yarisi", "silindi"]
    k.ac()
    k.ac()
    gercek = getattr(k.o.sy, an)

    def _kapat(*a, **s):
        k.cihaz.kilit["kapali"] = True
        return gercek(*a, **s)

    with k.mp.context() as m:
        m.setattr(k.o.sy, an, _kapat)
        k.ac()
    assert k.yazma == ["yeni", "yeni"] and "geri" not in k.kayit() and k.ekran() == ("guncellenecek", "kilidi_ac")
    k.cihaz.kilit["kapali"] = False
    k.ac()
    assert k.bellek() == "eski" and k.kayit() == {}


def test_KRITIK_Y876_karsilastirma_KENDI_kartini_okur_sonra_yeniden_baslatir(k):
    """Numara sorulduktan sonra ikinci kart takıldı: okunan yine ilk karttır. Okuma işlemciyi durdurabilir → kart yeniden başlatılır."""
    k.kes = ["kuyruk"]
    k.ac()
    komut, secilen = [], []
    alt, sec = k.o.sy._kos, k.o.sy.stlink_sec

    def _sec(cli, sn=None):
        sonuc = sec(cli, sn)
        secilen.append((sn, sonuc[0]))
        k.sn = [TEK_SN, BASKA_SN]
        return sonuc

    k.mp.setattr(k.o.sy, "stlink_sec", _sec)
    k.mp.setattr(k.o.sy, "_kos", lambda cli, a, timeout=300.0: (komut.append(list(a)), alt(cli, a, timeout))[1])
    assert k.ac()["yarimYakma"]["sonuc"] == "tamamlandi" and k.bellek() == "yeni"
    assert secilen[:2] == [(None, TEK_SN), (TEK_SN, TEK_SN)]
    oku = next(i for i, a in enumerate(komut) if "-r" in a)
    assert "-rst" in komut[oku + 1], f"okunan kart yeniden başlatılmadı: {komut[oku + 1]}"

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KF-5 (2.4.5 incelemesi) — kullanıcı adında bu Windows'un kod sayfasında olmayan harf varken kart yazılımı yine yazılır.

KUSUR: paketteki `st-flash` / `st-info` yolları dar (ANSI) karakterle okur (`__getmainargs`, `fopen`, `GetModuleFileNameA`). İngilizce
Windows'ta «Ayşe», «Yıldız», «Çağrı» adlı kullanıcının klasörü kod sayfasına (1252) sığmaz: yazıcı ne geçici klasördeki imajı ne de kendi
çip tanımını açabilir, kart eski yazılımıyla kalır. Türkçe Windows'ta (1254) ve adı İngilizce harfli olanda kusur yoktur.

DÜZENEK: gerçek yazıcı ÇALIŞTIRILMAZ (karta yazan programdır). `hidden_process.calistir` yerine geçen sahte yazıcı aynı kusuru taşır: aldığı her
yolu, kendi yolunu ve ortam değişkenini 1252'den geçirir, dosyaları öyle açar. GERÇEK: `_kos` ve üstündeki akış (yedek, yazma, geri okuma)."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest
from pemf_backend.common import hidden_process
from pemf_backend.update import stm_flash as sy

from pemf_testkit.stlink_fake import TEK_SN, probe

CIP = "share/stlink/config/chips"
ESKI, YENI = b"ESKI-YAZILIM" * 8, b"YENI-YAZILIM" * 8


def _dar(metin: str) -> str:
    """Dar karakterli programın gördüğü metin: kod sayfasında olmayan harf `?` olur."""
    return metin.encode("cp1252", "replace").decode("cp1252")


class _DarYazici:
    """`st-flash` / `st-info`: çalışma klasörünü Windows verir (geniş), geri kalan her yolu dar okur."""

    def __init__(self):
        self.flash, self.cagri = bytearray(ESKI), []

    def __call__(self, komut, **secenek):
        self.cagri.append((list(komut), {k: secenek[k] for k in ("cwd", "env") if k in secenek}))
        rc, cikti = self._kos(Path(komut[0]), [_dar(a) for a in komut[1:]], secenek)
        return subprocess.CompletedProcess(komut, rc, cikti, "")

    def _kos(self, exe: Path, a: list[str], secenek):
        klasor = Path(secenek.get("cwd") or os.getcwd())
        cip = (secenek.get("env") or {}).get("STLINK_CHIPS_DIR")
        cip = klasor / _dar(cip) if cip else Path(_dar(str(exe.parent))) / ".." / CIP
        if not any(cip.glob("*.chip")):
            return 4294967295, "Can't find any chip description file. Set STLINK_CHIPS_DIR\n"
        if exe.name == "st-info.exe":
            return 0, probe(TEK_SN)
        if "reset" in a and "--reset" not in a:
            return 0, ""
        islem = "write" if "write" in a else "read"
        dosya = klasor / a[a.index(islem) + 1]
        try:
            if islem == "write":
                veri = dosya.read_bytes()
                self.flash[: len(veri)] = veri
                return 0, sy.STFLASH_YAZILDI
            dosya.write_bytes(bytes(self.flash[: int(a[-1])]))
        except OSError as e:
            return 4294967295, f"{type(e).__name__}: {a}"
        return 0, ""


@pytest.fixture()
def d(monkeypatch, tmp_path):
    """`d(ad)`: «ad» adlı kullanıcının bilgisayarı — kurulum ve geçici klasör onun klasöründe, yedekler veri kökünde."""
    monkeypatch.setattr(sy, "_KOD_SAYFASI", "cp1252")

    def _kur(ad: str):
        yazici, kisi = _DarYazici(), tmp_path / "Users" / ad / "AppData" / "Local"
        exe = kisi / "PEMF Vet Client" / "runtime" / "PEMF_Backend" / "tools" / "stlink" / "bin" / "st-flash.exe"
        imaj = kisi / "Temp" / "pemf_upd_x" / "pemf_fw.bin"
        cip = exe.parent.parent / CIP / "F42x_F43x.chip"
        for yol, veri in ((exe, b"MZ"), (imaj, YENI), (cip, b"chip_id 0x419")):
            yol.parent.mkdir(parents=True)
            yol.write_bytes(veri)
        monkeypatch.setattr(hidden_process, "calistir", yazici)
        return yazici, sy.Yakici(exe, TEK_SN), imaj, tmp_path / "ProgramData" / "firmware_yedek"

    return _kur


@pytest.mark.parametrize("ad", ["Ayşe", "Yıldız", "Çağrı", "İpek Öğüt", "Gönül", "mert"])
def test_KRITIK_KF5_yedek_yazma_ve_geri_okuma_kullanici_adindan_BAGIMSIZ(d, ad):
    yazici, cli, imaj, yedekler = d(ad)
    assert sy.stlink_sec(Path(str(cli)))[0] == TEK_SN
    assert sy.yedek_al(cli, yedekler / "yedek.bin", len(ESKI)) == (True, str(yedekler / "yedek.bin"))
    assert (yedekler / "yedek.bin").read_bytes() == ESKI
    tamam, cikti = sy.yak(cli, imaj)
    assert tamam and bytes(yazici.flash) == YENI, cikti
    assert sy.geri_oku(cli, imaj, yedekler / "geri.bin")[0] and sy.baslat(cli)[0]
    assert sy.yak(cli, yedekler / "yedek.bin")[0] and bytes(yazici.flash) == ESKI, "eski yazılıma dönülemedi"


@pytest.mark.parametrize("ad", ["Ayşe", "İpek"])
def test_KRITIK_KF5_okunan_dosya_da_kullanici_klasorunde_olabilir(d, ad):
    """Veri kökü bulunamazsa yedek imajın yanına, geçici klasöre yazılır."""
    _yazici, cli, imaj, _yedekler = d(ad)
    hedef = imaj.parent / "firmware_yedek" / "yedek.bin"
    assert sy.yedek_al(cli, hedef, len(ESKI))[0] and hedef.read_bytes() == ESKI


def test_KRITIK_KF5_yol_kod_sayfasina_SIGIYORSA_komut_AYNEN_eskisi(d):
    """Kliniklerin çoğu: ne çalışma klasörü ne ortam ne yol biçimi değişir."""
    yazici, cli, imaj, _yedekler = d("Gönül")
    sy.yak(cli, imaj)
    assert yazici.cagri == [([str(cli), *sy._komut(cli, "yaz", imaj)], {})]


def test_KF5_CubeProgrammer_komutu_degismez(d, tmp_path):
    yazici, _cli, imaj, _yedekler = d("Ayşe")
    cube = sy.Yakici(tmp_path / "ST" / "STM32_Programmer_CLI.exe", TEK_SN)
    sy.baslat(cube)
    sy._kos(cube, ["-w", str(imaj)])
    assert [c[1] for c in yazici.cagri] == [{}, {}] and yazici.cagri[1][0][-1] == str(imaj)


def test_KF5_imaj_BASKA_surucudeyse_yol_oldugu_gibi_kalir(d, monkeypatch):
    """Göreli yol kurulamaz: yazma eskisi gibi reddedilir, program düşmez."""
    yazici, cli, imaj, _yedekler = d("Ayşe")
    monkeypatch.setattr(sy.os.path, "relpath", lambda *_a: (_ for _ in ()).throw(ValueError("sürücüler farklı")))
    assert sy.yak(cli, imaj)[0] is False and str(imaj) in yazici.cagri[0][0]


GERCEK = os.environ.get("PEMF_STFLASH_GERCEK", "")


@pytest.mark.yalniz_yayin_makinesi
@pytest.mark.skipif(
    not GERCEK, reason="gerçek st-flash yalnız PEMF_STFLASH_GERCEK=<stlink dizini> ile (karta bağlanmaz)"
)
def test_KRITIK_KF5_GERCEK_st_flash_cip_tanimini_her_klasorde_bulur(tmp_path):
    """Yalnız `read` ve var olmayan seri numarası: hiçbir karta bağlanılmaz. Klasör adı bu bilgisayarın kod sayfasında yok (Kiril, Yunan)."""
    for ad in ("Жанна", "Ελένη", "Ayşe"):
        paket = tmp_path / ad / "stlink"
        shutil.copytree(GERCEK, paket)
        cli = sy.Yakici(paket / "bin" / "st-flash.exe", "000000000000000000000000")
        tamam, cikti = sy.yedek_al(cli, tmp_path / ad / "Temp" / "oku.bin", 16)
        assert not tamam and cikti.startswith("[st-flash: ST-Link bulunamadı"), (ad, cikti)

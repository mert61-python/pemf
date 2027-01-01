# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1c (istem 64) · Y347 — AÇIK LİSANSLI kart yazılımı yakıcısı (stlink-org stlink `st-flash`, BSD-3) ÜRÜNDE.

Sahip 28-11 (Y347): STM32CubeProgrammer SEGGER `JLink_x64.dll`'i yüzünden yayın paketine GİREMEZ (S-OF.7) → "ayrı kurulum + açık kaynak
yazıcı". Yakıcı seçimi TEK yerde (`stm_flash.yakici_bul`):
  1. kurulu üründe paketteki `st-flash` (`<PEMF_Backend>\\tools\\stlink\\bin\\st-flash.exe`; klasördeki `stlink_dosyalari.json` HER dosyanın
     sha256'sını taşır — exe'ler, çip tanımı, lisans; biri eksik / farklıysa DENENMEZ),
  2. bugünkü sıra AYNEN (paketteki CubeProgrammer — yalnız iç test kiti — → PATH → `C:\\ST` / `C:\\Program Files\\STMicroelectronics`),
  3. hiçbiri yoksa `YAKICI_YOK` (açılışta BEKLE + ekranda FW-YAKICI — OF1 e(i)).
`st-flash` komut biçimi (1.9.0 kaynağı + bu PC'de gerçek ikiliyle ölçüldü 28-11): ST-Link SERİ NO ile seçim `st-info --probe` (`serial:`
satırı) → `--serial <SN> read <dosya> 0x08000000 <boy>` (tam yedek) → `--serial <SN> --reset write <ikili> 0x08000000` (kendisi doğrular:
"Flash written and verified") → bağımsız geri okuma (`read`) → `--serial <SN> reset` → banner. Çıkış −1 (Windows 4294967295) ve çıktı
imzası mevcut akışın dilindeki nedene eşlenir (ST-Link yok / sürücü yok · kart yok · doğrulama hatası · paket eksik).
EN ALT kat sahte: dosya sistemi (tmp paket), `sys.frozen` / `sys.executable`, `shutil.which`, `CLI_ARAMA`, yakıcı süreci `stm_flash._kos`,
seri port (`serial.Serial` → bayt düzeyinde kart öykünmesi). Gerçek yakıcı / kart YOK — gerçek `st-flash.exe` yalnız AÇIK anahtarla
(`PEMF_STFLASH_GERCEK=<tools\\stlink dizini>`) ve yalnız `--version` + var olmayan bir seri numarasıyla (USB tanımlayıcısı eşleşmez → hiçbir
karta BAĞLANMAZ).
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from pemf_backend.update import stm_flash as sy

from pemf_testkit.shared.Ta_stm_flash_rollback_and_NACK_limit_BENCH2 import _Kart  # bayt düzeyinde kart öykünmesi
from pemf_testkit.stlink_fake import TEK_SN, probe

STFLASH, STINFO = "bin/st-flash.exe", "bin/st-info.exe"
CIP, LISANS = "share/stlink/config/chips/F42x_F43x.chip", "doc/LICENSE-stlink.md"
_ICERIK = {STFLASH: b"MZ-st-flash-1.9.0", STINFO: b"MZ-st-info-1.9.0", CIP: b"chip_id 0x419", LISANS: b"BSD 3-Clause"}
HATA_RC = 4294967295  # st-flash `return -1` → Windows çıkış kodu (gerçek ikiliyle ölçüldü 28-11)


def _stlink_paket(be: Path, bozuk: str = "") -> Path:
    """`<be>/tools/stlink/` — `bozuk`: sha · info_yok · cip_yok · liste_yok · liste_ham · liste_eksik. Dönüş: st-flash yolu."""
    d = be / "tools" / "stlink"
    for rel, b in _ICERIK.items():
        if (bozuk, rel) in (("info_yok", STINFO), ("cip_yok", CIP)):
            continue
        (d / rel).parent.mkdir(parents=True, exist_ok=True)
        (d / rel).write_bytes(b + (b"-DEGISTI" if bozuk == "sha" and rel == STFLASH else b""))
    dosyalar = {r: {"sha256": hashlib.sha256(b).hexdigest(), "boyut": len(b)} for r, b in _ICERIK.items()}
    if bozuk == "liste_eksik":
        dosyalar.pop(STINFO)
    if bozuk == "liste_ham":
        (d / "stlink_dosyalari.json").write_text("{bozuk", encoding="utf-8")
    elif bozuk != "liste_yok":
        (d / "stlink_dosyalari.json").write_text(json.dumps({"surum": "1.9.0", "dosyalar": dosyalar}), encoding="utf-8")
    return d / STFLASH


@pytest.fixture()
def dunya(monkeypatch, tmp_path):
    """Kurulu (donmuş) ürün kökü + AYRI sahte CubeProgrammer kurulum kökü; gerçek C:\\ST / PATH ARANMAZ."""
    be = tmp_path / "kur" / "PEMF_Backend"
    be.mkdir(parents=True)
    (be / "PEMF_Backend.exe").write_bytes(b"MZ")
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "executable", str(be / "PEMF_Backend.exe"))
    st_kok = tmp_path / "STMicroelectronics"
    monkeypatch.setattr(sy, "CLI_ARAMA", (st_kok,))
    monkeypatch.setattr(sy.shutil, "which", lambda *_a, **_k: None)
    return {"be": be, "st_kok": st_kok, "tmp": tmp_path, "mp": monkeypatch}


def _cube_kur(d) -> Path:
    exe = d["st_kok"] / "STM32CubeProgrammer" / "bin" / "STM32_Programmer_CLI.exe"
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"MZ-kurulu-CubeProgrammer")
    return exe


class _Yakici:
    """EN ALT kat (`_kos`): hem st-flash / st-info hem CubeProgrammer biçimini konuşur; flash öykünür, çağrılar kaydedilir.
    `cevap`: {(ikili adı, işlem): (rc, çıktı)} — işlem: probe · liste · oku · yaz · reset."""

    def __init__(self, sn_ler=(TEK_SN,), cevap=None):
        self.sn_ler, self.cevap = tuple(sn_ler), dict(cevap or {})
        self.flash = bytearray(b"ONCEKI-FW-" * 16) + bytearray(b"\xff" * 64)
        self.cagri: list[tuple[str, list[str]]] = []

    def _islem(self, ad: str, a: list[str]) -> str:
        if ad == "st-info.exe":
            return "probe" if a == ["--probe"] else "?"
        if a[:1] == ["-l"]:
            return "liste"
        if "write" in a or "-w" in a:
            return "yaz"
        if "read" in a or "-r" in a:
            return "oku"
        return "reset"

    def __call__(self, cli, argumanlar, timeout=300.0):
        ad, a = Path(str(cli)).name.lower(), list(argumanlar)
        self.cagri.append((ad, a))
        islem = self._islem(ad, a)
        if (ad, islem) in self.cevap:
            rc, cikti = self.cevap[(ad, islem)]
            if rc == 0 and islem == "oku":
                self._oku(ad, a)
            return rc, cikti
        if islem == "probe":  # gerçek st-info prob yokken: çıkış 0 + "Found 0 stlink programmers" (ölçüldü 28-11)
            return 0, (probe(*self.sn_ler) if self.sn_ler else "Found 0 stlink programmers\n")
        if islem == "liste":
            from pemf_testkit.stlink_fake import liste

            return 0, (liste(*self.sn_ler) if self.sn_ler else "No ST-Link detected!\n")
        if islem == "yaz":
            veri = Path(a[a.index("write") + 1] if "write" in a else a[a.index("-w") + 1]).read_bytes()
            self.flash[: len(veri)] = veri
            return 0, "Attempting to write ... Flash written and verified! jolly good!\n"
        if islem == "oku":
            self._oku(ad, a)
            return 0, "read from address 0x08000000 size ...\n"
        return 0, ""

    def _oku(self, ad: str, a: list[str]) -> None:
        if ad == "st-flash.exe":
            i = a.index("read")
            hedef, boy = Path(a[i + 1]), int(a[i + 3])
        else:
            i = a.index("-r")
            boy, hedef = int(a[i + 2]), Path(a[i + 3])
        hedef.parent.mkdir(parents=True, exist_ok=True)
        hedef.write_bytes(bytes(self.flash[:boy]).ljust(boy, b"\xff"))


def _akis(d, y: _Yakici, kuru: bool = False, **k):
    import serial

    d["mp"].setattr(sy, "_kos", y)
    d["mp"].setattr(serial, "Serial", lambda port, baud=115200, timeout=None, **_k: _Kart("yeni"))
    d["mp"].setattr("pemf_backend.device.stm32_uart.portlari_listele", lambda: [])
    d["mp"].setattr(sy.time, "sleep", lambda _s: None)
    ikili = d["tmp"] / "pemf.bin"
    ikili.write_bytes(b"YENI-FIRMWARE-" * 8)
    sonuc = sy.yakma_akisi(
        ikili, port="COM_OF1C", guvenlik_kontrolu=lambda: (True, "test"), yedek_dizin=d["tmp"] / "y", kuru=kuru, **k
    )
    return sonuc, ikili


# ── (1) yakıcı seçim tablosu {st-flash var / yok / bozuk} × {CubeProgrammer var / yok} × {ST-Link var / yok} ─────────────────────────────

ST_DURUMLARI = ("var", "yok", "sha", "info_yok", "cip_yok", "liste_yok", "liste_ham", "liste_eksik")
TABLO = [(s, c, l) for s in ST_DURUMLARI for c in ("var", "yok") for l in ("var", "yok")]


@pytest.mark.parametrize("st,cube,stlink", TABLO, ids=[f"stflash_{s}-cube_{c}-stlink_{l}" for s, c, l in TABLO])
def test_KRITIK_OF1c_yakici_SECIM_TABLOSU(dunya, st, cube, stlink):
    if st != "yok":
        _stlink_paket(dunya["be"], "" if st == "var" else st)
    cube_exe = _cube_kur(dunya) if cube == "var" else None
    y = _Yakici(sn_ler=(TEK_SN,) if stlink == "var" else ())
    sonuc, _ikili = _akis(dunya, y, kuru=True)
    hucre = f"[st-flash {st} · CubeProgrammer {cube} · ST-Link {stlink}]"
    beklenen = (
        dunya["be"] / "tools" / "stlink" / STFLASH if st == "var" else cube_exe
    )  # bozuk paket DENENMEZ → bugünkü sıra
    if beklenen is None:
        assert sonuc.kod == sy.YAKICI_YOK and y.cagri == [], f"{hucre} yakıcı yokken {sonuc.kod} · {y.cagri}"
        assert "STM32CubeProgrammer" in sonuc.ozet and "st.com" in sonuc.ozet, f"{hucre} EYLEM söylemiyor: {sonuc.ozet}"
        return
    yakici_adimi = [a for a in sonuc.adimlar if a.startswith("yakıcı: ")]
    assert yakici_adimi == [f"yakıcı: {beklenen}"], f"{hucre} yanlış yakıcı: {yakici_adimi}"
    cagrilan = {ad for ad, _a in y.cagri}
    assert cagrilan == ({"st-info.exe"} if st == "var" else {"stm32_programmer_cli.exe"}), f"{hucre} {y.cagri}"
    if stlink == "yok":
        assert sonuc.kod == sy.STLINK_SECILEMEDI, f"{hucre} ST-Link yokken {sonuc.kod}: {sonuc.ozet}"
        assert "takılı ST-Link bulunamadı" in sonuc.ozet and "sürücü" in sonuc.ozet, f"{hucre} EYLEM: {sonuc.ozet}"
    else:
        assert sonuc.kod == sy.TAMAM and "KURU" in sonuc.ozet, f"{hucre} {sonuc.kod}: {sonuc.ozet}"
        assert f"sn={TEK_SN}" in " ".join(sonuc.adimlar), f"{hucre} ST-Link SN ile sabitlenmedi: {sonuc.adimlar}"


@pytest.mark.parametrize(
    "bozuk,ifade",
    [
        ("sha", "BOZUK / değiştirilmiş (bin/st-flash.exe sha256"),
        ("info_yok", "BOZUK / eksik (bin/st-info.exe yok)"),
        ("cip_yok", "BOZUK / eksik (share/stlink/config/chips/F42x_F43x.chip yok)"),
        ("liste_yok", "sürüm listesi okunamadı (FileNotFoundError)"),
        ("liste_ham", "sürüm listesi okunamadı (JSONDecodeError)"),
        ("liste_eksik", "listesi eksik (bin/st-info.exe yok)"),
    ],
)
def test_KRITIK_OF1c_bozuk_paketteki_st_flash_DENENMEZ_ve_NEDENI_soylenir(dunya, bozuk, ifade):
    _stlink_paket(dunya["be"], bozuk)
    yol, bilgi = sy.yakici_bul()
    assert yol is None and ifade in bilgi, f"bozuk ({bozuk}) paketteki st-flash denenmemeli + nedeni: {yol} · {bilgi}"


def test_OF1c_kaynaktan_kosuda_paketteki_st_flash_ARANMAZ(dunya):
    _stlink_paket(dunya["be"])
    dunya["mp"].delattr(sys, "frozen", raising=False)
    assert sy.paketteki_stflash() == (None, "kaynaktan koşu — paketteki st-flash yok")
    yol, bilgi = sy.yakici_bul()
    assert yol is None and "kaynaktan koşu — paketteki st-flash yok" in bilgi, bilgi


def test_KRITIK_OF1c_paketteki_st_flash_PAKETTEKI_CubeProgrammerdan_ONCE(dunya):
    st = _stlink_paket(dunya["be"])
    d = dunya["be"] / "tools" / "stm32prog"
    (d / "bin").mkdir(parents=True)
    (d / sy.PAKET_YAKICI_EXE).write_bytes(b"MZ-cube")
    sha = hashlib.sha256(b"MZ-cube").hexdigest()
    (d / sy.PAKET_YAKICI_LISTESI).write_text(
        json.dumps({"surum": "2.18.0", "dosyalar": {sy.PAKET_YAKICI_EXE: {"sha256": sha}}}), encoding="utf-8"
    )
    yol, bilgi = sy.yakici_bul()
    assert yol == st and "paketteki st-flash (stlink 1.9.0, 4 dosya" in bilgi, (yol, bilgi)
    (
        dunya["be"] / "tools" / "stlink" / STFLASH
    ).unlink()  # st-flash klasörü bozulunca paketteki CubeProgrammer (iç test kiti)
    yol, bilgi = sy.yakici_bul()
    assert yol == d / sy.PAKET_YAKICI_EXE and "paketteki st-flash yok" in bilgi, (yol, bilgi)


# ── (2) st-flash komut biçimi — gerçek akış, flash öykünmesi ───────────────────────────────────────────────────────────────────────────


def test_KRITIK_OF1c_st_flash_ile_TAM_AKIS_yedek_yaz_geri_oku_reset_banner(dunya):
    st = _stlink_paket(dunya["be"])
    y = _Yakici()
    sonuc, ikili = _akis(dunya, y)
    assert sonuc.kod == sy.TAMAM, f"{sonuc.kod}: {sonuc.ozet} · {sonuc.adimlar}"
    komutlar = [(ad, a) for ad, a in y.cagri]
    assert komutlar[0] == ("st-info.exe", ["--probe"]), komutlar
    st_flash = [a for ad, a in komutlar if ad == "st-flash.exe"]
    yedek, yaz, geri, reset = st_flash
    assert yedek[:3] == ["--serial", TEK_SN, "read"] and yedek[4:] == [sy.YAKMA_ADRESI, str(sy.UYGULAMA_ALANI_BAYT)], (
        yedek
    )
    assert yaz == ["--serial", TEK_SN, "--reset", "write", str(ikili), sy.YAKMA_ADRESI], yaz
    assert geri[:3] == ["--serial", TEK_SN, "read"] and geri[4:] == [sy.YAKMA_ADRESI, str(ikili.stat().st_size)], geri
    assert reset == ["--serial", TEK_SN, "reset"], reset
    assert bytes(y.flash[: ikili.stat().st_size]) == ikili.read_bytes()
    assert any("bayt bayt AYNI" in a for a in sonuc.adimlar), sonuc.adimlar
    assert Path(sonuc.yedek).is_file() and Path(sonuc.yedek).stat().st_size == sy.UYGULAMA_ALANI_BAYT
    assert str(st) in " ".join(sonuc.adimlar)


def test_KRITIK_OF1c_birden_cok_prob_SECIMSIZ_durur_secimle_ORIJINAL_seri_no_gider(dunya):
    _stlink_paket(dunya["be"])
    ikinci = (
        "0670ff3632524b3043205426"  # st-flash `--serial` eşleşmesi bayt bayt (memcmp) → listedeki biçim AYNEN gider
    )
    y = _Yakici(sn_ler=(TEK_SN, ikinci))
    sonuc, _ = _akis(dunya, y)
    assert sonuc.kod == sy.STLINK_SECILEMEDI and "2 ST-Link takılı" in sonuc.ozet, sonuc.ozet
    assert [ad for ad, _a in y.cagri] == ["st-info.exe"], "seçim yokken karta dokunulmamalı"
    y2 = _Yakici(sn_ler=(TEK_SN, ikinci))
    sonuc, _ = _akis(dunya, y2, stlink_sn=ikinci.upper())
    assert sonuc.kod == sy.TAMAM, sonuc.ozet
    st_flash = [a for ad, a in y2.cagri if ad == "st-flash.exe"]
    assert st_flash and all(a[:2] == ["--serial", ikinci] for a in st_flash), st_flash


# ── (3) st-flash çıktısı / çıkış kodu → mevcut akışın sonucu + EYLEM söyleyen neden ────────────────────────────────────────────────────

CIKTI_TABLOSU = [
    ("probe_bos", ("st-info.exe", "probe"), (0, "Found 0 stlink programmers\n"), sy.STLINK_SECILEMEDI, "sürücü"),
    (
        "probe_stlink_yok",
        ("st-info.exe", "probe"),
        (HATA_RC, "WARN usb.c: Couldn't find any ST-Link devices\n"),
        sy.STLINK_SECILEMEDI,
        "[st-flash: ST-Link bulunamadı (USB'ye takılı değil ya da ST-LINK sürücüsü kurulu değil)]",
    ),
    (
        "yedek_kart_yok",
        ("st-flash.exe", "oku"),
        (HATA_RC, "Failed to enter SWD mode\n"),
        sy.YEDEK_ALINAMADI,
        "[st-flash: karta bağlanılamadı (kart beslemesi / SWD bağlantısı)]",
    ),
    (
        "yedek_cip_yok",
        ("st-flash.exe", "oku"),
        (HATA_RC, "unknown chip id! 0\n"),
        sy.YEDEK_ALINAMADI,
        "karta bağlanılamadı",
    ),
    (
        "yedek_paket_eksik",
        ("st-flash.exe", "oku"),
        (HATA_RC, "Can't find any chip description file. Set STLINK_CHIPS_DIR\n"),
        sy.YEDEK_ALINAMADI,
        "[st-flash: yakıcı paketi eksik (çip tanım dosyası yok)]",
    ),
    (
        "yedek_mesgul",
        ("st-flash.exe", "oku"),
        (HATA_RC, "Stlink usb device found, but unable to claim (probably already in use?)\n"),
        sy.YEDEK_ALINAMADI,
        "[st-flash: ST-Link başka bir program tarafından kullanılıyor]",
    ),
    (
        "yedek_bilinmeyen",
        ("st-flash.exe", "oku"),
        (HATA_RC, "beklenmeyen bir şey\n"),
        sy.YEDEK_ALINAMADI,
        f"[st-flash: st-flash hatası (çıkış {HATA_RC})]",
    ),
    (
        "yaz_dogrulama",
        ("st-flash.exe", "yaz"),
        (HATA_RC, "Starting verification of write complete\nVerification of flash failed at offset: 12\n"),
        sy.YAKMA_HATASI,
        "[st-flash: yazma DOĞRULANAMADI (karttan okunan ≠ yazılan)]",
    ),
    (
        "yaz_cikis0_kanitsiz",
        ("st-flash.exe", "yaz"),
        (0, "Attempting to write 112 (0x70) bytes to stm32 address\n"),
        sy.YAKMA_HATASI,
        "doğrulanmamış sayılır",
    ),
    (
        "yaz_stlink_cekildi",
        ("st-flash.exe", "yaz"),
        (HATA_RC, "Couldn't find any ST-Link devices\n"),
        sy.YAKMA_HATASI,
        "ST-Link bulunamadı",
    ),
]


@pytest.mark.parametrize("ad,anahtar,cevap,kod,ifade", CIKTI_TABLOSU, ids=[t[0] for t in CIKTI_TABLOSU])
def test_KRITIK_OF1c_st_flash_CIKTISI_akisa_ESLENIR(dunya, ad, anahtar, cevap, kod, ifade):
    _stlink_paket(dunya["be"])
    y = _Yakici(cevap={anahtar: cevap})
    sonuc, _ = _akis(dunya, y)
    assert sonuc.kod == kod and ifade in sonuc.ozet, f"[{ad}] {sonuc.kod} ≠ {kod} / neden yok ({ifade!r}): {sonuc.ozet}"
    yazmalar = [a for n, a in y.cagri if n == "st-flash.exe" and "write" in a]
    if sonuc.kod in sy.YAZMADAN_ONCE_KODLARI:
        assert yazmalar == [], f"[{ad}] karta yazmadan önce dönmeliydi: {yazmalar}"


def test_KRITIK_OF1c_geri_okuma_ve_reset_HATASI_st_flash_nedeniyle(dunya):
    _stlink_paket(dunya["be"])
    yak = sy.Yakici(dunya["be"] / "tools" / "stlink" / STFLASH, TEK_SN)
    ikili = dunya["tmp"] / "k.bin"
    ikili.write_bytes(b"K" * 32)
    dunya["mp"].setattr(sy, "_kos", lambda *_a, **_k: (HATA_RC, "Failed to connect to target\n"))
    ok, bilgi = sy.geri_oku(yak, ikili, dunya["tmp"] / "g.bin")
    assert not ok and bilgi.startswith("geri okuma YAPILAMADI: [st-flash: karta bağlanılamadı"), bilgi
    ok, bilgi = sy.baslat(yak)
    assert not ok and bilgi.startswith("[st-flash: karta bağlanılamadı"), bilgi
    dunya["mp"].setattr(sy, "_kos", lambda *_a, **_k: (0, ""))
    assert sy.baslat(yak) == (True, "")


def test_OF1c_CubeProgrammer_komut_bicimi_DEGISMEDI(dunya):
    """Bugünkü yakıcının argümanları AYNEN (T-b sn= · -r / -w -v -rst / -rst) — st-flash eklenmesi onu bozmaz."""
    cli = sy.Yakici(Path("STM32_Programmer_CLI.exe"), TEK_SN)
    b = ["-c", "port=SWD", f"sn={TEK_SN}"]
    assert sy._komut(cli, "oku", Path("y.bin"), 5) == [*b, "-r", sy.YAKMA_ADRESI, "5", "y.bin"]
    assert sy._komut(cli, "yaz", Path("i.bin")) == [*b, "-w", "i.bin", sy.YAKMA_ADRESI, "-v", "-rst"]
    assert sy._komut(cli, "baslat") == [*b, "-rst"]
    assert sy._baglan(Path("st-flash.exe")) == [] and sy._baglan(Path("STM32_Programmer_CLI.exe")) == ["-c", "port=SWD"]


def test_OF1c_st_info_LISTESI_alinamazsa_neden_ile_durur(dunya):
    _stlink_paket(dunya["be"])
    y = _Yakici(cevap={("st-info.exe", "probe"): (HATA_RC, "beklenmeyen\n")})
    sonuc, _ = _akis(dunya, y)
    assert sonuc.kod == sy.STLINK_SECILEMEDI and f"ST-Link listesi alınamadı (yakıcı çıkış {HATA_RC})" in sonuc.ozet
    assert f"[st-flash: st-flash hatası (çıkış {HATA_RC})]" in sonuc.ozet, sonuc.ozet


# ── (4) GERÇEK st-flash.exe (bu PC, AÇIK anahtar) — karta YAZMADAN: --version + ST-Link yokken hata yolu ─────────────────────────────────

GERCEK = os.environ.get("PEMF_STFLASH_GERCEK", "")


@pytest.mark.yalniz_yayin_makinesi  # CT1 c (Y324): yalnız yayın makinesi eseri (depo dışı assets\release\stlink) — CI'da gerekçeli atlar, Y30'da atlarsa KIRMIZI (birleştirme 01-12)
@pytest.mark.skipif(
    not GERCEK, reason="gerçek st-flash yalnız PEMF_STFLASH_GERCEK=<tools\\stlink dizini> ile (karta bağlanmaz)"
)
def test_KRITIK_OF1c_GERCEK_st_flash_surum_ve_STLINK_YOK_hata_yolu(tmp_path):
    exe = Path(GERCEK) / STFLASH
    r = subprocess.run(
        [str(exe), "--version"], capture_output=True, text=True, timeout=60, encoding="utf-8", errors="replace"
    )
    assert r.returncode == 0 and r.stdout.strip() == "v1.9.0", (r.returncode, r.stdout, r.stderr)
    # var olmayan seri numarası: st-flash yalnız USB tanımlayıcısını okur, eşleşen prob olmadığından HİÇBİR karta bağlanmaz
    yak = sy.Yakici(exe, "000000000000000000000000")
    ok, bilgi = sy.yedek_al(yak, tmp_path / "yedek.bin", 16)
    assert not ok and bilgi.startswith("[st-flash: ST-Link bulunamadı"), bilgi
    assert not (tmp_path / "yedek.bin").exists()

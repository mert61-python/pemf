# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SITENIN INDIRME BAGLANTISININ ISARET ETTIGI DOSYA URETILMIS OLMALI (2026-08-22).

OLCULEN ARIZA. 1.9.18 yayininda `versions.json` mobil surumu 2.3.19'a cikarildi ve site
`DOWNLOAD_HOST.androidVersion` ile birlikte guncellendi. Site indirme URL'sini SURUMDEN turetiyor:

    <androidTag>/PEMF_Vet_Mobil-<androidVersion>.apk

Ama yayina yalnizca `PEMF_Vet_Mobil.apk` (surumsuz ad, OTA/manifest icin) yuklendi ve o da
BASKA bir etikete gitti. Sonuc: sitedeki "Android icin indir" dugmesi **404** verdi ve bu
saatlerce fark edilmedi — mevcut testler yalnizca "site surumu versions.json ile AYNI mi" diye
bakiyordu; DOSYANIN URETILIP URETILMEDIGINE bakan hicbir kapi yoktu.

Bu dosya o bosluga bakar: surum yukseltildiyse, o surumun SURUMLU APK dosyasi
`assets/release/` altinda GERCEKTEN durmali. Ag gerektirmez, belirlenimcidir; yayindan
once "yukleyecek dosya var mi?" sorusunu commit aninda sorar.

⚠️ Bu kapi "yuklendi mi"yi kanitlamaz (bunun icin ag lazim) — "URETILDI mi"yi kanitlar.
Yayin akisinin geri kalani (varlik yukleme + HTTP 200 dogrulamasi) runbook'ta.
"""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

_KOK = kok()


def _surumler() -> dict:
    return json.loads((_KOK / "tools" / "version" / "versions.json").read_text(encoding="utf-8"))


def _site_apk_adi() -> str:
    """Sitenin URETTIGI dosya adi — sablon config.ts'ten okunur, elle yazilmaz."""
    src = (_KOK / "frontend/web" / "src" / "config.ts").read_text(encoding="utf-8", errors="replace")
    m = re.search(r"get androidAsset\(\):\s*string\s*\{\s*return\s*`([^`]+)`", src)
    assert m, "config.ts icinde androidAsset sablonu bulunamadi — bicim degismis olabilir"
    sablon = m.group(1)  # ornek: PEMF_Vet_Mobil-${this.androidVersion}.apk
    surum = _surumler()["mobile"]["name"]
    return sablon.replace("${this.androidVersion}", surum)


def _yayin_makinesi_mi() -> bool:
    """⚠️ Bu kapi YAYIN MAKINESINDE anlamlidir, CI'da degil.

    `assets/release/*.apk` gitignore'ludur (her biri ~128 MB ikili) — taze klonda ve CI
    runner'inda HIC APK yoktur. Ilk yazimda bu dusunulmemisti ve kapi CI'da kosulsuz KIRMIZI
    verdi (kosu 32571564448). Dogru olcum: "hic APK yoksa burasi yayin makinesi degildir, atla".

    ⚠️ ATLAMA BIR ARKA KAPI DEGIL: en az bir APK varsa (yani burada APK URETILIYORSA) kapi
    CALISIR. Yakalamak istedigimiz ariza zaten "derledim ama surumlu kopyayi koymadim"dir.
    """
    return any((_KOK / "assets" / "release").glob("*.apk"))


@pytest.mark.yalniz_yayin_makinesi  # CT1 c (Y324): yalnız yayın makinesi eseri — CI'da gerekçeli atlar, Y30'da atlarsa KIRMIZI
def test_KRITIK_sitenin_isaret_ettigi_APK_URETILMIS():
    if not _yayin_makinesi_mi():
        capraz.atla("assets/release/ altinda hic APK yok — yayin makinesi degil (CI/taze klon)", yalniz_yayin=True)
    ad = _site_apk_adi()
    yol = _KOK / "assets" / "release" / ad
    assert yol.exists(), (
        f"Site '{ad}' dosyasini indirtiyor ama o dosya URETILMEMIS "
        f"(assets/release/ altinda yok). Yayinlanirsa 'Android icin indir' 404 verir — "
        "2026-08-22'de tam bu oldu. `tools/build/build_apk.ps1` calistirin ve surumlu adla "
        "kopyalayin."
    )
    assert yol.stat().st_size > 50 * 1024 * 1024, (
        f"{ad} beklenenden kucuk ({yol.stat().st_size} bayt) — yarim/bozuk kopya olabilir"
    )


@pytest.mark.yalniz_yayin_makinesi  # CT1 c (Y324): yalnız yayın makinesi eseri — CI'da gerekçeli atlar, Y30'da atlarsa KIRMIZI
def test_KRITIK_surumsuz_APK_da_URETILMIS():
    """Manifest/OTA yolu surumsuz adi kullanir; ikisi de gerekir."""
    if not _yayin_makinesi_mi():
        capraz.atla("assets/release/ altinda hic APK yok — yayin makinesi degil (CI/taze klon)", yalniz_yayin=True)
    yol = _KOK / "assets" / "release" / "PEMF_Vet_Mobil.apk"
    assert yol.exists(), "PEMF_Vet_Mobil.apk yok — OTA (manifest) yolu bu adi kullanir"


@pytest.mark.yalniz_yayin_makinesi  # CT1 c (Y324): yalnız yayın makinesi eseri — CI'da gerekçeli atlar, Y30'da atlarsa KIRMIZI
def test_KRITIK_iki_APK_AYNI_ikili():
    """Surumlu ve surumsuz kopya AYNI dosya olmali; ayrisirsa site ile OTA farkli yazilim dagitir
    (tibbi cihazda 'ayni surum, iki farkli ikili' kabul edilemez — bkz. make_base_zip monolith notu)."""
    import hashlib

    a = _KOK / "assets" / "release" / _site_apk_adi()
    b = _KOK / "assets" / "release" / "PEMF_Vet_Mobil.apk"
    if not (a.exists() and b.exists()):
        capraz.atla("APK'lardan biri yok (yukaridaki testler zaten kirmizi)", yalniz_yayin=True)
    sa = hashlib.sha256(a.read_bytes()).hexdigest()
    sb = hashlib.sha256(b.read_bytes()).hexdigest()
    assert sa == sb, (
        f"site kopyasi ({sa[:12]}) ile OTA kopyasi ({sb[:12]}) FARKLI ikili — "
        "ayni surum numarasi altinda iki farkli yazilim dagitilir"
    )


@pytest.mark.yalniz_yayin_makinesi  # CT1 c (Y324): yalnız yayın makinesi eseri — CI'da gerekçeli atlar, Y30'da atlarsa KIRMIZI
def test_KARSIT_KANIT_APK_icindeki_surum_versions_json_ile_AYNI():
    """Dosya ADI dogru ama ICERIGI eski olabilir (yeniden derlemeden kopyalanmis).

    ⚠️ HAM BAYTTA ARAMAK ISE YARAMAZ (ilk yazimda denendi, yanlis-KIRMIZI verdi): APK bir ZIP'tir
    ve `AndroidManifest.xml` DEFLATE ile sikistirilmistir — dosyanin ham baytlarinda surum dizesi
    GECMEZ. Manifest ayrica ikili XML'dir ve dizeleri UTF-16LE havuzunda tutar. Dogru olcum:
    manifesti ZIP'ten ACIP UTF-16LE olarak ara.
    """
    import zipfile

    surum = _surumler()["mobile"]["name"]
    yol = _KOK / "assets" / "release" / _site_apk_adi()
    if not yol.exists():
        capraz.atla("APK yok (yukaridaki test zaten kirmizi)", yalniz_yayin=True)
    with zipfile.ZipFile(yol) as z:
        manifest = z.read("AndroidManifest.xml")
    assert surum in manifest.decode("utf-16-le", "ignore"), (
        f"APK manifestinde '{surum}' surumu bulunamadi — dosya ADI guncel ama ICERIGI eski "
        "olabilir (yeniden derlemeden kopyalanmis)"
    )


# ─────────────────────────────────────────────────────────────────────────────
# WINDOWS IKIZI (2026-08-23) — ayni ariza EXE tarafinda GERCEKTEN oldu
# ─────────────────────────────────────────────────────────────────────────────
#
# 2026-08-22 yayininda `launcher-v1.9.34` etiketine YALNIZ surumsuz `PEMFVetClient-Setup.exe`
# yuklendi. Site adi etiketten turetiyor (`PEMFVetClient-Setup-1.9.34.exe`) → "Windows icin
# indir" **404** verdi ve bir gun boyunca fark edilmedi. APK tarafi bu kapiyla korunuyordu,
# EXE tarafinda HICBIR kapi yoktu.
#
# ⚠️ BU KAPI TEK BASINA YETMEZ ve bunu bilerek soyluyoruz: o yayinda surumlu EXE
# `assets/release/` altinda ZATEN URETILMISTI — eksik olan YUKLEME idi. Yukleme yalniz agla
# olculebilir: `tools/release/site_download_check.py` (yayin akisinin son adimi).


def _site_exe_adi() -> str:
    """Sitenin URETTIGI Windows kurulum adi — sablon + etiket config.ts'ten okunur."""
    src = (_KOK / "frontend/web" / "src" / "config.ts").read_text(encoding="utf-8", errors="replace")
    m = re.search(r"get windowsAsset\(\):\s*string\s*\{\s*return\s*`([^`]+)`", src)
    assert m, "config.ts icinde windowsAsset sablonu bulunamadi — bicim degismis olabilir"
    t = re.search(r"windowsTag:\s*'([^']+)'", src)
    assert t, "config.ts icinde windowsTag bulunamadi"
    return m.group(1).replace("${this.windowsTag.replace(/^launcher-v/, '')}", t.group(1).replace("launcher-v", ""))


def _exe_yayin_makinesi_mi() -> bool:
    """APK ikizindeki ayni olcu: hic setup EXE yoksa burasi yayin makinesi degildir."""
    return any((_KOK / "assets" / "release").glob("PEMFVetClient-Setup*.exe"))


@pytest.mark.yalniz_yayin_makinesi  # CT1 c (Y324): yalnız yayın makinesi eseri — CI'da gerekçeli atlar, Y30'da atlarsa KIRMIZI
def test_KRITIK_sitenin_isaret_ettigi_WINDOWS_kurulumu_URETILMIS():
    if not _exe_yayin_makinesi_mi():
        capraz.atla(
            "assets/release/ altinda hic setup EXE yok — yayin makinesi degil (CI/taze klon)", yalniz_yayin=True
        )
    ad = _site_exe_adi()
    yol = _KOK / "assets" / "release" / ad
    assert yol.exists(), (
        f"Site '{ad}' dosyasini indirtiyor ama o dosya URETILMEMIS (assets/release/ altinda yok). "
        "Yayinlanirsa 'Windows icin indir' 404 verir — 2026-08-22'de tam bu oldu."
    )
    assert yol.stat().st_size > 1024 * 1024, (
        f"{ad} beklenenden kucuk ({yol.stat().st_size} bayt) — yarim/bozuk kopya olabilir"
    )


@pytest.mark.yalniz_yayin_makinesi  # CT1 c (Y324): yalnız yayın makinesi eseri — CI'da gerekçeli atlar, Y30'da atlarsa KIRMIZI
def test_KRITIK_surumsuz_EXE_de_URETILMIS():
    """Self-update yolu (manifest.launcher.installer_url) surumsuz adi kullanir; ikisi de gerekir."""
    if not _exe_yayin_makinesi_mi():
        capraz.atla("assets/release/ altinda hic setup EXE yok — yayin makinesi degil", yalniz_yayin=True)
    yol = _KOK / "assets" / "release" / "PEMFVetClient-Setup.exe"
    assert yol.exists(), "PEMFVetClient-Setup.exe yok — launcher self-update bu adi kullanir"


@pytest.mark.yalniz_yayin_makinesi  # CT1 c (Y324): yalnız yayın makinesi eseri — CI'da gerekçeli atlar, Y30'da atlarsa KIRMIZI
def test_KRITIK_iki_EXE_AYNI_ikili():
    """APK ikizindeki ayni degismez: ayni surum altinda iki farkli ikili dagitilamaz.

    Site surumlu adi, self-update surumsuz adi indirir; ayrisirlarsa klinige elle kurulan
    yazilim ile oto-guncellemenin getirdigi yazilim FARKLI olur.
    """
    import hashlib

    if not _exe_yayin_makinesi_mi():
        capraz.atla("assets/release/ altinda hic setup EXE yok — yayin makinesi degil", yalniz_yayin=True)
    a = _KOK / "assets" / "release" / _site_exe_adi()
    b = _KOK / "assets" / "release" / "PEMFVetClient-Setup.exe"
    if not (a.exists() and b.exists()):
        capraz.atla("EXE'lerden biri yok (yukaridaki testler zaten kirmizi)", yalniz_yayin=True)
    sa = hashlib.sha256(a.read_bytes()).hexdigest()
    sb = hashlib.sha256(b.read_bytes()).hexdigest()
    assert sa == sb, (
        f"site kopyasi ({sa[:12]}) ile self-update kopyasi ({sb[:12]}) FARKLI ikili — "
        "ayni surum numarasi altinda iki farkli yazilim dagitilir"
    )


def test_YUKLEME_dogrulamasi_YAYIN_AKISINDA_zorunlu():
    """⚠️ Bu dosyanin SINIRINI belgeler ve o siniri kapatan adimin varligini kilitler.

    Yerel kapilar "uretildi mi"yi olcer. 2026-08-22 arizasinda dosya URETILMISTI ama
    YUKLENMEMISTI — yani bu dosyadaki hicbir test o arizayi yakalayamazdi. Yukleme yalniz agla
    olculur; o olcum `tools/release/site_download_check.py`de ve yayin runbook'unun SON adimidir.
    Betik ya da runbook adimi silinirse bu bosluk sessizce geri gelir.
    """
    betik = _KOK / "tools" / "release" / "site_download_check.py"
    assert betik.exists(), (
        "tools/release/site_download_check.py YOK — 'yuklendi mi?' sorusunu soran tek kapi bu; "
        "yerel testler yalnizca 'uretildi mi?'yi olcer"
    )
    build = (_KOK / "docs/BUILD.md").read_text(encoding="utf-8", errors="replace")
    # D5.60 (B-10.258): dosyada ADININ GECMESI yetmiyordu — adim `#` ile yoruma alininca (komut KOSULMAZ) kapi yesil kaliyordu.
    # Runbook'taki komut satiri YORUM OLMAYAN bir satirda betigi CAGIRMALI.
    assert re.search(r"^[ \t]*[^#\s][^\n#]*site_download_check\.py", build, re.M), (
        "yayin runbook'u (docs/BUILD.md) indirme dogrulamasini CAGIRMIYOR (yalniz yorumda geciyor ya da hic yok) — betik var ama "
        "akista kosulmuyorsa 404 yine fark edilmez"
    )


def _dogrulayici(monkeypatch, kod: int):
    """`tools/release/site_download_check.py` — `urllib.request.urlopen` SAHTE (ağ YOK): her adres `kod` döner."""
    import importlib.util
    import io
    import urllib.error

    spec = importlib.util.spec_from_file_location(
        "site_indirme_dogrula_d560", _KOK / "tools" / "release" / "site_download_check.py"
    )
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    istenen: list[str] = []

    class _Yanit:
        status = kod
        headers = {"Content-Range": "bytes 0-0/123"}

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def _urlopen(istek, timeout=None):
        istenen.append(istek.full_url)
        if kod >= 400:
            raise urllib.error.HTTPError(istek.full_url, kod, "sahte", {}, io.BytesIO(b""))
        return _Yanit()

    monkeypatch.setattr(m.urllib.request, "urlopen", _urlopen)
    return m, istenen


@pytest.mark.parametrize("kod,beklenen", [(404, 1), (403, 1), (206, 0), (200, 0)])
def test_KRITIK_indirme_dogrulayicisi_KIRIK_baglantida_SIFIR_DISI_D5_60(monkeypatch, capsys, kod, beklenen):
    """D5.60 (B-10.258): runbook adımının ASIL işi — sahte HTTP 404'te çıkış 1 (eskiden yalnız betiğin VARLIĞI ölçülüyordu;
    404 dalı etkisizleştirilse kapı yeşil kalırdı). Ağ YOK: `urlopen` sahte; GERÇEK `main()` + `kontrol()` + `config.ts` ayrıştırması."""
    m, istenen = _dogrulayici(monkeypatch, kod)
    assert m.main() == beklenen, (
        f"HTTP {kod} dönen indirme bağlantısında doğrulayıcı {beklenen} yerine farklı çıkış verdi — kırık buton yayında fark edilmez (D5.60)"
    )
    assert len(istenen) == 2 and all(u.startswith("https://github.com/") for u in istenen), (
        f"aparat: doğrulayıcı sitenin iki indirme adresini sormadı: {istenen}"
    )

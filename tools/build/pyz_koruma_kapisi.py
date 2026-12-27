# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""5. KORUMA KAPISI — sevk edilen EXE'nin PYZ arsivinde pemf_ai VAR MI? (denetim 2026-08-28 #07)

MEVCUT DORT KAPININ DORDU DE ayni soruyu soruyordu: "DISKTE duz .py kaldi mi?"
  * tools/build/make_base_zip.py::_korumasiz_ai_hub()
  * tools/build/build_installer.ps1  (KORUMA-KAPISI blogu)
  * tools/build/build_backend_exe.ps1    ($kalan sayimi)
  * tools/build/tests/test_installer_korumali_ai_hub_sevk_eder.py
Dordu de YESIL yaniyordu. Olculdu: EXE'nin ICINDEKI PYZ arsivinde 87 pemf_ai girisi (65 modul +
18 paket + 4 namespace paketi) tam okunabilir bytecode olarak duruyordu; calisan surecte yuklu
pemf_ai .pyd sayisi 1/65 idi ve o tek modul, PYZ'de ikizi OLMAYAN tek modul (cat_segmentation).
Yani Cython katmaninin koruma katkisi SIFIRDI ve hicbir kapi bunu goremiyordu.

Bu kapi, o dort kapinin goremedigi tek seyi olcer. Ikisi BIRLIKTE anlamlidir:
  (1) PYZ'de pemf_ai YOK   (bu kapi)
  (2) Diskte duz .py YOK  (mevcut kapilar)
Yalniz (1) koruma kaniti DEGILDIR: Linux/macOS hedefleri ayni spec'i kosar ama compile_pyd'yi
HIC kosmaz -> orada pemf_ai PYZ'den cikar ve diskte duz .py olarak kalir (islevsel olarak
sorunsuz, koruma sifir). Bu yuzden --duz-py-de-kontrol bayragi ile ikisi birlikte istenebilir.

Kullanim:
    python tools/build/pyz_koruma_kapisi.py PEMF_BUILD/dist/PEMF_Backend/PEMF_Backend.exe
    python tools/build/pyz_koruma_kapisi.py <exe> --paket pemf_ai --duz-py-de-kontrol <dist_dizini>
    python tools/build/pyz_koruma_kapisi.py --yalniz-duz-py <dist_dizini>   # D3.46: Linux / macOS (PYZ okuyucu gerekmez)
Cikis: 0 temiz, 1 koruma delik.
"""

from __future__ import annotations

import argparse
import marshal
import struct
import sys
from pathlib import Path

# C0 (PLAN-C §b C0-3): varsayilan paket adi TEK sabitten (`tools/build/paket_sozlesmesi.KORUMALI_PAKET`); eskiden literal "ai_hub".
_DEPO = Path(__file__).resolve().parents[2]
if str(_DEPO) not in sys.path:
    sys.path.insert(0, str(_DEPO))
from tools.build.paket_sozlesmesi import KORUMALI_PAKET, KORUMALI_UZANTILAR  # noqa: E402


def pyz_toc(exe: Path) -> dict:
    """EXE'nin CArchive'indan PYZ'yi cek ve TOC'unu dondur (ad -> (tip, offset, boyut))."""
    from PyInstaller.archive.readers import CArchiveReader

    car = CArchiveReader(str(exe))
    adaylar = [ad for ad in car.toc if str(ad).lower().endswith(".pyz")]
    if not adaylar:
        raise SystemExit(f"HATA: {exe} icinde PYZ arsivi yok (PyInstaller formati degismis olabilir).")
    ham = car.extract(adaylar[0])
    if isinstance(ham, tuple):  # bazi surumler (bayrak, veri) dondurur
        ham = ham[1]
    if ham[:4] != b"PYZ\x00":
        raise SystemExit("HATA: PYZ imzasi tutmuyor.")
    toc_offset = struct.unpack("!I", ham[8:12])[0]
    toc = marshal.loads(ham[toc_offset:])
    return dict(toc) if isinstance(toc, list) else toc


def hedef_bos_mu(dist_dizini: Path, paket: str) -> str | None:
    """C0: BOS HEDEF KIRMIZI. Sevk agacinda paket dizini yoksa ya da icinde korumali (.pyd / .pyenc / .so) modul yoksa sebep dondurur.

    Eskiden `duz_py_var_mi` dizin yokken [] donuyordu → yanlis ad / tasinmis hedef / paketlenmemis kaynak "duz .py yok" diye YESILDI."""
    kok = dist_dizini / "_internal" / paket
    if not kok.is_dir():
        kok = dist_dizini / paket
    if not kok.is_dir():
        return f"sevk agacinda '{paket}' hedefi YOK ({dist_dizini}) - yanlis ad ya da paketlenmemis"
    if not any(p.name.endswith(KORUMALI_UZANTILAR) for p in kok.rglob("*") if p.is_file()):
        if any(p.suffix == ".py" and p.name != "__init__.py" for p in kok.rglob("*.py")):
            return None  # korumasiz .py var: duz-py olcutu zaten KIRMIZI verir (Linux / macOS "Yakinda" iletisiyle)
        return f"sevk agacinda '{paket}' hedefi BOS ({kok}) - korumali modul 0, kapi bir sey olcmuyor"
    return None


def duz_py_var_mi(dist_dizini: Path, paket: str) -> list[str]:
    """Sevk agacinda korumasiz duz .py kaldi mi (mevcut kapilarin olcutu)."""
    kok = dist_dizini / "_internal" / paket
    if not kok.is_dir():
        kok = dist_dizini / paket
    if not kok.is_dir():
        return []
    # __init__.py MESRUDUR (paket sinirlari icin gerekir, is mantigi tasimaz).
    return [str(p.relative_to(kok)) for p in kok.rglob("*.py") if p.name != "__init__.py"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("exe", type=Path, nargs="?", default=None, help="uretilen PEMF_Backend.exe")
    ap.add_argument("--paket", default=KORUMALI_PAKET, help="PYZ'de bulunmamasi gereken paket koku")
    ap.add_argument(
        "--duz-py-de-kontrol",
        type=Path,
        default=None,
        metavar="DIST",
        help="ayrica sevk agacinda duz .py kalmadigini dogrula (koruma kaniti icin ikisi birlikte gerekir)",
    )
    # D3.46 (B-10.200 · Y34, sahip): Linux / macOS hedefleri compile_pyd'yi KOSMAZ -> pemf_ai diskte DUZ .py kalir (koruma SIFIR).
    # Korumasiz cikti URETILMEZ: CI / build_mac.sh bu kipi paketlemeden ONCE kosar, kirmizida durur ("Yakinda" — Cython zinciri gelene dek).
    ap.add_argument(
        "--yalniz-duz-py",
        type=Path,
        default=None,
        metavar="DIST",
        help="yalniz sevk agacinda korumasiz duz .py var mi (Linux / macOS — EXE / PYZ okuyucu gerekmez)",
    )
    a = ap.parse_args()

    if a.yalniz_duz_py is not None:
        if not a.yalniz_duz_py.is_dir():
            print(f"[pyz-kapi] HATA: sevk agaci yok: {a.yalniz_duz_py}")
            return 1
        bos = hedef_bos_mu(a.yalniz_duz_py, a.paket)
        if bos:
            print(f"[pyz-kapi] KIRMIZI: {bos}")
            return 1
        kalan = duz_py_var_mi(a.yalniz_duz_py, a.paket)
        if kalan:
            print(f"[pyz-kapi] KIRMIZI: sevk agacinda {len(kalan)} korumasiz duz '{a.paket}' .py var: {kalan[:5]}")
            print("[pyz-kapi] Y34: korumasiz Mac / Linux ciktisi URETILMEZ (Cython zinciri gelene kadar 'Yakinda').")
            return 1
        print(f"[pyz-kapi] Sevk agaci temiz: '{a.paket}' altinda duz .py yok.")
        return 0

    if a.exe is None:
        ap.error("exe ya da --yalniz-duz-py gerekli")
    if not a.exe.is_file():
        print(f"[pyz-kapi] HATA: EXE yok: {a.exe}")
        return 1

    toc = pyz_toc(a.exe)
    kok = a.paket + "."
    girisler = sorted(ad for ad in toc if ad == a.paket or ad.startswith(kok))

    if girisler:
        print(f"[pyz-kapi] KIRMIZI: PYZ arsivinde {len(girisler)} '{a.paket}' girisi VAR.")
        for ad in girisler[:10]:
            print(f"    - {ad}")
        if len(girisler) > 10:
            print(f"    ... (+{len(girisler) - 10})")
        print(
            "[pyz-kapi] Bu girisler okunabilir bytecode'dur ve import'ta diskteki .pyd'yi YENER\n"
            "           (PyiFrozenFinder once PYZ'ye bakar). Kod korumasi ETKISIZDIR.\n"
            "           Cozum: spec'te `a.pure[:] = [x for x in a.pure if x[0].split('.')[0] != "
            f"'{a.paket}']` satiri PYZ(a.pure) cagrisindan ONCE olmali."
        )
        return 1

    print(f"[pyz-kapi] PYZ temiz: '{a.paket}' girisi yok ({len(toc)} toplam giris tarandi).")

    if a.duz_py_de_kontrol is not None:
        bos = hedef_bos_mu(a.duz_py_de_kontrol, a.paket)
        if bos:
            print(f"[pyz-kapi] KIRMIZI: {bos}")
            return 1
        kalan = duz_py_var_mi(a.duz_py_de_kontrol, a.paket)
        if kalan:
            print(f"[pyz-kapi] KIRMIZI: sevk agacinda {len(kalan)} korumasiz duz .py var: {kalan[:5]}")
            print("[pyz-kapi] PYZ temiz ama disk degil -> koruma yine SIFIR (import duz kaynaga duser).")
            return 1
        print("[pyz-kapi] Sevk agaci da temiz: duz .py yok -> koruma GERCEKTEN etkin.")

    return 0


if __name__ == "__main__":
    sys.exit(main())

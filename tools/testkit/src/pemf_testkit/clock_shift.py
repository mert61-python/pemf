# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Sürecin duvar saatini kaydırır; makinenin saatine dokunmaz. Yalnız ölçüm düzeneği içindir (`run_conditions.py`), varsayılan KAPALI.

Python'un `datetime` türü değiştirilemez ve ürün onu yüzlerce yerde doğrudan içe aktarır → taklit sınıf yerine Windows'un saat işlevleri
SÜREÇ İÇİNDE sarılır: `time.time`, `datetime.now`, `date.today`, SQLite `datetime('now')`, OpenSSL hepsi aynı kaymış saati görür. Dosya
zamanları da (`os.stat`, `os.scandir`, `os.utime`) aynı kadar kaydırılır; yoksa az önce yazılan dosya bir yıl eski görünürdü.
Kaymayanlar: `time.monotonic` (gerçek geçen süre), `git` / `pwsh` gibi alt süreçler. Kapı: `tools/ci/tests/test_run_conditions.py`.
"""

from __future__ import annotations

import ctypes
import struct
import sys

#: FILETIME birimi 100 ns
_BIRIM = 10_000_000
_hucre: ctypes.c_int64 | None = None  # kayma; makine kodu her çağrıda buradan okur
_kalici: list = []  # makine kodunun adresleri canlı kaldıkça nesneler de kalır


def _saat_kodu(asil: int, hucre: int) -> bytes:
    """`f(FILETIME *t)`: asılını çağırır, sonuca kaymayı ekler."""
    return (
        b"\x53\x48\x83\xec\x20\x48\x89\xcb"  # push rbx; sub rsp,32; mov rbx,rcx
        + (b"\x48\xb8" + struct.pack("<Q", asil) + b"\xff\xd0")  # mov rax,asil; call rax
        + (b"\x48\xb8" + struct.pack("<Q", hucre) + b"\x48\x8b\x00")  # mov rax,&kayma; mov rax,[rax]
        + b"\x48\x01\x03\x48\x83\xc4\x20\x5b\xc3"  # add [rbx],rax; add rsp,32; pop rbx; ret
    )


def _dosya_oku_kodu(asil: int, hucre: int) -> bytes:
    """`f(x, BİLGİ *b)`: üç dosya zamanı 4, 12 ve 20. baytta (BY_HANDLE_FILE_INFORMATION, WIN32_FIND_DATAW)."""
    return (
        b"\x53\x48\x83\xec\x20\x48\x89\xd3"  # push rbx; sub rsp,32; mov rbx,rdx
        + (b"\x48\xb8" + struct.pack("<Q", asil) + b"\xff\xd0")
        + (b"\x48\xb9" + struct.pack("<Q", hucre) + b"\x48\x8b\x09")  # mov rcx,&kayma; mov rcx,[rcx]
        + b"\x48\x01\x4b\x04\x48\x01\x4b\x0c\x48\x01\x4b\x14"  # add [rbx+4 / 12 / 20],rcx
        + b"\x48\x83\xc4\x20\x5b\xc3"
    )


def _dosya_yaz_kodu(asil: int, hucre: int) -> bytes:
    """`SetFileTime(h, *olusma, *erisim, *yazma)`: verilen zamanların kopyasından kayma çıkarılır."""
    kod = (
        b"\x48\x83\xec\x48\x49\xba" + struct.pack("<Q", hucre) + b"\x4d\x8b\x12"
    )  # sub rsp,72; mov r10,&kayma; mov r10,[r10]
    for dene, oku, konum, goster in (
        (b"\x48\x85\xd2", b"\x48\x8b\x02", 0x20, b"\x48\x8d\x54\x24"),  # rdx
        (b"\x4d\x85\xc0", b"\x49\x8b\x00", 0x28, b"\x4c\x8d\x44\x24"),  # r8
        (b"\x4d\x85\xc9", b"\x49\x8b\x01", 0x30, b"\x4c\x8d\x4c\x24"),  # r9
    ):
        yer = bytes([konum])
        govde = oku + b"\x4c\x29\xd0\x48\x89\x44\x24" + yer + goster + yer  # rax=[p]; rax-=r10; [rsp+k]=rax; p=&[rsp+k]
        kod += dene + b"\x74" + bytes([len(govde)]) + govde
    return kod + b"\x48\xb8" + struct.pack("<Q", asil) + b"\xff\xd0\x48\x83\xc4\x48\xc3"


def _k32():
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.GetModuleHandleW.restype, k.GetModuleHandleW.argtypes = ctypes.c_void_p, [ctypes.c_wchar_p]
    k.VirtualAlloc.restype = ctypes.c_void_p
    k.VirtualAlloc.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_uint32, ctypes.c_uint32]
    k.VirtualProtect.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_uint32, ctypes.POINTER(ctypes.c_uint32)]
    return k


def _cagri_yeri(taban: int, ad: str) -> int:
    """Yüklü modülün içe aktarma tablosunda `ad` işlevinin adresini tutan hücre (PE32+)."""

    def u32(adres: int) -> int:
        return ctypes.c_uint32.from_address(adres).value

    ithal = u32(taban + u32(taban + 0x3C) + 24 + 112 + 8)  # isteğe bağlı başlık → veri dizini 1 (içe aktarma)
    tanim = taban + ithal
    while u32(tanim + 12):
        adlar, yerler = u32(tanim), u32(tanim + 16)
        i = 0
        while giris := ctypes.c_uint64.from_address(taban + adlar + 8 * i).value:
            if not giris >> 63 and ctypes.string_at(taban + giris + 2) == ad.encode():
                return taban + yerler + 8 * i
            i += 1
        tanim += 20
    raise LookupError(f"{ad}: modülün içe aktarma tablosunda yok")


def _sar(k, modul: str, ad: str, uretici) -> None:
    yer = _cagri_yeri(k.GetModuleHandleW(modul), ad)
    kod = uretici(ctypes.c_uint64.from_address(yer).value, ctypes.addressof(_hucre))
    sayfa, eski = k.VirtualAlloc(None, len(kod), 0x3000, 0x04), ctypes.c_uint32()  # RW
    ctypes.memmove(sayfa, kod, len(kod))
    if not k.VirtualProtect(sayfa, len(kod), 0x20, ctypes.byref(eski)):  # RX
        raise ctypes.WinError(ctypes.get_last_error())
    if not k.VirtualProtect(yer, 8, 0x04, ctypes.byref(eski)):
        raise ctypes.WinError(ctypes.get_last_error())
    ctypes.c_uint64.from_address(yer).value = sayfa
    k.VirtualProtect(yer, 8, eski.value, ctypes.byref(eski))
    _kalici.append(sayfa)


def kaydir(sn: float) -> None:
    """Sürecin saatini gerçek saatten `sn` saniye ileri (eksiyse geri) gösterir. Yeniden çağrılabilir; değer mutlaktır, birikmez."""
    global _hucre
    if _hucre is None:
        if sys.platform != "win32" or struct.calcsize("P") != 8:
            raise RuntimeError("Saat kaydırma düzeneği yalnız 64 bit Windows Python'ında çalışır (ürünün platformu).")
        k, _hucre = _k32(), ctypes.c_int64(0)
        python = f"python{sys.version_info.major}{sys.version_info.minor}.dll"
        for modul, ad, uretici in (
            # KERNEL32'nin kendi tablosu: onu kullanan herkes (Python, SQLite, Rust) · ucrtbase: C `time()` (OpenSSL)
            ("kernel32.dll", "GetSystemTimeAsFileTime", _saat_kodu),
            ("kernel32.dll", "GetSystemTimePreciseAsFileTime", _saat_kodu),
            ("ucrtbase.dll", "GetSystemTimeAsFileTime", _saat_kodu),
            ("ucrtbase.dll", "GetSystemTimePreciseAsFileTime", _saat_kodu),
            (python, "GetFileInformationByHandle", _dosya_oku_kodu),
            (python, "FindFirstFileW", _dosya_oku_kodu),
            (python, "FindNextFileW", _dosya_oku_kodu),
            (python, "SetFileTime", _dosya_yaz_kodu),
        ):
            try:
                _sar(k, modul, ad, uretici)
            except LookupError:
                if modul != "ucrtbase.dll":  # C kitaplığı sürüme göre iki işlevden yalnız birini kullanır
                    raise
    _hucre.value = round(sn * _BIRIM)


def kayma() -> float:
    """Şu anki kayma (sn); düzenek kurulmadıysa 0."""
    return _hucre.value / _BIRIM if _hucre is not None else 0.0

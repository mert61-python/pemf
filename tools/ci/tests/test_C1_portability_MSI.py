"""C1 (istem 91 · Y365) — `tools/python/msi_get.py`: python.org bileşen MSI'sini (dev.msi → include\\ + libs\\python310.lib) YÖNETİCİSİZ açar.

NEDEN: gömülü Python zip'i C başlıklarını / python310.lib'i taşımaz; Cython kod koruması (compile_pyd) onlarsız derlemez — bugünkü makinede
elle kopyalanmıştı, temiz makinede yoktu. `msiexec /a` UAC isteyebilir (görünür pencere YASAK) → standart kitaplıkla OLE okuma + expand.exe.
Testler msilib ile GERÇEK küçük MSI üretir (gömülü kabin: mini akış < 4096 B ve normal FAT zinciri ≥ 4096 B).
"""

from __future__ import annotations

import importlib.util
import os
import struct
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

import pytest

from pemf_testkit import kok
from pemf_testkit.short_path import arac_yolu

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="msilib / expand.exe yalnız Windows")

KOK = kok()
ARAC = KOK / "tools" / "python" / "msi_get.py"


@pytest.fixture(scope="module")
def ma():
    tanim = importlib.util.spec_from_file_location("_c1_msi_ac", ARAC)
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


def _msi(yol: Path, dosyalar: dict[str, tuple[str, bytes]], kabin: str | None = "#", ek_dosya: list | None = None,
         dizin_ek: list | None = None) -> Path:  # fmt: skip
    """dosyalar: {File anahtarı: (Directory, içerik)}. kabin: '#' gömülü · 'dis' dış kabin · None kabinsiz."""
    import msilib
    from msilib import schema

    db = msilib.init_database(str(yol), schema, "C1 deneme", msilib.gen_uuid(), "1.0.0", "PEMF")
    dizin = [("TARGETDIR", None, "SourceDir"), ("InstallDirectory", "TARGETDIR", "."), ("include", "InstallDirectory", "inc|include"),
             ("include_cpython", "include", "cpython"), ("libs", "InstallDirectory", "libs:kaynak")] + (dizin_ek or [])  # fmt: skip
    msilib.add_data(db, "Directory", dizin)
    cab = msilib.CAB("cab1")
    bilesen, dosya = [], []
    tmp = yol.parent / (yol.stem + "_k")
    tmp.mkdir()
    for i, (anahtar, (d, icerik)) in enumerate(dosyalar.items(), 1):
        p = tmp / anahtar
        p.write_bytes(icerik)
        sira, _ = cab.append(str(p), anahtar, anahtar)
        bilesen.append((anahtar, msilib.gen_uuid(), d, 0, None, anahtar))
        dosya.append((anahtar, anahtar, f"k{i}.h|{anahtar.rsplit('_', 1)[-1]}", len(icerik), None, None, 0, sira))
    msilib.add_data(db, "Component", bilesen)
    msilib.add_data(db, "File", dosya + (ek_dosya or []))
    if kabin == "#":
        # Windows'un kabin derleyicisi kendi geçici dosyasını TMP'de ANSI adla açar («FCI error 4»)
        gecici = arac_yolu(yol.parent)
        with pytest.MonkeyPatch.context() as mp:
            mp.setenv("TMP", gecici)
            mp.setattr(tempfile, "tempdir", gecici)
            cab.commit(db)
    elif kabin == "dis":
        msilib.add_data(db, "Media", [(1, len(dosya), None, "dis.cab", None, None)])
    db.Commit()
    db.Close()
    return yol


def _kucuk(tmp_path: Path, ma) -> Path:
    return _msi(tmp_path / "kucuk.msi", {"include_Python.h": ("include", b"#define PY 1\n"),
                                         "include_cpython_x.h": ("include_cpython", b"/* cp */\n"),
                                         "libs_python310.lib": ("libs", b"LIB" * 10)})  # fmt: skip


def test_kucuk_MSI_mini_akistan_dogru_yerlere(ma, tmp_path):
    msi = _kucuk(tmp_path, ma)
    yazilan = ma.ac(msi, tmp_path / "hedef")
    assert sorted(yazilan) == ["include/Python.h", "include/cpython/x.h", "libs/python310.lib"]
    assert (tmp_path / "hedef" / "include" / "cpython" / "x.h").read_bytes() == b"/* cp */\n"
    assert (tmp_path / "hedef" / "libs" / "python310.lib").read_bytes() == b"LIB" * 10


def test_buyuk_kabin_normal_FAT_zinciri_ve_mini_FATsiz_baslik(ma, tmp_path):
    veri = os.urandom(20000)
    msi = _msi(tmp_path / "buyuk.msi", {"libs_big.lib": ("libs", veri)})
    assert ma.ac(msi, tmp_path / "h") == ["libs/big.lib"]
    assert (tmp_path / "h" / "libs" / "big.lib").read_bytes() == veri
    b = bytearray(msi.read_bytes())
    struct.pack_into("<I", b, 0x3C, 0xFFFFFFFE)  # mini FAT yok → yalnız büyük akış okunabilir
    cfb = ma.Bilesik(bytes(b))
    assert len(cfb.akis("cab1")) > 4096 and cfb.mfat == []


def test_dongulu_ve_ustsuz_dizin_tablosu_takilmaz(ma, tmp_path):
    msi = _msi(tmp_path / "dongu.msi", {"a_d.h": ("dA", b"a"), "b_e.h": ("dC", b"b")},
               dizin_ek=[("dA", "dB", "a"), ("dB", "dA", "b"), ("dC", "YOK", "c")])  # fmt: skip
    plan, kabin = ma.plan_cikar(msi)
    assert kabin == ["cab1"] and dict(plan)["a_d.h"].endswith("d.h") and dict(plan)["b_e.h"] == "c/e.h"


def test_msi_adi_cozumu(ma):
    kume = ma._MSI_KUME
    iki = chr(0x3800 + (kume.index("b") << 6 | kume.index("a")))
    assert ma.msi_adi(chr(0x4840) + iki + chr(0x4800 + kume.index("Z")) + "\x05x") == "!abZ\x05x"
    assert ma._uzun("kisa|uzun_ad.h") == "uzun_ad.h"


def test_HATA_imzasiz_kesik_buyuk_kok_yok_akis_yok(ma, tmp_path):
    with pytest.raises(ma.MsiHatasi, match="imzası yok"):
        ma.Bilesik(b"PK\x03\x04" + b"\0" * 600)
    v = _kucuk(tmp_path, ma).read_bytes()
    with pytest.raises(ma.MsiHatasi, match="kesik"):
        ma.Bilesik(v[:1024])
    b = bytearray(v)
    struct.pack_into("<I", b, 0x44, 7)
    with pytest.raises(ma.MsiHatasi, match="büyük MSI"):
        ma.Bilesik(bytes(b))
    b = bytearray(v)
    ilk_dizin = struct.unpack_from("<I", b, 0x30)[0]
    ss = 1 << struct.unpack_from("<H", b, 0x1E)[0]
    b[(ilk_dizin + 1) * ss + 0x42] = 1  # kök girdi → depo türü
    with pytest.raises(ma.MsiHatasi, match="kök girdi yok"):
        ma.Bilesik(bytes(b))
    cfb = ma.Bilesik(v)
    with pytest.raises(ma.MsiHatasi, match="akış yok"):
        cfb.akis("olmayan.cab")
    cfb.fat[cfb.girdiler[0][2]] = cfb.girdiler[0][2]  # kendine dönen zincir
    with pytest.raises(ma.MsiHatasi, match="FAT zinciri bozuk"):
        cfb._zincir(cfb.girdiler[0][2])


def test_HATA_dis_kabin_bilesensiz_dosya_kabinde_olmayan(ma, tmp_path):
    with pytest.raises(ma.MsiHatasi, match="dış kabinli"):
        ma.plan_cikar(_msi(tmp_path / "dis.msi", {"libs_a.lib": ("libs", b"a")}, kabin="dis"))
    with pytest.raises(ma.MsiHatasi, match="bileşen YOKBIL tabloda yok"):
        ma.plan_cikar(
            _msi(
                tmp_path / "bil.msi",
                {"libs_a.lib": ("libs", b"a")},
                ek_dosya=[("x_y", "YOKBIL", "y", 1, None, None, 0, 9)],
            )
        )
    msi = _msi(
        tmp_path / "eksik.msi",
        {"libs_a.lib": ("libs", b"a")},
        ek_dosya=[("libs_hayalet", "libs_a.lib", "hayalet.lib", 1, None, None, 0, 9)],
    )
    with pytest.raises(ma.MsiHatasi, match="kabinde yok: libs_hayalet"):
        ma.ac(msi, tmp_path / "h")


def test_kabin_uyeleri_basliktan_ve_CAB_olmayan_akis(ma, tmp_path):
    cfb = ma.Bilesik(_kucuk(tmp_path, ma).read_bytes())
    assert sorted(ma.kabin_uyeleri(cfb.akis("cab1"))) == [
        "include_Python.h",
        "include_cpython_x.h",
        "libs_python310.lib",
    ]
    with pytest.raises(ma.MsiHatasi, match="MSCF"):
        ma.kabin_uyeleri(b"PK" + b"0" * 40)


def test_HATA_expand_dusunce_EYLEMli(ma, tmp_path, monkeypatch):
    msi = _kucuk(tmp_path, ma)
    monkeypatch.setattr(ma.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=5, stdout="", stderr=""))
    with pytest.raises(ma.MsiHatasi, match="expand.exe cab1 çıkış 5"):
        ma.ac(msi, tmp_path / "h")


def test_main_kullanim_liste_hata(ma, tmp_path, capsys):
    assert ma.main([]) == 2
    msi = _kucuk(tmp_path, ma)
    assert ma.main([str(msi), str(tmp_path / "h"), "--liste"]) == 0
    out = capsys.readouterr().out
    assert "include/Python.h" in out and "[OK] kucuk.msi: 3 dosya" in out
    assert ma.main([str(tmp_path / "yok.msi"), str(tmp_path / "h")]) == 1
    (tmp_path / "bozuk.msi").write_bytes(b"x" * 100)
    assert ma.main([str(tmp_path / "bozuk.msi"), str(tmp_path / "h")]) == 1
    assert "EYLEM" in capsys.readouterr().out


def test_main_listesiz_ve_dogrudan_calistirma(ma, tmp_path, monkeypatch, capsys):
    import runpy

    msi = _kucuk(tmp_path, ma)
    assert ma.main([str(msi), str(tmp_path / "h")]) == 0
    assert "include/Python.h" not in capsys.readouterr().out, "--liste yokken dosya adları basılmamalı"
    monkeypatch.setattr(sys, "argv", [str(ARAC)])
    with pytest.raises(SystemExit) as e:
        runpy.run_path(str(ARAC), run_name="__main__")
    assert e.value.code == 2

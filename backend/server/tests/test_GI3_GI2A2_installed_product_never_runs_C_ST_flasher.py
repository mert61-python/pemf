# -*- coding: utf-8 -*-
"""GI3 · GI2-A.2 (DÜŞÜK) — kurulu üründe paketteki yakıcı (st-flash / CubeProgrammer) eksik ya da sha'sı tutmazsa `yakici_bul` PATH'ten
sonra `CLI_ARAMA`'ya düşüyor ve `C:\\ST` altında bulduğu İLK `STM32_Programmer_CLI.exe`'yi SHA DOĞRULAMASIZ çalıştırıyordu (yedek okuma,
ST-Link listesi, yakma). `C:\\ST` standart kullanıcının yazabildiği yer: `C:\\` kökünde `Authenticated Users:(AD)` + alt klasörlere
devralınan `(OI)(CI)(IO)(M)` — bu PC'de `icacls C:\\ST` → `Authenticated Users:(I)(M)` (GI3'te salt okuma ile ölçüldü). Çok kullanıcılı
PC'de başka bir standart hesap oraya ikili bırakır; operatör hesabındaki backend açılış yakmasında onu çalıştırırdı.

Kural: kurulu (donmuş) üründe standart kullanıcının yazabildiği arama kökleri (`KULLANICI_YAZILIR_KOKLER` = `C:\\ST`) ARANMAZ. Y347'nin
geçici yolu AYNEN: st.com'dan ayrı kurulan STM32CubeProgrammer (`C:\\Program Files\\STMicroelectronics`, yalnız yönetici yazar) ve PATH
(Y321 "bugünkü sıra") kullanılır. Kaynaktan / tezgâh koşusu (CubeIDE `C:\\ST`) AYNEN.

EN ALT kat sahte: dosya sistemi (tmp — gerçek `C:\\ST` ARANMAZ), `sys.frozen` / `sys.executable`, `shutil.which`, `CLI_ARAMA` +
`KULLANICI_YAZILIR_KOKLER` tmp kökleri, süreç başlatma `subprocess.run` (gerçek yakıcı ÇALIŞTIRILMAZ; çağrılan argv kaydedilir)."""

from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest
from pemf_backend.update import stm_flash as sy

CLI_ADI = "STM32_Programmer_CLI.exe"


@pytest.fixture()
def dunya(monkeypatch, tmp_path):
    st_kok = tmp_path / "ST"  # `C:\ST` yerine (standart kullanıcı yazabilir)
    pf_kok = tmp_path / "PF" / "STMicroelectronics"  # `C:\Program Files\STMicroelectronics` yerine (yalnız yönetici)
    monkeypatch.setattr(sy, "CLI_ARAMA", (st_kok, pf_kok))
    monkeypatch.setattr(sy, "KULLANICI_YAZILIR_KOKLER", (st_kok,), raising=False)
    which = {"yol": None}
    monkeypatch.setattr(sy.shutil, "which", lambda ad, *a, **k: which["yol"] if ad == "STM32_Programmer_CLI" else None)
    calisan: list[list[str]] = []

    def _run(argv, *a, **k):
        calisan.append([str(x) for x in argv])
        return subprocess.CompletedProcess(argv, 1, "", "sahte: yakıcı çalıştırılmadı")

    monkeypatch.setattr(sy.subprocess, "run", _run)
    return {
        "tmp": tmp_path,
        "st": st_kok,
        "program_files": pf_kok,
        "which": which,
        "calisan": calisan,
        "mp": monkeypatch,
    }


def _kurulu(d, paket: str = "yok") -> Path:
    """Donmuş ürün kökü. `paket`: yok (tools klasörü yok) · stflash_bozuk (st-flash sha'sı listeyle tutmuyor)."""
    be = d["tmp"] / "kur" / "PEMF_Backend"
    be.mkdir(parents=True)
    (be / "PEMF_Backend.exe").write_bytes(b"MZ")
    if paket == "stflash_bozuk":
        st = be / "tools" / "stlink"
        (st / "bin").mkdir(parents=True)
        (st / "bin" / "st-flash.exe").write_bytes(b"MZ-st-flash-DEGISTI")
        (st / "bin" / "st-info.exe").write_bytes(b"MZ-st-info")
        dosyalar = {
            "bin/st-flash.exe": {"sha256": hashlib.sha256(b"MZ-st-flash").hexdigest()},
            "bin/st-info.exe": {"sha256": hashlib.sha256(b"MZ-st-info").hexdigest()},
        }
        (st / "stlink_dosyalari.json").write_text(
            json.dumps({"surum": "1.9.0", "dosyalar": dosyalar}), encoding="utf-8"
        )
    d["mp"].setattr(sys, "frozen", True, raising=False)
    d["mp"].setattr(sys, "executable", str(be / "PEMF_Backend.exe"))
    return be


def _ek(kok: Path, *parca: str) -> Path:
    exe = kok.joinpath(*parca, CLI_ADI)
    exe.parent.mkdir(parents=True, exist_ok=True)
    exe.write_bytes(b"MZ-yerlestirilmis")
    return exe


def _ikili(tmp: Path) -> Path:
    p = tmp / "pemf_stm32.bin"
    p.write_bytes(b"\0" * 64)
    return p


@pytest.mark.parametrize("paket", ["yok", "stflash_bozuk"])
def test_GI2A2_kurulu_urunde_C_ST_altina_birakilan_yakici_CALISTIRILMAZ(dunya, paket):
    _kurulu(dunya, paket)
    ekilen = _ek(dunya["st"], "STM32CubeIDE_1.16.0", "plugins", "tools", "bin")

    s = sy.yakma_akisi(
        _ikili(dunya["tmp"]), guvenlik_kontrolu=lambda: (True, "sahte: seans yok"), yedek_dizin=dunya["tmp"] / "y"
    )

    calisan_ikililer = [Path(a[0]) for a in dunya["calisan"]]
    assert ekilen not in calisan_ikililer, (
        f"kurulu üründe standart kullanıcının yazabildiği kökteki ikili SHA doğrulamasız ÇALIŞTIRILDI: {dunya['calisan']}"
    )
    assert s.kod == sy.YAKICI_YOK and s.ozet == sy.YAKICI_YOK_METNI, s
    assert dunya["calisan"] == []
    yol, aciklama = sy.yakici_bul()
    assert yol is None
    assert str(dunya["st"]) not in aciklama and str(dunya["program_files"]) in aciklama, (
        aciklama
    )  # aranan kökler DOĞRU söylenir


def test_GI2A2_KARSIT_kurulu_urunde_ProgramFiles_CubeProgrammer_KULLANILIR_C_ST_ATLANIR(dunya):
    """Y347 geçici yolu: st.com'dan kurulan CubeProgrammer (yönetici kökü) kullanılır — `C:\\ST`'deki ikili ondan ÖNCE sıralansa da seçilmez."""
    _kurulu(dunya)
    ekilen = _ek(dunya["st"], "x", "bin")
    kurulu = _ek(dunya["program_files"], "STM32Cube", "STM32CubeProgrammer", "bin")

    yol, aciklama = sy.yakici_bul()
    assert yol == kurulu and str(dunya["program_files"]) in aciklama, (yol, aciklama)
    sy.yakma_akisi(
        _ikili(dunya["tmp"]), guvenlik_kontrolu=lambda: (True, "sahte: seans yok"), yedek_dizin=dunya["tmp"] / "y"
    )
    assert dunya["calisan"] and all(Path(a[0]) == kurulu for a in dunya["calisan"]), dunya["calisan"]
    assert ekilen not in [Path(a[0]) for a in dunya["calisan"]]


def test_GI2A2_KARSIT_kurulu_urunde_PATH_sirasi_AYNEN_Y321(dunya):
    _kurulu(dunya)
    _ek(dunya["st"], "x", "bin")
    path_cli = _ek(dunya["tmp"], "path")
    dunya["which"]["yol"] = str(path_cli)
    yol, aciklama = sy.yakici_bul()
    assert yol == path_cli and "PATH" in aciklama


def test_GI2A2_KARSIT_kaynaktan_kosuda_C_ST_AYNEN_aranir(dunya):
    """Kaynak / tezgâh koşusu (donmuş değil, CubeIDE `C:\\ST`): bugünkü sıra AYNEN — paket yok, `C:\\ST` ilk kök."""
    dunya["mp"].delattr(sys, "frozen", raising=False)
    ekilen = _ek(dunya["st"], "STM32CubeIDE", "bin")
    _ek(dunya["program_files"], "STM32CubeProgrammer", "bin")
    yol, aciklama = sy.yakici_bul()
    assert yol == ekilen and str(dunya["st"]) in aciklama
    dunya["mp"].setattr(sy, "CLI_ARAMA", (dunya["tmp"] / "hic",))
    yol, aciklama = sy.yakici_bul()
    assert yol is None and str(dunya["tmp"] / "hic") in aciklama


def test_GI2A2_varsayilan_kokler_C_ST_kullanici_yazilir_ProgramFiles_DEGIL():
    """Modül sabitleri (fixture'sız): `C:\\ST` hâlâ aranır (kaynak / tezgâh) ama kullanıcı-yazılır; Program Files kökü değil."""
    assert Path(r"C:\ST") in sy.CLI_ARAMA and Path(r"C:\ST") in sy.KULLANICI_YAZILIR_KOKLER
    assert Path(r"C:\Program Files\STMicroelectronics") in sy.CLI_ARAMA
    assert Path(r"C:\Program Files\STMicroelectronics") not in sy.KULLANICI_YAZILIR_KOKLER

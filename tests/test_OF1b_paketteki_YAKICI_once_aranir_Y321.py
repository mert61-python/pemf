# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1 b (istem 64) · Y321 — yakıcı (`STM32_Programmer_CLI`) KURULUM PAKETİNDE; `programmer_cli()` ÖNCE paketteki sabit sürümü arar.

Sahip (25-11): "müşteri bilgisayarı latte panda olcak zaten. kurulum paketimize ekleyelim". LattePanda'da CubeIDE YG2'de kaldırıldı →
yakıcı yalnız PATH / `C:\\ST` / `C:\\Program Files\\STMicroelectronics` altında aranıyordu, orada YOK. Artık sıra:
  1. kurulu (donmuş) üründe `<PEMF_Backend>\\tools\\stm32prog\\bin\\STM32_Programmer_CLI.exe` — sürüm SABİT: aynı klasördeki
     `stm32prog_dosyalari.json` exe'nin sha256'sını taşır (paketleme `tools/build/stm32prog_paket.py`); sha tutmazsa / liste yoksa /
     bozuksa paketteki DENENMEZ (elle değiştirilmiş ya da yarım ikili karta dokunmaz),
  2. bugünkü sıra AYNEN (PATH → `CLI_ARAMA` glob).
EN ALT kat sahte: dosya sistemi (tmp), `sys.frozen` / `sys.executable`, `shutil.which`, `CLI_ARAMA`. Yakıcı ÇALIŞTIRILMAZ (yalnız bulunur;
bekçi `altsurec.log` "programmer" 0).
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import pytest
from pemf_backend.update import stm_yakma as sy

EXE_REL = "bin/STM32_Programmer_CLI.exe"


def _paket(kok: Path, *, exe: bytes | None = b"MZ-sahte-yakici", liste: object = "dogru") -> Path:
    """`<kok>/PEMF_Backend/{PEMF_Backend.exe, tools/stm32prog/...}` — dönüş: sahte `sys.executable`."""
    be = kok / "PEMF_Backend"
    d = be / "tools" / "stm32prog"
    (d / "bin").mkdir(parents=True)
    (be / "PEMF_Backend.exe").write_bytes(b"MZ")
    if exe is not None:
        (d / EXE_REL).write_bytes(exe)
    if liste == "dogru":
        veri = {
            "surum": "2.18.0",
            "dosyalar": {EXE_REL: {"sha256": hashlib.sha256(exe or b"").hexdigest(), "boyut": len(exe or b"")}},
        }
        (d / "stm32prog_dosyalari.json").write_text(json.dumps(veri), encoding="utf-8")
    elif liste == "yanlis_sha":
        veri = {"surum": "2.18.0", "dosyalar": {EXE_REL: {"sha256": "0" * 64, "boyut": 1}}}
        (d / "stm32prog_dosyalari.json").write_text(json.dumps(veri), encoding="utf-8")
    elif isinstance(liste, str) and liste.startswith("ham:"):
        (d / "stm32prog_dosyalari.json").write_text(liste[4:], encoding="utf-8")
    return be / "PEMF_Backend.exe"


@pytest.fixture()
def ortam(monkeypatch, tmp_path):
    """PATH'te ve CLI_ARAMA'da AYRI sahte yakıcılar (bugünkü sıranın ikinci / üçüncü adayları); gerçek C:\\ST ARANMAZ."""
    path_cli = tmp_path / "path" / "STM32_Programmer_CLI.exe"
    path_cli.parent.mkdir()
    path_cli.write_bytes(b"MZ-path")
    glob_kok = tmp_path / "ST"
    (glob_kok / "x" / "bin").mkdir(parents=True)
    glob_cli = glob_kok / "x" / "bin" / "STM32_Programmer_CLI.exe"
    glob_cli.write_bytes(b"MZ-glob")
    yol = {"which": str(path_cli)}
    monkeypatch.setattr(sy.shutil, "which", lambda ad, *a, **k: yol["which"] if ad == "STM32_Programmer_CLI" else None)
    monkeypatch.setattr(sy, "CLI_ARAMA", (glob_kok, tmp_path / "yok"))
    return {"tmp": tmp_path, "path": path_cli, "glob": glob_cli, "yol": yol, "mp": monkeypatch}


def _donmus(o, exe_yolu: Path | None):
    if exe_yolu is None:
        o["mp"].delattr(sys, "frozen", raising=False)
    else:
        o["mp"].setattr(sys, "frozen", True, raising=False)
        o["mp"].setattr(sys, "executable", str(exe_yolu))


def test_KRITIK_OF1b_kurulu_urunde_PAKETTEKI_yakici_ONCE(ortam):
    _donmus(ortam, _paket(ortam["tmp"] / "kur"))
    bulunan = sy.programmer_cli()
    beklenen = ortam["tmp"] / "kur" / "PEMF_Backend" / "tools" / "stm32prog" / "bin" / "STM32_Programmer_CLI.exe"
    assert bulunan is not None and Path(bulunan).resolve() == beklenen.resolve(), (
        f"kurulu üründe paketteki sabit sürümlü yakıcı ÖNCE aranmalı (PATH'teki de vardı): {bulunan}"
    )
    yol, aciklama = sy.yakici_bul()
    assert yol is not None and "paketteki yakıcı" in aciklama and "2.18.0" in aciklama, aciklama


@pytest.mark.parametrize(
    "durum,paket_kw",
    [
        ("sha tutmuyor (elle değiştirilmiş / yarım)", {"liste": "yanlis_sha"}),
        ("liste yok", {"liste": None}),
        ("liste bozuk JSON", {"liste": "ham:{bozuk"}),
        ("liste alanı yok", {"liste": "ham:{\"dosyalar\": {}}"}),
        ("liste nesne değil", {"liste": "ham:[1, 2]"}),
        ("exe yok", {"exe": None}),
    ],
)
def test_KRITIK_OF1b_paketteki_BOZUK_ya_da_EKSIKSE_bugunku_siraya_DUSER(ortam, durum, paket_kw):
    _donmus(ortam, _paket(ortam["tmp"] / "kur", **paket_kw))
    bulunan = sy.programmer_cli()
    assert bulunan is not None and Path(bulunan) == ortam["path"], (
        f"{durum}: bugünkü sıraya (PATH) düşmeliydi: {bulunan}"
    )
    _yol, aciklama = sy.yakici_bul()
    assert "paketteki" in aciklama, f"{durum}: neden paketteki kullanılmadığı söylenmiyor: {aciklama!r}"


def test_KRITIK_OF1b_kaynaktan_kosuda_paket_ARANMAZ_bugunku_sira_AYNEN(ortam):
    """Kaynaktan (donmuş değil) koşu: `sys.executable` yanında paket klasörü olsa da bakılmaz — PATH → glob sırası aynen."""
    exe = _paket(ortam["tmp"] / "kur")
    ortam["mp"].setattr(sys, "executable", str(exe))
    _donmus(ortam, None)
    assert Path(sy.programmer_cli()) == ortam["path"]
    ortam["yol"]["which"] = None
    assert Path(sy.programmer_cli()) == ortam["glob"], "PATH yokken CLI_ARAMA glob'u (bugünkü ikinci aday)"
    ortam["mp"].setattr(sy, "CLI_ARAMA", (ortam["tmp"] / "hic",))
    assert sy.programmer_cli() is None
    yol, aciklama = sy.yakici_bul()
    assert yol is None and "bulunamadı" in aciklama, aciklama


def test_KRITIK_OF1b_yakici_YOKKEN_sonuc_EYLEM_soyler(ortam, tmp_path):
    """YAKICI_YOK sonucu "CubeIDE kurulu mu?" demez — ne yapılacağını söyler (uygulamayı güncelle / yeniden kur ya da CubeProgrammer)."""
    ikili = tmp_path / "fw.bin"
    ikili.write_bytes(b"\0" * 64)
    ortam["yol"]["which"] = None
    ortam["mp"].setattr(sy, "CLI_ARAMA", (tmp_path / "hic",))
    _donmus(ortam, None)
    s = sy.yakma_akisi(ikili, guvenlik_kontrolu=lambda: (True, "sahte: seans yok"))
    assert s.kod == sy.YAKICI_YOK, s
    assert "CubeIDE kurulu mu" not in s.ozet and "STM32CubeProgrammer" in s.ozet and "yeniden kurun" in s.ozet, s.ozet


def test_KRITIK_OF1b_yedekten_geri_donus_yakici_YOKKEN_ayni_EYLEM_metni(ortam, tmp_path):
    """Y82 yarım yakma kurtarması (`yedekten_geri_don`) da aynı eylem metnini döner — iki yerde iki ayrı "CubeIDE kurulu mu?" kalmaz."""
    yedek = tmp_path / "yedek.bin"
    yedek.write_bytes(b"\1" * 64)
    ortam["yol"]["which"] = None
    ortam["mp"].setattr(sy, "CLI_ARAMA", (tmp_path / "hic",))
    _donmus(ortam, None)
    s = sy.yedekten_geri_don(yedek, guvenlik_kontrolu=lambda: (True, "sahte: seans yok"))
    assert s.kod == sy.YAKICI_YOK and s.ozet == sy.YAKICI_YOK_METNI, s

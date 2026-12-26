# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""S-OF.7 + S-OF.2 / S-OF.5 (istem 64, sahip 28-11 "önerdiğinle devam") — kart yazılımı yakıcısının YENİDEN DAĞITIM İZNİ ve LGPL kaynak teklifi.

Bulgu (OF1 sonrası): STM32_Programmer_CLI'nin STATİK içe aktardığı SEGGER `JLink_x64.dll` SEGGER lisansıyla (CubeIDE J-Link eklentisi
`Doc/LicenseIncGUI.txt` §2 "Any (re)distribution or shipment of the SOFTWARE requires the prior written authorization from SEGGER in each
instance", §3(b)) yazılı izin olmadan dağıtılamaz; ST'nin SLA0048'i SEGGER koşullarını aşamaz. Karar: sabit listede `yeniden_dagitim.izin`
JSON `true` olmadıkça yakıcı YAYIN paketine GİRMEZ (müşteri makinesine bağımsız STM32CubeProgrammer — ürün `C:\\Program Files\\
STMicroelectronics` altında bulur); OF2 tatbikat kiti açık `PEMF_STM32PROG_IC_TEST=1` ile koyar ve "YAYINLANAMAZ" damgalanır; yayın
kapısı izinsiz yakıcılı deps'i DURDURUR. Ölçü: GERÇEK `make_base_zip` (alt süreç) + GERÇEK kapı + depodaki sabit liste.
LGPL: NOTICE'ın yazılı kaynak kodu teklifi şirket künyesiyle (`frontend/ui/src/config/firma.ts`, tek kaynak) AYNI.
"""

from __future__ import annotations

import json
import os
import re
import sys
import zipfile
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(KOK / "tools" / "build"))
sys.path.insert(0, str(KOK / "tools" / "release"))
import kart_tutarlilik_kapisi as kk  # noqa: E402
import stm32prog_paket as sp  # noqa: E402
from test_OF1b_yakici_PAKETLEME_make_base_zip import _ICERIK, _kaynak_ve_liste, _paketle  # noqa: E402


@pytest.fixture(autouse=True)
def _stlink_listesi_DOGRULANMAMIS(tmp_path_factory):
    """OF2 (istem 64, 02-12) depodaki st-flash listesini tezgâhta DOĞRULANDI yaptı → kapı / make_base_zip yayın kipinde st-flash'ı pakette
    ŞART koşar. Bu dosyanın konusu CubeProgrammer'ın (SEGGER) yeniden dağıtım izni (st-flash değil); st-flash'ın iki durumu
    `test_OF1c_stlink_PAKETLEME_ve_KART_KAPISI_Y347.py`'de (make_base_zip DOGRULANMIS / DOGRULANMAMIS + KAPI_TABLOSU). Liste DOĞRULANMAMIŞ
    kopyaya sabitlenir (alt süreç make_base_zip de `os.environ`'dan alır) → bu testler depodaki bayrağa bağlı kalmaz. `monkeypatch` YOK:
    ortam elle kaydedilip geri yüklenir (autouse + monkeypatch yıkım sırası dersi)."""
    veri = json.loads((KOK / "tools" / "build" / "stlink_dosyalari.json").read_text(encoding="utf-8"))
    veri["tezgah_dogrulamasi"] = {
        "dogrulandi": False,
        "neden": "test: doğrulanmamış liste (bu dosyanın konusu st-flash değil)",
    }
    yol = tmp_path_factory.mktemp("stlink_liste") / "stlink_dosyalari.json"
    yol.write_text(json.dumps(veri, ensure_ascii=False), encoding="utf-8")
    once = os.environ.get("PEMF_STLINK_LISTE")
    os.environ["PEMF_STLINK_LISTE"] = str(yol)
    try:
        yield
    finally:
        if once is None:
            os.environ.pop("PEMF_STLINK_LISTE", None)
        else:
            os.environ["PEMF_STLINK_LISTE"] = once


def test_KRITIK_SOF7_DEPODAKI_sabit_liste_yeniden_dagitim_IZINSIZ_ve_NEDENI_SEGGER():
    liste = sp.liste_oku()
    assert sp.dagitim_izni(liste) is False, "SEGGER yazılı izni kaydedilmeden izin açılmış"
    d = liste["yeniden_dagitim"]
    assert "JLink_x64.dll" in d["neden"] and "prior written authorization from SEGGER" in d["neden"], d
    assert "LicenseIncGUI.txt" in d["kanit"] and sp.IC_TEST_ANAHTARI in d["nasil_acilir"], d


@pytest.mark.parametrize(
    "alan,izin",
    [
        (None, False),
        ({"izin": "true"}, False),
        ({"izin": 1}, False),
        ({}, False),
        ("izin", False),
        ({"izin": True}, True),
    ],
)
def test_SOF7_izin_YALNIZ_json_true(alan, izin):
    liste = {"surum": "1", "dosyalar": {}}
    if alan is not None:
        liste["yeniden_dagitim"] = alan
    assert sp.dagitim_izni(liste) is izin
    assert isinstance(sp.izin_nedeni(liste), str)


def test_KRITIK_SOF7_izinsiz_liste_kaynak_VARKEN_bile_yakici_PAKETE_GIRMEZ_ic_test_anahtariyla_girer(
    tmp_path, monkeypatch
):
    kaynak, liste = _kaynak_ve_liste(tmp_path, izin=False)
    monkeypatch.delenv(sp.IC_TEST_ANAHTARI, raising=False)
    ogeler, durum = sp.paket_ogeleri(kaynak, liste)
    assert ogeler == [] and durum.startswith("İZİNSİZ") and sp.IC_TEST_ANAHTARI in durum, durum
    monkeypatch.setenv(sp.IC_TEST_ANAHTARI, "0")
    assert sp.paket_ogeleri(kaynak, liste)[0] == [], "yalnız açık '1' iç test anahtarıdır"
    monkeypatch.setenv(sp.IC_TEST_ANAHTARI, "1")
    ogeler, durum = sp.paket_ogeleri(kaynak, liste)
    assert ogeler and "İÇ TEST — YAYINLANAMAZ" in durum, durum


def _deps_adlari(tmp: Path) -> set[str]:
    with zipfile.ZipFile(tmp / "cikti" / "base-deps.zip") as z:
        return set(z.namelist())


def test_KRITIK_SOF7_make_base_zip_izinsizde_yakicisiz_NORMAL_ic_testte_DAMGALI(tmp_path, monkeypatch):
    kaynak, liste = _kaynak_ve_liste(tmp_path, izin=False)
    monkeypatch.delenv(sp.IC_TEST_ANAHTARI, raising=False)
    r = _paketle(tmp_path / "a", kaynak, liste)
    assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-800:]
    assert not any(a.startswith(sp.ARC_ONEKI) for a in _deps_adlari(tmp_path / "a")), (
        "izinsiz yakıcı YAYIN paketine girdi"
    )
    assert "İZİNSİZ" in r.stdout and "PAKETTE YOK — bu paket YAYINLANAMAZ" not in r.stdout, r.stdout[-800:]
    monkeypatch.setenv(sp.IC_TEST_ANAHTARI, "1")
    r = _paketle(tmp_path / "b", kaynak, liste)
    assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-800:]
    assert {sp.ARC_ONEKI + x for x in _ICERIK} <= _deps_adlari(tmp_path / "b")
    assert "IC TEST — izinsiz yakici (SEGGER JLink_x64.dll) PAKETTE — bu paket YAYINLANAMAZ" in r.stdout, r.stdout[
        -800:
    ]


@pytest.fixture()
def izinsiz_paket(tmp_path, monkeypatch):
    _kaynak, liste = _kaynak_ve_liste(tmp_path, izin=False)
    monkeypatch.setenv("PEMF_STM32PROG_LISTE", str(liste))
    d = tmp_path / "assets" / "release"
    d.mkdir(parents=True)
    (d / "firmware_uyum.json").write_text(
        (KOK / "assets" / "release" / "firmware_uyum.json").read_text(encoding="utf-8"), encoding="utf-8"
    )
    return d


def test_KRITIK_SOF7_kapi_izinsizde_yakicisiz_deps_GECER_ve_musteri_makinesi_notunu_soyler(izinsiz_paket):
    with zipfile.ZipFile(izinsiz_paket / "base-deps.zip", "w") as z:
        z.writestr("PEMF_Backend/_internal/torch/lib.dll", b"x")
    bulgu, bilgi = kk.denetle(izinsiz_paket / "firmware_uyum.json", "1.9.56", izinsiz_paket)
    assert bulgu == [], bulgu
    assert any("yakıcı pakette DEĞİL" in b and "STM32CubeProgrammer" in b for b in bilgi), bilgi


def test_KRITIK_SOF7_kapi_izinsiz_yakici_TASIYAN_deps_i_DURDURUR(izinsiz_paket):
    with zipfile.ZipFile(izinsiz_paket / "base-deps.zip", "w") as z:
        z.writestr(sp.ARC_ONEKI + sp.EXE_REL, b"MZ")
    bulgu, _bilgi = kk.denetle(izinsiz_paket / "firmware_uyum.json", "1.9.56", izinsiz_paket)
    assert any("yeniden dağıtım izni kayıtlı değil" in b and "YAYINLANAMAZ" in b for b in bulgu), bulgu
    assert kk.main(["--istemci", "1.9.56", "--paket-dizini", str(izinsiz_paket)]) == 1


def _firma() -> dict[str, str]:
    ts = (KOK / "frontend" / "ui" / "src" / "config" / "firma.ts").read_text(encoding="utf-8")
    return dict(re.findall(r'^\s+(\w+): "([^"]*)",', ts, re.M))


def test_KRITIK_SOF2_LGPL_yazili_kaynak_teklifi_NOTICE_ta_ve_FIRMA_kunyesiyle_AYNI():
    import lisans_envanteri_uret as u

    f = _firma()
    assert (u.TEKLIF_UNVAN, u.TEKLIF_ADRES, u.TEKLIF_EPOSTA) == (f["kisaUnvan"], f["adres"], f["eposta"]), (
        "NOTICE kaynak teklifinin künyesi firma.ts'den AYRIŞTI — biri değişince diğeri de"
    )
    teklif = u._kaynak_teklifi()
    assert "en az üç yıl" in teklif and "gönderim maliyeti" in teklif and f["eposta"] in teklif
    metin = (KOK / "THIRD_PARTY_LICENSES.md").read_text(encoding="utf-8").replace("\r\n", "\n")
    assert teklif in metin and u._lgpl_bolumu() in metin and u._yakici_bolumu() in metin, "NOTICE üreteçten farklı"
    assert "içinde statik zlib 1.3.1.1" in metin and "SEGGER'in\nyazılı iznine bağlıdır" in metin

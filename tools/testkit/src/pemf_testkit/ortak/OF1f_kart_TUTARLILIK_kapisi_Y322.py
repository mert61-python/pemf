# -*- coding: utf-8 -*-
"""`test_OF1f_kart_TUTARLILIK_kapisi_Y322` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import hashlib
import json
import os
import zipfile
from pathlib import Path

import kart_tutarlilik_kapisi as kk
import pytest
import stm32prog_paket as sp

from pemf_testkit import kok

KOK = kok()
_YAKICI = {sp.EXE_REL: b"MZ-cli", sp.SLA_REL: b"<html>SLA0048"}


@pytest.fixture(autouse=True)
def _stlink_listesi_DOGRULANMAMIS(tmp_path_factory):
    """OF2 (istem 64, 02-12) depodaki st-flash listesini tezgâhta DOĞRULANDI yaptı → kapı yayın kipinde st-flash'ı pakette ŞART koşar.
    Bu dosyanın konusu kart kuralı ↔ ikili tutarlılığı (st-flash değil); st-flash'ın iki durumu `test_OF1c_stlink_PAKETLEME_ve_KART_KAPISI_
    Y347.py`'de (KAPI_TABLOSU). Liste DOĞRULANMAMIŞ kopyaya sabitlenir → bu testler depodaki bayrağa bağlı kalmaz. `monkeypatch` YOK:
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


@pytest.fixture()
def paket(tmp_path, monkeypatch):
    """Sahte paket dizini: sabit listeyle BİREBİR yakıcı taşıyan base-deps (yeniden dağıtım İZİNLİ liste) + (istenirse) uyum / ikili."""
    liste = tmp_path / "liste.json"
    liste.write_text(
        json.dumps(
            {
                "surum": "2.18.0",
                "yeniden_dagitim": {"izin": True, "neden": "sahte"},  # S-OF.7 izinsiz kol: test_OF1_SOF7_SEGGER_izni_…
                "dosyalar": {r: {"sha256": hashlib.sha256(b).hexdigest(), "boyut": len(b)} for r, b in _YAKICI.items()},
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("PEMF_STM32PROG_LISTE", str(liste))
    d = tmp_path / "assets" / "release"
    d.mkdir(parents=True)
    with zipfile.ZipFile(d / "base-deps.zip", "w") as z:
        for r, b in _YAKICI.items():
            z.writestr(sp.ARC_ONEKI + r, b)
        z.writestr(sp.ARC_ONEKI + sp.LISTE_ADI, liste.read_bytes())
    return d


def _kos(d: Path, istemci="1.9.56", **kw) -> tuple[int, list[str], list[str]]:
    bulgu, bilgi = kk.denetle(kw.pop("uyum", d / "firmware_uyum.json"), istemci, d, kw.pop("deps", None))
    return (1 if bulgu else 0), bulgu, bilgi

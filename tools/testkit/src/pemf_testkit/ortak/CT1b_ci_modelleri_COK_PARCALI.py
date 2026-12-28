# -*- coding: utf-8 -*-
"""`test_CT1b_ci_modelleri_COK_PARCALI` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import importlib.util
import io
import json
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
_spec = importlib.util.spec_from_file_location("ci_modelleri_ct1b", KOK / "tools" / "ci" / "ci_modelleri.py")
cm = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cm)
ICERIK = {
    "modeller/ai_hub/a/buyuk.onnx": b"A" * 700,
    "modeller/ai_hub/b/orta.pt": b"B" * 500,
    "modeller/ai_hub/c/kucuk.pkl": b"C" * 300,
    "depo/ai_hub/PEMF_AI_Test_Girdileri/x.jpg": b"J" * 200,
}


#: Paketteki ad (VERİ adı, değişmez) → depodaki bugünkü klasör. Elle yazılı: `cm.DEPO_YERI`den türetilseydi yanlış eşleme görünmezdi.
_DEPODA = {"ai_hub/PEMF_AI_Test_Girdileri/x.jpg": "backend/ai/src/pemf_ai/PEMF_AI_Test_Girdileri/x.jpg"}


def _kaynak(tmp_path: Path) -> tuple[Path, Path, Path]:
    modeller, depo = tmp_path / "rel", tmp_path / "repo"
    for y, b in ICERIK.items():
        kok, goreli = y.split("/", 1)
        p = modeller / goreli if kok == "modeller" else depo / _DEPODA[goreli]
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b)
    liste = tmp_path / "liste.json"
    liste.write_text(
        json.dumps({"kaynak": {"url": ""}, "dosyalar": [{"yol": y, "sha256": "0" * 64} for y in ICERIK]}),
        encoding="utf-8",
    )
    return modeller, depo, liste


def _paketle(tmp_path: Path, ust: int = 1000) -> tuple[Path, list[Path]]:
    modeller, depo, liste = _kaynak(tmp_path)
    assert cm.paketle(modeller, depo, tmp_path / "out" / "paket.zip", liste, parca_ust=ust) == 0
    meta = json.loads(liste.read_text(encoding="utf-8"))["paket"]
    return liste, [tmp_path / "out" / p["ad"] for p in meta["parcalar"]]


@pytest.fixture(autouse=True)
def _ortam_temiz(monkeypatch):
    monkeypatch.delenv("PEMF_CI_MODEL_KAYNAGI", raising=False)
    monkeypatch.delenv("PEMF_CI_MODEL_ANAHTARI", raising=False)


class _Yanit(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _acici(parcalar: list[Path], kayit: list):
    adres = {f"https://ornek.invalid/{i}": p.read_bytes() for i, p in enumerate(parcalar)}

    def ac(istek, timeout):
        kayit.append(istek)
        return _Yanit(adres[istek.full_url])

    return " ".join(adres), ac

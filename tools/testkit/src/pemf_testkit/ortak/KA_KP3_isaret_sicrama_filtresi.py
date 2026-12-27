# -*- coding: utf-8 -*-
"""`test_KA_KP3_isaret_sicrama_filtresi` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest

from pemf_testkit import ka_fikstur_yardimci as fy


def _kik():
    from pemf_backend.cabin import kabin_isaret_konumu

    return kabin_isaret_konumu


def _sd():
    from pemf_ai.cv_ortak import sabit_duzlem

    return sabit_duzlem


KARE = {"indeks": 0, "kimlik": None}


@pytest.fixture()
def kok(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_hedef as hedef

    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    izler = []
    monkeypatch.setattr(_kik(), "_denetim_izi", lambda olay, yuk: izler.append(olay) or True)
    _kik()._aday.clear()
    return {"yol": tmp_path, "izler": izler}


def _ref_yaz(kok) -> bytes:
    _sd().kaydet(kok["yol"], fy.kal_sozlugu("ref"))
    return _dosya(kok)


def _dosya(kok) -> bytes:
    return (kok["yol"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").read_bytes()

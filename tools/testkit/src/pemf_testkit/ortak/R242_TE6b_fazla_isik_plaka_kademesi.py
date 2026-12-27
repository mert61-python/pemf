# -*- coding: utf-8 -*-
"""`test_R242_TE6b_fazla_isik_plaka_kademesi` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

from pemf_testkit import ka_fikstur_yardimci as fy

#: Gerçek P (bütün laboratuvar ışıkları) kareleri — 2.4.1 / ed2f3b73'te ikisi de geometri kapısında REDDEDİLİYORDU (kısmi dörtgen).
P_KARELER = ("06_plaka_orta_P__b_odak_150", "12_plaka_halkakenari_P__b_odak_150")


def _sd():
    from pemf_ai.cv_ortak import sabit_duzlem

    return sabit_duzlem


def _hat(tmp_path):
    """AI Pro petri hattı (sabit düzlem kalibrasyonu REF, YOLO yalnız ipucu → Hough + ECC; KP1 testinin hattı)."""
    from pemf_testkit.ortak.KD_sabit_duzlem_kalibrasyonu import _petri

    _sd().kaydet(tmp_path, fy.kal_sozlugu("ref"))
    duz = _sd().yukle(tmp_path)
    assert duz[0] is not None, duz
    return _petri(duz, tmp_path, kamera_indeksi=0)

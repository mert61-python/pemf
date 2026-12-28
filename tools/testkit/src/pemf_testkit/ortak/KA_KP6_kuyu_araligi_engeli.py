# -*- coding: utf-8 -*-
"""`test_KA_KP6_kuyu_araligi_engeli` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

from pemf_testkit import sabit_duzlem_sahne as sh
from pemf_testkit.ortak.KD_sabit_duzlem_kalibrasyonu import _petri, _sentetik_kayit, sentetik


def _sd():
    from pemf_ai.cv_ortak import sabit_duzlem

    return sabit_duzlem


def _sahte_aralik(monkeypatch, sapma):
    sd = _sd()

    def _ka(harita, H, satir, sutun, aralik, y, *, tolerans):
        return {
            "sutun_mm": 19.3 * (1 + sapma),
            "satir_mm": 19.3 * (1 + sapma),
            "beklenen_mm": 19.3,
            "sapma": sapma,
            "tolerans": tolerans,
            "gecti": sapma <= tolerans,
        }

    monkeypatch.setattr(sd, "kuyu_araligi", _ka)


def _isle(sentetik, tmp_path, *, ek=None):  # noqa: F811
    duz = _sentetik_kayit(tmp_path, sentetik, referans=False, ek=ek)
    res, _ = _petri(duz, tmp_path).process_image(
        sh.ciz(sentetik["R"], sentetik["t"], sentetik["K"], sentetik["D"], plaka=(60.0, 20.0))
    )
    return res

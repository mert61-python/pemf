# -*- coding: utf-8 -*-
"""`test_IH_22_veri_erisimi_yok_saglik_ve_mandal` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import logging
import types

TR = "Bu Windows hesabının PEMF verisine erişimi yok — başlatıcıdaki paylaşım kartıyla erişim verin."


def _cekirdek(kok):
    return types.SimpleNamespace(
        db_acilis_hatalari={},
        db_acilis_ayrintilari={},
        app_data_dir=kok,
        logger=logging.getLogger("ih22"),
        stm_is_connected=False,
        stm_uyumlu=None,
    )


def _ac_hata_ile(exc):
    def _ac():
        raise exc

    return _ac

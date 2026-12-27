# -*- coding: utf-8 -*-
"""`test_AP_B6_kapi_uyarisi_NEDEN_ve_EYLEM_soyler` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

import pytest


@pytest.fixture()
def dil():
    from pemf_backend.common import ceviri

    jetonlar = []

    def _ayarla(d):
        jetonlar.append(ceviri.istek_dili_var.set(d))

    yield _ayarla
    for j in reversed(jetonlar):
        ceviri.istek_dili_var.reset(j)

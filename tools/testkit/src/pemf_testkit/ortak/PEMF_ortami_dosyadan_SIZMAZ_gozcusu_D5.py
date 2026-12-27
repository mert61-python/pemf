# -*- coding: utf-8 -*-
"""`test_PEMF_ortami_dosyadan_SIZMAZ_gozcusu_D5` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

# Gömülü Python (`._pth`) PYTHONPATH'i yok sayar → `-p pemf_testkit.plugin` modülü bulamaz. Köprü: GERÇEK eklenti dosya yolundan yüklenir ve
# fikstür / kancaları bu dizinin conftest'ine aktarılır (pytest onları buradan toplar).
_KOPRU = '''
import importlib.util
import sys

sys.path[:0] = {yollar!r}
_spec = importlib.util.spec_from_file_location("pemf_tests_conftest", {yol!r})
_m = importlib.util.module_from_spec(_spec)
sys.modules["pemf_tests_conftest"] = _m
_spec.loader.exec_module(_m)
globals().update({{k: v for k, v in vars(_m).items() if not k.startswith("__")}})
'''

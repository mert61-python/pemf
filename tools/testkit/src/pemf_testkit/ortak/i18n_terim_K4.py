# -*- coding: utf-8 -*-
"""`test_i18n_terim_K4` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import re


def tr_katla(s: str) -> str:
    return str(s).replace("İ", "i").replace("I", "ı").lower()


def ihlaller(tr: dict, en: dict, yuzey: str, sozluk: dict) -> list[str]:
    istisna = {(x["yuzey"], x["anahtar"], x["terim"]) for x in sozluk.get("istisnalar", [])}
    sorun = []
    for k, trv in tr.items():
        env = en.get(k)
        if not isinstance(trv, str) or not isinstance(env, str):
            continue
        tk, ek = tr_katla(trv), env.lower()
        for t in sozluk["terimler"]:
            if re.search(t["tr"], tk) and not re.search(t["en"], ek) and (yuzey, k, t["tr"]) not in istisna:
                sorun.append(f"{yuzey}:{k}: TR '{t['tr']}' içeriyor, EN '{t['en']}' içermiyor → {env!r}")
        for y in sozluk["yasakEn"]:
            if re.search(y["en"], ek) and not re.search(y["yasakIstisnaTr"], tk) and (yuzey, k, y["en"]) not in istisna:
                sorun.append(f"{yuzey}:{k}: EN yasak terim '{y['en']}' (TR'de karşılığı yok) → {env!r}")
    return sorun

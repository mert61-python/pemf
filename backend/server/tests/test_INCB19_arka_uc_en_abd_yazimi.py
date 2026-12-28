# -*- coding: utf-8 -*-
"""INC-B-19 (erken inceleme B:G5b-3a PUI-07 / D1, Y650, istem 136B G5b-3b) — sunucunun İngilizce AI Pro / kalibrasyon / PEMF iletileri ABD
yazımında: "recognised", "centre" vardı (arayüz ve sözlük "tumor / color / neighbor"). KALICI KAPI: sunucu EN kataloğunun `ai.*` bölümünde
İngiliz yazımı yok — istisna: kritik anahtarlar (değerini yalnız D değiştirir; KRİTİK-ADAY raporda).
"""

from __future__ import annotations

import json
import re

from pemf_testkit import kok

_KOK = kok()
_SUNUCU_EN = _KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n" / "en.json"
_KRITIK = _KOK / "tools" / "i18n" / "kritik-anahtarlar.json"
_INGILIZ = re.compile(r"\b(tumour|colour|neighbour|grey|recognis|centre|behaviour)", re.I)


def _duz(d: dict, on: str = "") -> dict[str, str]:
    cikti: dict[str, str] = {}
    for k, v in d.items():
        if isinstance(v, dict):
            cikti.update(_duz(v, f"{on}{k}."))
        else:
            cikti[f"{on}{k}"] = str(v)
    return cikti


def test_sunucu_EN_ai_iletileri_ABD_yazimi_kritik_disinda():
    kritik = {
        a["anahtar"]
        for a in json.loads(_KRITIK.read_text(encoding="utf-8"))["anahtarlar"]
        if a.get("yuzey") == "sunucu"
    }
    en = _duz(json.loads(_SUNUCU_EN.read_text(encoding="utf-8")))
    kalan = sorted(k for k, v in en.items() if k.startswith("ai.") and k not in kritik and _INGILIZ.search(v))
    assert kalan == [], f"İngiliz yazımı (recognised / centre …) kalan sunucu iletileri: {kalan}"

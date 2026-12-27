# -*- coding: utf-8 -*-
"""INC-D-44 (Y656, B:G5b-3b KAPANIŞ KRİTİK-ADAY) — sunucunun KRİTİK (K-5) AI Pro ODAK engel iletileri de UX-041 terimini ("örnek") ve
ABD yazımını ("center") kullanır. INC-B-15 / INC-B-19 kapıları kritik anahtarları DIŞARIDA tutar (değerini yalnız D değiştirir) → bu
kapı ONLARI tarar: sunucu TR `ai.*` kritik değerlerinde "numune" YOK · sunucu EN `ai.*` kritik değerlerinde İngiliz yazımı YOK.
Anlam YUMUŞATILMAZ (K-5): "sürülmedi" / "not driven" ve yer tutucular aynen kalır.
"""

from __future__ import annotations

import json
import re

from pemf_testkit import kok

_KOK = kok()
_SUNUCU = _KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n"
_KRITIK = _KOK / "tools" / "i18n" / "kritik-anahtarlar.json"
_INGILIZ = re.compile(r"\b(tumour|colour|neighbour|grey|recognis|centre|behaviour)", re.I)
_ENGEL = ("dozSapmasi", "dozTavanUstu", "hedefKabinDisi", "izgaraOturmadi")


def _duz(d: dict, on: str = "") -> dict[str, str]:
    cikti: dict[str, str] = {}
    for k, v in d.items():
        if isinstance(v, dict):
            cikti.update(_duz(v, f"{on}{k}."))
        else:
            cikti[f"{on}{k}"] = str(v)
    return cikti


def _kritik_ai() -> set[str]:
    return {
        a["anahtar"]
        for a in json.loads(_KRITIK.read_text(encoding="utf-8"))["anahtarlar"]
        if a.get("yuzey") == "sunucu" and a["anahtar"].startswith("ai.")
    }


def _katalog(dil: str) -> dict[str, str]:
    return _duz(json.loads((_SUNUCU / f"{dil}.json").read_text(encoding="utf-8")))


def test_KRITIK_INCD44_sunucu_TR_kritik_ai_iletilerinde_numune_YOK_ornek_terimi():
    tr = _katalog("tr")
    kalan = sorted(k for k in _kritik_ai() if re.search(r"numune", tr.get(k, ""), re.I))
    assert kalan == [], f"kritik sunucu iletilerinde 'numune' (UX-041: 'örnek') kalan: {kalan}"
    for k in ("dozSapmasi", "dozTavanUstu", "hedefKabinDisi"):
        assert "örne" in tr[f"ai.pro.odak.engel.{k}"].lower(), k


def test_KRITIK_INCD44_sunucu_EN_kritik_ai_iletilerinde_Ingiliz_yazimi_YOK():
    en = _katalog("en")
    kalan = sorted(k for k in _kritik_ai() if _INGILIZ.search(en.get(k, "")))
    assert kalan == [], f"kritik sunucu iletilerinde İngiliz yazımı (centre …) kalan: {kalan}"


def test_INCD44_anlam_AYNEN_surulmedi_ve_yer_tutucular():
    tr, en = _katalog("tr"), _katalog("en")
    for k in _ENGEL:
        a = f"ai.pro.odak.engel.{k}"
        assert "sürülmedi" in tr[a] and "not driven" in en[a], a
        assert sorted(re.findall(r"\{\{(\w+)\}\}", tr[a])) == sorted(re.findall(r"\{\{(\w+)\}\}", en[a])), a
        assert a in _kritik_ai(), f"{a} K-5 listesinde kalmalı"

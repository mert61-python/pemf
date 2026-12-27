# -*- coding: utf-8 -*-
"""INC-B-28 (2) (R4 artımlı R4a-8 MET-5, Y665 — DÜŞÜK; istem 136B G5b-3c) — İngilizce arayüz altlık için TEK terim kullanır.

ÖLÇÜLEN (yayin a1a74916): kurulum sihirbazının 4. adımında EN başlık / açıklama altlığa 'stand' ("Sample stand", "sits on a stand"),
adımın gövdesi (taban bölümü) 'riser' ve 'Sample base', günlük kartın özeti 'Sample floor', öneri penceresi 'sample floor' diyordu — tek
ekranda üç terim; TR'de altlık / örnek tabanı tutarlı. Ayrıca elle kalibrasyon açıklaması 'aluminium' (INC-B-19 ABD yazımı kapısı kaçırıyordu).
KAPI (arayüz `ai.json` + sunucu `ai.*` EN, TR değişmez): TR "altlık" geçen her metnin EN'i "riser", TR "örnek tabanı" geçen her metnin EN'i "sample base" der;
EN'de altlık anlamında "stand" ve "sample floor" YOK; "aluminium" YOK.
"""

from __future__ import annotations

import json
import re

from pemf_testkit import kok

_KOK = kok()


def _duz(d: dict, on: str = ""):
    for k, v in d.items():
        y = f"{on}.{k}" if on else k
        if isinstance(v, dict):
            yield from _duz(v, y)
        else:
            yield y, v


def _katalog(dil: str) -> dict:
    return dict(
        _duz(json.loads((_KOK / "frontend" / "ui" / "src" / "i18n" / dil / "ai.json").read_text(encoding="utf-8")))
    )


def test_altlik_ve_ornek_tabani_EN_tek_terim():
    tr, en = _katalog("tr"), _katalog("en")
    altlik = [k for k, v in tr.items() if isinstance(v, str) and re.search(r"altl(ık|ığ)", v, re.I)]
    taban = [k for k, v in tr.items() if isinstance(v, str) and re.search(r"örnek taban", v, re.I)]
    assert len(altlik) >= 4 and len(taban) >= 4  # sihirbaz adımı, taban bölümü, öneri uyarısı …
    for k in altlik:
        assert re.search(r"\briser", en[k], re.I), (k, en[k])
    for k in taban:
        assert re.search(r"\bsample base\b", en[k], re.I), (k, en[k])


def _sunucu_en() -> dict:
    d = json.loads(
        (_KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n" / "en.json").read_text(encoding="utf-8")
    )
    return {k: v for k, v in _duz(d) if k.startswith("ai.")}


def test_EN_altlik_icin_stand_ve_sample_floor_YOK_aluminium_YOK():
    for k, v in {**_katalog("en"), **_sunucu_en()}.items():
        if not isinstance(v, str):
            continue
        assert not re.search(r"\b(a|on a|use a) stand\b|\bsample stand\b|\bsample floor\b", v, re.I), (k, v)
        assert "aluminium" not in v.lower(), (k, v)

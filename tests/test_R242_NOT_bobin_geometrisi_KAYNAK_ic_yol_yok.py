# -*- coding: utf-8 -*-
"""R242 R2 notu (2.4.1 R4 mercek A madde 10 · Y505-3) — `bobin_geometrisi.json` `kaynak` alanında İÇ `DENETIM/…` yolu YOK.

Dosya ürünle gider (dijital ikiz v2 bobin geometrisi; CST kaynaklı geometri Y282 alan tablosu DEĞİL — Y505-3 gereği KALIR) ama `kaynak`
alanı geliştirme makinesinin iç denetim klasörü yollarını taşıyordu (`DENETIM/odak/ON-ANALIZ.md`, `DENETIM/odak/kabin_olcu_….json`).
SÖZLEŞME: hem depodaki dosya hem üreteç (`tools/dev/ikiz_veri_uret.py geometri`) kaynağı yolsuz anlatır; geometri verisi DEĞİŞMEZ.
"""

from __future__ import annotations

import importlib.util
import json
import re
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
DOSYA = KOK / "ai_hub" / "odak" / "veri" / "bobin_geometrisi.json"
_YOL = re.compile(r"DENETIM|[\\/][\w.-]+\.(?:md|json|py|csv)\b", re.I)


def _uretec():
    s = importlib.util.spec_from_file_location("_ikiz_veri_uret_not", KOK / "tools" / "dev" / "ikiz_veri_uret.py")
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    return m


def test_KRITIK_depodaki_dosyada_kaynak_ic_yol_TASIMAZ():
    kaynak = json.loads(DOSYA.read_text(encoding="utf-8"))["kaynak"]
    assert kaynak and not _YOL.search(kaynak), f"bobin_geometrisi.json kaynak alanında iç yol: {kaynak!r}"


def test_KRITIK_uretec_de_yolsuz_kaynak_yazar_ve_DOSYAYLA_ayni():
    u = _uretec()
    cetvel = {"bobin": {str(i): {"olculen": [1.0, 2.0, 3.0]} for i in range(1, 8)}}
    g = u.geometri(cetvel, {"cerceve": {"cam_ic_mm": [555.0, 350.0, 405.0]}})
    assert not _YOL.search(g["kaynak"]), g["kaynak"]
    assert g["kaynak"] == json.loads(DOSYA.read_text(encoding="utf-8"))["kaynak"], "üreteç ile depodaki dosya ayrıştı"


def test_KARSIT_tarama_ic_yolu_GORUR():
    assert (
        _YOL.search("DENETIM/odak/ON-ANALIZ.md (CST)")
        and _YOL.search("a/kabin_olcu.json")
        and not _YOL.search("CST halka uydurması")
    )

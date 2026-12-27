# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-A-57 — tanıtımın ÖRNEK seans kaydı gerçek ucun alan adlarını taşır (uydurma ad ya da sunucuda adı değişen alan → KIRMIZI).

Geçmiş ekranı ve hasta sayfası `/history/` satırını okur; tanıtımda aynı satırı arayüzün örnek deposu (`ogretici/tanitimKarti.ts`) üretir. Alan
adları ayrışırsa tanıtımda satır tarihsiz / durumsuz görünür. Karşılaştırma burada (jest'te DEĞİL): iki kaynağı da pytest zaten okur; jest'te
kalsaydı yalnız `thdb_seans.py`'yi değiştiren commit frontend-ci'yi tetiklemezdi (INC-A-51 kapısının güçlenen hâli yakaladı).
"""

from __future__ import annotations

import re

from pemf_testkit import kok

KOK = kok()
UC = KOK / "backend" / "server" / "src" / "pemf_backend" / "database" / "thdb_seans.py"
DEPO = KOK / "frontend" / "ui" / "src" / "ogretici" / "tanitimKarti.ts"


def _uc_alanlari(kaynak: str) -> set[str]:
    govde = kaynak.split("def get_session_history(", 1)[1].split("def get_session_details(", 1)[0]
    return {a or b for a, b in re.findall(r"\bts\.(\w+)|\bas (\w+)", govde)}


def _ornek_alanlari(kaynak: str) -> set[str]:
    govde = kaynak.split("interface BitenSeans {", 1)[1].split("\n}", 1)[0]
    return set(re.findall(r"^\s+(\w+)\??:", govde, re.M))


def test_KRITIK_ornek_kaydin_her_alani_gercek_ucta_var():
    uc = _uc_alanlari(UC.read_text(encoding="utf-8"))
    ornek = _ornek_alanlari(DEPO.read_text(encoding="utf-8"))
    assert len(uc) > 20 and len(ornek) > 10, (len(uc), len(ornek))  # tarayıcılar çalışıyor
    assert ornek - uc == set(), "tanıtımın örnek seans kaydında gerçek ucun DÖNDÜRMEDİĞİ alan"


def test_tarayicilar_kendi_ornekleri():
    assert _uc_alanlari("def get_session_history(x): SELECT ts.id, ts.a_b as cd\ndef get_session_details(): ts.zz") == {
        "id",
        "a_b",
        "cd",
    }
    assert _ornek_alanlari("interface BitenSeans {\n  id: number;\n  ad?: string;\n}\nconst x = { yok: 1 }") == {
        "id",
        "ad",
    }

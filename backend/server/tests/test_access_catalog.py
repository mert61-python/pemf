# Author: mertaygn, cglrgrkn
"""2.4.5 · Y839 — modül, parça ve izin kodları veri tabanında ve sunucuda aynı: biri değişip öteki kalırsa satın alınmış paket «bilinmiyor» olur."""

import re

import pytest
from pemf_backend.security.access_catalog import (
    AI_PRO_TARGETS,
    MODULES,
    OPEN_TO_ALL,
    PARTS,
    PERMISSIONS,
)

from pemf_testkit import kok


def _inserted(table: str) -> list[list[str]]:
    """`insert into public.<table> (…) values …` satırlarının alanları (tırnaksız)."""
    sql = (kok() / "infra/supabase/module_rights.sql").read_text(encoding="utf-8")
    m = re.search(rf"insert into public\.{table} \([^)]*\) values\n(.*?)\non conflict", sql, re.S)
    rows = re.findall(r"^\s*\((.*)\),?$", m[1] if m else "", re.M)
    return [[v.strip().strip("'") for v in re.findall(r"'[^']*'|[^,]+", r) if v.strip()] for r in rows]


#: `db` şeridinin SQL'i birleşene dek parça ve izin tablosu yoktur; birleşince koşul düşer, test olağan biçimde koşar.
_PENDING = pytest.mark.xfail(not _inserted("module_parts"), reason="infra/supabase henüz birleşmedi", strict=True)


def test_modules_match_the_database():
    rows = _inserted("modules")
    assert tuple(r[0] for r in rows) == MODULES
    assert {r[0] for r in rows if r[-1] == "true"} == OPEN_TO_ALL


@_PENDING
def test_parts_and_permissions_match_the_database():
    assert {r[0]: r[1] for r in _inserted("module_parts")} == PARTS
    assert [r[0] for r in _inserted("permissions")] == list(PERMISSIONS)


def test_catalog_is_closed_in_itself():
    assert OPEN_TO_ALL <= set(MODULES) and set(PARTS.values()) <= set(MODULES)
    assert {m for m in PERMISSIONS.values() if m} <= set(MODULES)
    assert {m for m, _ in AI_PRO_TARGETS.values()} <= set(MODULES)
    assert {p for _, p in AI_PRO_TARGETS.values() if p} == {p for p in PARTS if p.startswith("aipro_")}

# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 Y839 · yönetim sayfası ile `infra/supabase/module_rights.sql` AYNI sözleşmeyi konuşur: işlev adı + parametreler, ret kodları, kayıt işlemleri.

Site testleri sunucuyu taklit eder; SQL'de adı değişen bir işlev ya da yeni bir ret kodu orada görünmez, sayfada «sunucu isteği işleyemedi» olurdu."""

import re

from pemf_testkit import kok

SITE = kok() / "frontend/web/src"
SQL = (kok() / "infra/supabase/module_rights.sql").read_text(encoding="utf-8")
EXISTING = (kok() / "infra/supabase/module_rights_existing_users.sql").read_text(encoding="utf-8")
FUNCTIONS = {
    name: {p.split()[0] for p in params.split(",") if p.strip()}
    for name, params in re.findall(r"^create or replace function public\.(\w+)\(([^)]*)\)", SQL, re.M)
}


def _page() -> str:
    files = [*sorted((SITE / "components/admin").glob("*.ts*")), SITE / "lib/adminApi.ts"]
    return "\n".join(f.read_text(encoding="utf-8") for f in files)


def _keys(file: str, name: str) -> set[str]:
    body = re.search(rf"const {name} = \{{(.*?)\n\}} as const", (SITE / file).read_text(encoding="utf-8"), re.S)[1]
    return set(re.findall(r"^\s+(\w+):", body, re.M))


def test_every_called_function_exists_and_every_admin_function_is_reachable():
    called = set(re.findall(r"'(admin_\w+|my_access)'", _page()))
    assert called - set(FUNCTIONS) == set()
    # Yönetim işlevi yazılıp sayfaya konmazsa kimse kullanamaz.
    assert {f for f in FUNCTIONS if f.startswith("admin_")} - called == set()


def test_parameters_match():
    page = _page()
    person = {"p_clinic", "p_user"}  # `const person` iki parametreyi taşır
    for name, args in re.findall(r"'(admin_\w+)',\s*\{([^}]*)\}", page):
        sent = set(re.findall(r"\b(p_\w+)", args)) | (person if "...person" in args else set())
        assert sent == FUNCTIONS[name], name
    assert re.search(r"const person = \{ p_clinic: clinic\.id, p_user: member\.user_id \}", page)
    assert re.search(r"run\('admin_team_remove', person,", page) and FUNCTIONS["admin_team_remove"] == person


def test_every_refusal_code_has_its_sentence():
    codes = set(
        re.findall(r"(?:then|:=|,)\s*'((?:not|self|last|unknown|already|invite|platform|invalid|too)_[a-z_]+)'", SQL)
    )
    codes -= set(FUNCTIONS) | set(re.findall(r"_(?:done|refuse)\('(\w+)'", SQL))
    assert len(codes) >= 15
    assert codes == _keys("lib/adminApi.ts", "REFUSALS")


def test_every_logged_action_has_its_name():
    actions = set(re.findall(r"_(?:done|refuse)\('(\w+)'", SQL)) | set(re.findall(r"values \('(\w+)', jsonb", EXISTING))
    assert len(actions) >= 20
    assert actions == _keys("lib/adminText.ts", "ACTIONS")

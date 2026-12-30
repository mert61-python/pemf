# Author: mertaygn, cglrgrkn
"""2.4.5 · Y821 / Y822 / Y823 — modül hakları SQL'inin sözleşmesi (`infra/supabase/module_rights.sql`).

SQL burada ÇALIŞTIRILMAZ (testlerde Postgres yok; gerçek PostgreSQL denemesi zincirin çalışma klasöründe). Ölçülen: kilidin kapalı doğması,
kararın tek işlevde ve doğru sırada verilmesi, hakkın kullanıcının değiştirebildiği alandan okunmaması, rol adlarının işlevlere gömülmemesi,
satışa kapalı ve kişisel veri taşımayan kayıt, geri almanın eksiksizliği ve veriyi koruması. Yetki ve RLS kuralları
`test_supabase_sql_invariants.py`de her SQL dosyası için ölçülür."""

import re

import pytest

from pemf_testkit import kok

_SQL = kok() / "infra" / "supabase" / "module_rights.sql"
_REVERT = kok() / "infra" / "supabase" / "module_rights_revert.sql"
_ROLLER = ("clinic_admin", "veterinarian", "technician", "researcher")


def _read(path) -> str:
    """Yorumsuz, boşlukları teke inmiş SQL."""
    return " ".join(re.sub(r"--[^\n]*", " ", path.read_text(encoding="utf-8")).split())


def _functions(sql: str) -> dict[str, str]:
    return {m.group(1): m.group(0) for m in re.finditer(r"create or replace function public\.(\w+)\(.*?\$\$;", sql)}


def _violations(sql: str) -> list[str]:
    """Çiğnenen kurallar (karşıt kanıt aynı ölçücüyü bozuk SQL'le çağırır)."""
    fn, out = _functions(sql), []
    if (
        "lock_on boolean not null default false" not in sql
        or "insert into public.module_lock_settings (only_row) values (true)" not in sql
    ):
        out.append("kilit kapalı doğmuyor")
    order = [
        "when m.open_to_all then 'open'",
        "when cm.module is null then 'none'",
        "when cm.state = 'closed' then 'closed'",
        "when cm.until + s.grace_days < current_date then 'expired'",
        "when coalesce(mm.allowed, rm.module is not null) then 'open'",
        "else 'not_given'",
    ]
    place = [fn["_member_modules"].find(x) for x in order]
    if -1 in place or place != sorted(place):
        out.append(f"karar sırası: {place}")
    if "rm.role = cb.role" not in fn["_member_modules"] or "public._member_modules(" not in fn["_module_rights"]:
        out.append("rol üyelikten gelmiyor ya da karar ikinci yerde")
    readers = [n for n, b in fn.items() if "public.member_modules" in b or "public.role_modules" in b]
    if readers != ["_member_modules"]:
        out.append(f"karar tek yerde değil: {readers}")
    if not re.match(r"create or replace function public\.my_module_rights\(\) returns", fn["my_module_rights"]):
        out.append("kimlik parametre")
    if (
        "public._module_rights(auth.uid())" not in fn["my_module_rights"]
        or "where auth.uid() is not null" not in fn["my_module_rights"]
    ):
        out.append("kimlik belirteçten okunmuyor")
    if re.search(r"meta_?data|account_type", sql, re.I):
        out.append("kullanıcının değiştirebildiği alan okunuyor")
    out += [f"{n}: rol adı gömülü ({r})" for n, b in fn.items() for r in _ROLLER if f"'{r}'" in b]
    if "before update or delete or truncate on public.module_grant_log" not in sql:
        out.append("kayıt değiştirilebilir")
    out += [
        f"{n}: kayda ad / e-posta yazıyor"
        for n, b in fn.items()
        if any(
            re.search(r"p_name|p_email|p_admin_email|email", c)
            for c in re.findall(r"public\._module_log\((.*?)\)(?:;| from)", b)
        )
    ]
    return out


def test_rules():
    assert _violations(_read(_SQL)) == []


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        ("lock_on boolean not null default false", "lock_on boolean not null default true", "kapalı doğmuyor"),
        ("coalesce(mm.allowed, rm.module is not null)", "coalesce(rm.module is not null, mm.allowed)", "karar sırası"),
        ("rm.role = cb.role", "rm.role = u.raw_user_meta_data ->> 'account_type'", "değiştirebildiği alan"),
        ("rm.role = cb.role", "rm.role = 'x'", "üyelikten gelmiyor"),
        ("function public.my_module_rights()", "function public.my_module_rights(p_user uuid)", "kimlik parametre"),
        ("where auth.uid() is not null", "", "belirteçten"),
        ("where r.manages order by", "where r.code = 'clinic_admin' order by", "rol adı gömülü"),
        ("before update or delete or truncate", "before update", "kayıt değiştirilebilir"),
        (
            "'clinic_create', v_id, v_user, null, v_role",
            "'clinic_create', v_id, v_user, null, p_admin_email",
            "ad / e-posta",
        ),
        (
            "from public._module_rights(auth.uid()) r))",
            "from public._module_rights(auth.uid()) r join public.role_modules q on true))",
            "tek yerde değil",
        ),
    ],
)
def test_meter_sees_each_broken_rule(old, new, expected):
    sql = _read(_SQL)
    assert old in sql
    assert any(expected in v for v in _violations(sql.replace(old, new)))


def test_log_holds_no_link_to_the_account():
    """Hesaba bağlı olsaydı kayıt hesapla birlikte silinmek ister, 'yalnız eklenir' tetiği hesap silmeyi düşürürdü."""
    m = re.search(r"create table if not exists public\.module_grant_log \((.*?)\); create", _read(_SQL))
    assert m and "references" not in m.group(1) and "email" not in m.group(1)


def test_seed_never_overwrites_later_edits():
    seeds = re.findall(r"insert into public\.(modules|roles|role_modules|module_lock_settings) .*?;", _read(_SQL))
    bodies = re.findall(r"insert into public\.(?:modules|roles|role_modules|module_lock_settings) .*?;", _read(_SQL))
    assert seeds == ["modules", "roles", "role_modules", "module_lock_settings"]
    assert [
        (
            "do nothing" in b,
            "where not exists (select 1 from public.roles)" in b,
            "and not exists (select 1 from public.role_modules)" in b,
        )
        for b in bodies
    ] == [
        (True, False, False),
        (False, True, False),
        (False, False, True),
        (True, False, False),
    ]


def test_revert_drops_every_function_and_keeps_the_tables():
    revert = _read(_REVERT)
    assert set(_functions(_read(_SQL))) == set(re.findall(r"drop function if exists public\.(\w+)\(", revert)) != set()
    assert "drop trigger if exists module_grant_log_locked" in revert
    assert not re.search(r"drop table|delete from|truncate|drop schema|cascade", revert)


@pytest.mark.parametrize("path", [_SQL, _REVERT], ids=["apply", "revert"])
def test_file_is_one_transaction_and_reloads_the_api(path):
    sql = _read(path)
    assert sql.startswith("begin;") and sql.endswith("notify pgrst, 'reload schema'; commit;")

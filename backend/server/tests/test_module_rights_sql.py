# Author: mertaygn, cglrgrkn
"""2.4.5 · Y821 / Y822 / Y839 — erişim hakları SQL'inin sözleşmesi (`infra/supabase/module_rights*.sql`).

SQL burada ÇALIŞTIRILMAZ (testlerde Postgres yok; her işlev, ret kodu ve yarış gerçek PostgreSQL'de zincirin çalışma klasöründe denenir).
Ölçülen: kilidin kapalı doğması, kararın tek yerde verilmesi, hakkın kullanıcının değiştirebildiği alandan okunmaması, her yönetim işlevinin
kapıdan geçmesi, reddin kayda geçmesi, kaydın kişisel veri taşımaması, geri almanın eksiksizliği. Yetki ve RLS kuralları
`test_supabase_sql_invariants.py`de her SQL dosyası için ölçülür."""

import re

import pytest

from pemf_testkit import kok

_DIR = kok() / "infra" / "supabase"
_SQL, _REVERT, _EXISTING = (_DIR / f"module_rights{x}.sql" for x in ("", "_revert", "_existing_users"))
_ROLLER = ("clinic_admin", "veterinarian", "technician", "researcher")


def _read(path) -> str:
    """Yorumsuz, boşlukları teke inmiş SQL."""
    return " ".join(re.sub(r"--[^\n]*", " ", path.read_text(encoding="utf-8")).split())


def _functions(sql: str) -> dict[str, str]:
    """Ad → tanımın tamamı (gövdesiyle)."""
    pattern = r"create or replace function public\.(\w+)\((?:(?!\$\$).)*\$\$(?:(?!\$\$).)*\$\$"
    return {m.group(1): m.group(0) for m in re.finditer(pattern, sql)}


def _violations(sql: str) -> list[str]:
    """Çiğnenen kurallar (karşıt kanıt aynı ölçücüyü bozuk SQL'le çağırır)."""
    fn, out = _functions(sql), []
    if (
        "lock_on boolean not null default false" not in sql
        or "insert into public.module_lock_settings (only_row) values (true)" not in sql
    ):
        out.append("kilit kapalı doğmuyor")
    if [n for n, b in fn.items() if "then 'expired'" in b] != ["_clinic_access"]:
        out.append("modül kararı tek yerde değil")
    if [n for n, b in fn.items() if "coalesce(mp.allowed, rp.permission is not null)" in b] != ["_member_permissions"]:
        out.append("izin kararı tek yerde değil")
    if "public._member_access(me.id)" not in fn["my_access"] or "public._may(me.id, p.code)" not in fn["my_access"]:
        out.append("program kararı kendisi hesaplıyor")
    if not re.match(r"create or replace function public\.my_access\(\) returns", fn["my_access"]):
        out.append("kimlik parametre")
    if "(select auth.uid() as id) me" not in fn["my_access"] or "where me.id is not null" not in fn["my_access"]:
        out.append("kimlik belirteçten okunmuyor")
    if re.findall(r"\w*meta_?data[^,)]*", sql) != ["raw_user_meta_data ->> 'full_name'"] or "account_type" in sql:
        out.append("kullanıcının değiştirebildiği alan okunuyor")
    out += [f"{n}: rol adı gömülü ({r})" for n, b in fn.items() for r in _ROLLER if f"'{r}'" in b]
    for name, body in fn.items():
        gate = r"public\._platform_block\(\)|public\._enter\('platform'|public\._team_\w+\('platform', p_clinic"
        if name.startswith("admin_") and not re.search(gate, body):
            out.append(f"{name}: platform kapısı yok")
        if name.startswith("team_") and "('team', null" not in body:
            out.append(f"{name}: kendi kliniği dışına çıkabilir")
        if name.startswith("_team_") and "public._enter(p_as, p_clinic)" not in body:
            out.append(f"{name}: ekip kapısı yok")
        if re.match(r"_?team_|admin_|invite_|my_", name) and re.search(r"\braise\b", body):
            out.append(f"{name}: raise ret kaydını geri alır")
        if any(
            re.search(r"email|p_name|v_name", c)
            for c in re.findall(r"public\._(?:done|refuse)\((.*?)\)(?:;| \|\|)", body)
        ):
            out.append(f"{name}: kayda ad / e-posta yazıyor")
    if "before update or delete or truncate on public.module_grant_log" not in sql:
        out.append("kayıt değiştirilebilir")
    if not 0 < fn["_enter"].find("for no key update") < fn["_enter"].find("public._may("):
        out.append("yetki kilitten önce okunuyor")
    # Çağrının ömrü (İNC DB-1 … DB-3, DB-6). `is not null` yazılmazsa yöneticisiz klinikte bizim çağrımız da gider: null not in (boş) = doğru.
    lost = r"invited_by is not null and \w\.invited_by not in \(select public\._clinic_managers\("
    if not re.search(lost, fn["_drop_lost_invites"]) or not re.search(lost, fn["invite_answer"]):
        out.append("çıkarılan yöneticinin çağrısı yaşıyor")
    if "case when p_as = 'team' then auth.uid() end" not in fn["_team_invite"]:
        out.append("çağıran yazılmıyor")
    if re.search(r"invited_by uuid [^,]*references", sql):
        out.append("çağıran hesaba bağlı: hesap silinince çağrı bizim sayılır")
    member_end = "after delete or update of role, clinic_id on public.clinic_members for each row execute function public._member_changed()"
    if member_end not in sql or any(
        "_drop_lost_invites(" not in fn[f] for f in ("admin_set_user_permission", "admin_set_role_permission")
    ):
        out.append("yöneticiliğin bittiği bir yol çağrıyı silmiyor")
    if "create or replace trigger account_deleted_invites after delete on auth.users" not in sql:
        out.append("silinen hesabın e-postası çağrıda kalıyor")
    if (
        any("public._drop_expired_invites()" not in fn[f] for f in ("_team_get", "_team_invite"))
        or "interval '30 days'" in sql
    ):
        out.append("süresi geçen çağrı saklanıyor")
    if not re.search(r"i\.expires_at > now\(\)\) >= 50 then 'too_many_invites'", fn["_team_invite"]):
        out.append("çağrı sayısı sınırsız")
    if any(
        "'exceptions', public._member_exceptions(m.user_id)" not in fn[f] for f in ("_team_remove", "invite_answer")
    ):
        out.append("silinen kişiye özel izin kayda geçmiyor")
    return out


def test_rules():
    assert _violations(_read(_SQL)) == []


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        ("lock_on boolean not null default false", "lock_on boolean not null default true", "kapalı doğmuyor"),
        ("when a.state <> 'open' then a.state", "when a.until < current_date then 'expired'", "modül kararı"),
        (
            "'team.manage' in (select public._member_permissions(b.user_id))",
            "coalesce(mp.allowed, rp.permission is not null)",
            "izin kararı",
        ),
        ("where public._may(me.id, p.code)", "where true", "kendisi hesaplıyor"),
        ("function public.my_access()", "function public.my_access(p_user uuid)", "kimlik parametre"),
        ("where me.id is not null", "", "belirteçten"),
        ("rp.role = b.role and", "rp.role = u.raw_user_meta_data ->> 'account_type' and", "değiştirebildiği alan"),
        ("where rp.role = p_role and", "where rp.role = 'technician' and", "rol adı gömülü"),
        (
            "v_code text := public._platform_block(); begin if v_code is not null then return public._refuse('overview'",
            "v_code text; begin if v_code is not null then return public._refuse('overview'",
            "admin_overview: platform kapısı",
        ),
        ("public._team_remove('team', null, p_user)", "public._team_remove('x', null, p_user)", "team_remove: kendi"),
        (
            "return public._refuse('team_get', g.o_code, g.o_clinic, null, null, null, null);",
            "raise exception 'yetki yok';",
            "_team_get: raise",
        ),
        (
            "select * into g from public._enter(p_as, p_clinic); if g.o_code is null then delete",
            "if true then delete",
            "_team_invite_cancel: ekip kapısı",
        ),
        (
            "public._refuse('invite', v_code, g.o_clinic, null, null, null, null);",
            "public._refuse('invite', v_code, g.o_clinic, null, v_email, null, null);",
            "_team_invite: kayda ad / e-posta",
        ),
        ("before update or delete or truncate", "before update", "kayıt değiştirilebilir"),
        ("perform 1 from public.clinics c where c.id = o_clinic for no key update;", "", "kilitten önce"),
        ("x.invited_by is not null and x.invited_by", "x.invited_by", "çıkarılan yöneticinin"),
        ("v.invited_by is not null and v.invited_by", "v.invited_by", "çıkarılan yöneticinin"),
        ("case when p_as = 'team' then auth.uid() end", "null", "çağıran yazılmıyor"),
        ("invited_by uuid,", "invited_by uuid references auth.users (id) on delete set null,", "hesaba bağlı"),
        ("after delete or update of role, clinic_id", "after delete", "bir yol"),
        (
            "perform public._drop_lost_invites(g.o_clinic); return public._done('user_permission'",
            "return public._done('user_permission'",
            "bir yol",
        ),
        (
            "create or replace trigger account_deleted_invites after delete on auth.users",
            "create or replace trigger account_deleted_invites after delete on auth.sessions",
            "e-postası",
        ),
        ("x.expires_at <= now() for update", "x.expires_at < now() - interval '30 days' for update", "saklanıyor"),
        (">= 50 then 'too_many_invites'", ">= 50 and false then 'too_many_invites'", "sınırsız"),
        (
            "'parts', m.parts, 'exceptions', public._member_exceptions(m.user_id)) into v_old",
            "'parts', m.parts) into v_old",
            "kayda geçmiyor",
        ),
    ],
)
def test_meter_sees_each_broken_rule(old, new, expected):
    sql = _read(_SQL)
    assert old in sql
    assert any(expected in v for v in _violations(sql.replace(old, new)))


def test_empty_list_meaning_is_written_on_the_columns():
    """`null` ile `[]` iki eksende ters okunabilir: anlamı tablonun kendisinde de yazar."""
    comments = dict(re.findall(r"comment on column public\.(\w+\.\w+) is '(.*?)';", _read(_SQL)))
    assert set(comments) == {"clinic_modules.parts", "clinic_members.modules", "clinic_members.parts"}
    assert all("null = " in c and "{} = HİÇBİRİ" in c for c in comments.values())


def test_log_holds_no_link_to_the_account():
    """Hesaba bağlı olsaydı kayıt hesapla birlikte silinmek ister, 'yalnız eklenir' tetiği hesap silmeyi düşürürdü."""
    m = re.search(r"create table if not exists public\.module_grant_log \((.*?)\); create", _read(_SQL))
    assert m and "references" not in m.group(1) and "email" not in m.group(1)


def test_refusals_cannot_fill_the_log_but_changes_are_always_written():
    """admin_* girişli herkese açıktır: sınır olmasa tek hesap reddedilen çağrılarla kaydı sınırsız büyütürdü."""
    sql = _read(_SQL)
    refuse, done = (re.search(rf"function public\.{f}\(.*?end; \$\$;", sql).group(0) for f in ("_refuse", "_done"))
    cap = r"where l\.actor = auth\.uid\(\) and l\.code is not null and l\.at > now\(\) - interval '1 hour' limit (\d+)\) x\) < (\d+) then insert into"
    limits = re.search(cap, refuse)
    assert limits and limits.group(1) == limits.group(2)
    assert "limit" not in done and "if p_before is distinct from p_after then insert into" in done
    assert "on public.module_grant_log (actor, at) where code is not null" in sql


def test_seed_never_overwrites_later_edits():
    head = _read(_SQL).split("create or replace function")[0]
    seeds = {m.group(1): m.group(0) for m in re.finditer(r"insert into public\.(\w+) .*?;", head)}
    assert set(seeds) == {"modules", "module_parts", "permissions", "roles", "role_permissions", "module_lock_settings"}
    only_when_empty = {t for t, b in seeds.items() if f"where not exists (select 1 from public.{t});" in b}
    assert only_when_empty == {"roles", "role_permissions"}
    assert all("do nothing;" in b for t, b in seeds.items() if t not in only_when_empty)


def test_revert_drops_every_function_and_trigger_and_keeps_the_tables():
    sql, revert = _read(_SQL), _read(_REVERT)
    assert set(_functions(sql)) == set(re.findall(r"drop function if exists public\.(\w+)\(", revert)) != set()
    assert set(re.findall(r"create trigger (\w+)", sql)) == set(re.findall(r"drop trigger if exists (\w+)", revert))
    # auth.users'ın sahibi biz değiliz: `drop trigger` reddedilirdi, tetik işleviyle birlikte (cascade) kalkar.
    assert (
        re.findall(r"create or replace trigger \w+ after delete on (\S+)", sql) == ["auth.users"]
        and "on auth." not in revert
    )
    assert re.findall(r"[^;]*cascade[^;]*", revert) == [" drop function if exists public._account_deleted() cascade"]
    assert not re.search(r"drop table|delete from|truncate|drop schema", revert)


def test_existing_users_script_runs_once_and_never_turns_the_lock_on():
    sql = _read(_EXISTING)
    assert sql.startswith("begin;") and sql.endswith("commit;")
    guard = "if v_done is not null then raise notice"
    assert sql.index("for update") < sql.index(guard) < sql.index("insert into public.clinics")
    assert sql.index("if not exists (select 1 from public.platform_admins)") < sql.index("insert into public.clinics")
    assert "on conflict (clinic_id, module) do nothing" in sql and "lock_on" not in sql


@pytest.mark.parametrize("path", [_SQL, _REVERT], ids=["apply", "revert"])
def test_file_is_one_transaction_and_reloads_the_api(path):
    sql = _read(path)
    assert sql.startswith("begin;") and sql.endswith("notify pgrst, 'reload schema'; commit;")

# Author: mertaygn, cglrgrkn
"""2.4.5 · Y808 / Y810 — hesap silme SQL'inin sözleşmesi (`infra/supabase/account_delete.sql`).

SQL burada ÇALIŞTIRILMAZ (yerelde Postgres yok; canlı deneme adımı yayın kılavuzunda). Ölçülen: kimliğin belirteçten gelmesi, taze şifre
şartının ve engel denetiminin silmeden ÖNCE durması, silme kaydında kişisel veri olmaması, hesaba bağlı her tablonun hesapla birlikte
silinmesi, geri almanın eksiksizliği. Yetki ve RLS kuralları `test_supabase_sql_invariants.py`de her SQL dosyası için ölçülür.
"""

import re
import subprocess

import pytest

from pemf_testkit import kok

_KOK = kok()
_SQL = _KOK / "infra" / "supabase" / "account_delete.sql"
_REVERT = _KOK / "infra" / "supabase" / "account_delete_revert.sql"


def _clean(text: str) -> str:
    """Yorumsuz, küçük harfli, boşlukları teke inmiş SQL."""
    return " ".join(re.sub(r"--[^\n]*", " ", text).lower().split())


def _read(path) -> str:
    return _clean(path.read_text(encoding="utf-8"))


def _function(sql: str, name: str) -> str:
    m = re.search(rf"create or replace function public\.{name}\((.*?)\$\$;", sql)
    assert m, f"{name} tanımı yok"
    return m.group(0)


def _violations(sql: str) -> list[str]:
    """Silme işlevinin kurallarından çiğnenenler (karşıt kanıt aynı ölçücüyü bozuk SQL'le çağırır)."""
    body = _function(sql, "delete_my_account")
    steps = {
        "taze sifre": "a ->> 'method' = 'password' and (a ->> 'timestamp')::bigint > extract(epoch from now()) - 300 ) then "
        "return jsonb_build_object('status', 'reauth');",
        "satir kilidi": "perform 1 from auth.users u where u.id = v_user for update",
        "engel denetimi": "v_block := public._account_delete_block(v_user); if v_block <> '' then return",
        "giris gunlugu": "delete from auth.audit_log_entries where payload ->> 'actor_id' = v_user::text",
        "hesap silme": "delete from auth.users where id = v_user;",
        "silme kaydi": "insert into public.account_deletions (user_id) values (v_user)",
        "3 yil": "delete from public.account_deletions where deleted_on < current_date - interval '3 years'",
    }
    place = {name: body.find(text) for name, text in steps.items()}
    out = [f"{name}: yok" for name, i in place.items() if i < 0]
    order = list(place.values())
    if not out and order != sorted(order):
        out.append(f"sira bozuk: {place}")
    if not body.startswith("create or replace function public.delete_my_account() returns"):
        out.append("parametre alıyor: başkasının hesabı silinebilir")
    if "v_user uuid := auth.uid();" not in body or "if v_user is null then return" not in body:
        out.append("kimlik belirtecten okunmuyor")
    return out


def test_delete_function_rules_and_order():
    assert _violations(_read(_SQL)) == []


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        ("function public.delete_my_account()", "function public.delete_my_account(p_user uuid)", "parametre"),
        (":= auth.uid();", ":= null;", "kimlik"),
        ("- 300", "- 300000", "taze sifre"),
        (" for update;", ";", "satir kilidi"),
        ("if v_block <> '' then", "if false then", "engel denetimi"),
        ("delete from auth.audit_log_entries", "select 1 from auth.audit_log_entries", "giris gunlugu"),
    ],
)
def test_meter_sees_each_broken_rule(old, new, expected):
    sql = _read(_SQL)
    assert old in sql
    assert any(expected in v for v in _violations(sql.replace(old, new)))


def test_block_covers_live_subscription_and_debt():
    body = _function(_read(_SQL), "_account_delete_block")
    assert "s.stripe_subscription_id is not null and s.status <> 'canceled') then 'subscription'" in body
    assert "b.kullandikca_borc > 0) then 'debt'" in body


def test_deletion_record_holds_only_account_number_and_date():
    m = re.search(r"create table if not exists public\.account_deletions \((.*?)\); alter", _read(_SQL))
    assert m and [c.split()[0] for c in m.group(1).split(",")] == ["user_id", "deleted_on"]
    assert "references" not in m.group(1), "hesaba bağlı olursa kayıt hesapla birlikte silinirdi"


def test_every_account_table_is_deleted_with_the_account():
    """`auth.users`a cascade'siz bağlanan yeni tablo hesap silmeyi canlıda yabancı anahtar hatasıyla düşürür."""
    r = subprocess.run(["git", "ls-files", "-z", "*.sql"], cwd=_KOK, capture_output=True, timeout=120, check=True)
    refs = {
        name.decode(): re.findall(r"references auth\.users[^,;]*", _read(_KOK / name.decode()))
        for name in r.stdout.split(b"\0")
        if name
    }
    found = [(name, ref) for name, all_refs in refs.items() for ref in all_refs]
    assert len(found) >= 3, f"VAKUM: {found}"
    assert [f for f in found if "on delete cascade" not in f[1]] == []


def test_revert_drops_every_function_and_keeps_the_record():
    created = set(re.findall(r"create or replace function public\.(\w+)\(", _read(_SQL)))
    revert = _read(_REVERT)
    assert created == set(re.findall(r"drop function if exists public\.(\w+)\(", revert)) != set()
    assert "account_deletions" not in revert


@pytest.mark.parametrize("path", [_SQL, _REVERT], ids=["apply", "revert"])
def test_file_is_one_transaction_and_reloads_the_api(path):
    sql = _read(path)
    assert sql.startswith("begin;") and sql.endswith("notify pgrst, 'reload schema'; commit;")

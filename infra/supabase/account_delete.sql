-- Author: mertaygn, cglrgrkn
-- =============================================================================
-- HESAP SİLME (2.4.5 · sahip kararları Y808 / Y810 / Y811)
-- =============================================================================
--
-- NE YAPAR: program, telefon ve site aynı iki işlevi çağırır.
--   account_delete_info()  → salt okur: silmeye engel var mı, kaç jeton yanacak. İşlev canlıda yoksa istemci «şu an yapılamıyor» der.
--   delete_my_account()    → ÇAĞIRANIN hesabını siler. Tek işlemdir: ya hepsi ya hiçbiri.
--
-- NE SİLİNİR: auth.users satırı → e-posta, şifre özeti, kayıt bilgileri, bütün oturumlar; ona `on delete cascade` ile bağlı subscriptions,
--   token_balances, token_ledger; hesabın giriş günlüğündeki satırları (e-posta içerir).
--   Kişiye yazılmış klinik çağrılarını (e-posta içerir) module_rights.sql'in tetiği siler.
-- NE KALIR: account_deletions'ta yalnız hesap numarası + tarih, 3 yıl (Y810 H-S4); klinikte çalıştıysa erişim hakları kaydında
--   (module_grant_log) hesap numarası, ad ve e-posta olmadan. devices / patients / treatment_sessions cihaz kimliğine
--   bağlıdır, hesaba değil → dokunulmaz (Y810 H-S1).
--
-- GÜVENLİK
--   * Kimlik parametre DEĞİLDİR, belirteçten okunur (auth.uid()) → kimse başkasının hesabını silemez.
--   * Çalınmış ya da açık unutulmuş oturum yetmez: belirtecin `amr` alanında SON 5 DAKİKADA şifreyle giriş aranır. Belirteç yenilemek bu
--     zamanı ilerletmez.
--   * auth.users satırı önce kilitlenir: o sırada gelen ödeme bildirimi yeni abonelik yazamaz (yabancı anahtar bekler, sonra düşer).
--
-- UYGULAMA: SQL Editor → yapıştır → Run ya da `python tools/dev/supabase_sql.py --dosya infra/supabase/account_delete.sql --yaz`.
--   Yeniden çalıştırmak zararsızdır. Geri alma: account_delete_revert.sql.
-- =============================================================================

begin;

create table if not exists public.account_deletions (
  user_id    uuid primary key,                     -- auth.users'a bağlı DEĞİL: hesap silinince de kalır
  deleted_on date not null default current_date
);
alter table public.account_deletions enable row level security;
revoke all on public.account_deletions from public, anon, authenticated;

-- Silmeye engel: '' (yok) | 'subscription' (süren abonelik, kart çekilmeye devam ederdi) | 'debt' (ödenmemiş kullanım)
create or replace function public._account_delete_block(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from public.subscriptions s
                  where s.user_id = p_user and s.stripe_subscription_id is not null and s.status <> 'canceled') then 'subscription'
    when exists (select 1 from public.token_balances b
                  where b.user_id = p_user and b.kullandikca_borc > 0) then 'debt'
    else ''
  end;
$$;

create or replace function public.account_delete_info()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'block', public._account_delete_block(auth.uid()),
    'credits', coalesce((select b.aylik_hak + b.satin_alinan from public.token_balances b where b.user_id = auth.uid()), 0)
  );
$$;

create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_block text;
begin
  if v_user is null then
    return jsonb_build_object('status', 'reauth');
  end if;
  if not exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) as a
     where a ->> 'method' = 'password'
       and (a ->> 'timestamp')::bigint > extract(epoch from now()) - 300
  ) then
    return jsonb_build_object('status', 'reauth');
  end if;

  perform 1 from auth.users u where u.id = v_user for update;
  if not found then
    return jsonb_build_object('status', 'deleted');  -- önceki istek işlenmiş, yanıtı yolda kaybolmuş
  end if;

  v_block := public._account_delete_block(v_user);
  if v_block <> '' then
    return jsonb_build_object('status', v_block);
  end if;

  delete from auth.audit_log_entries where payload ->> 'actor_id' = v_user::text;
  delete from auth.users where id = v_user;
  insert into public.account_deletions (user_id) values (v_user);
  -- Saklama süresi dolan silme kayıtları
  delete from public.account_deletions where deleted_on < current_date - interval '3 years';
  return jsonb_build_object('status', 'deleted');
end;
$$;

-- Yetkiler rol rol yazılır: Supabase yeni işleve anon ve authenticated yetkisini AYRICA verir.
revoke all on function public._account_delete_block(uuid) from public, anon, authenticated;
revoke all on function public.account_delete_info() from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.account_delete_info() to authenticated;
grant execute on function public.delete_my_account() to authenticated;

notify pgrst, 'reload schema';

commit;

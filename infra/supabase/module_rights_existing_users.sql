-- Author: mertaygn, cglrgrkn
-- =============================================================================
-- BUGÜNKÜ KULLANICILAR: HER MODÜL AÇIK (2.4.5 · sahip kararı Y821-6a) — BİR KEZ, SATIŞTAN ÖNCE
-- =============================================================================
--
-- NE YAPAR: o ana dek açılmış ve hiçbir kliniğe bağlı olmayan her hesaba bir kişilik klinik kurar (yöneticisi kendisi) ve bütün modülleri
--   süresiz açar. Var olan kliniklerde yalnız HİÇ YAZILMAMIŞ modülleri ekler; elle açtığınız, kapattığınız ya da süre verdiğiniz satıra dokunmaz.
--   Sonra kilit açılabilir (panel_lock(true)); açılmadan kimse fark görmez.
-- NE YAPMAZ: kilidi AÇMAZ. Platform yöneticilerine klinik kurmaz (kliniğe üye olamazlar).
--
-- SIRA: module_rights.sql → platform yöneticisi (panel_platform_admin) → BU DOSYA. Platform yöneticisi yoksa durur: önce bu dosya çalışsaydı
--   sizin hesabınız da bir kliniğe üye olur, yönetici yapılamazdı.
-- İKİNCİ ÇALIŞTIRMA hiçbir şey yapmaz: satıştan sonra açılan hesaplara bedava hak yazılamaz.
--
-- UYGULAMA: `python tools/dev/supabase_sql.py --dosya infra/supabase/module_rights_existing_users.sql --yaz`
-- GERİ ALMA: gerekmez; kilit kapalıyken etkisi yoktur.
-- =============================================================================

begin;

do $$
declare
  v_done  timestamptz;
  v_role  text;
  v_user  uuid;
  v_id    uuid;
  v_users integer := 0;
begin
  select s.existing_users_at into v_done from public.module_lock_settings s for update;
  if v_done is not null then
    raise notice 'Daha önce yapılmış (%). Hiçbir şey değişmedi.', to_char(v_done, 'DD.MM.YYYY HH24:MI');
    return;
  end if;
  if not exists (select 1 from public.platform_admins) then
    raise exception 'Önce platform yöneticisini ekleyin: select public.panel_platform_admin(''<e-posta>'');';
  end if;
  select r.code into strict v_role from public.roles r join public.role_permissions rp on rp.role = r.code and rp.permission = 'team.manage'
   order by r.sort limit 1;
  for v_user in
    select u.id from auth.users u
     where u.deleted_at is null
       and not exists (select 1 from public.clinic_members m where m.user_id = u.id)
       and not exists (select 1 from public.platform_admins a where a.user_id = u.id)
  loop
    insert into public.clinics (name) values ('Kişisel ' || upper(left(v_user::text, 8))) returning id into v_id;
    insert into public.clinic_members (user_id, clinic_id, role) values (v_user, v_id, v_role);
    v_users := v_users + 1;
  end loop;
  insert into public.clinic_modules (clinic_id, module, source)
  select c.id, m.code, 'presale' from public.clinics c cross join public.modules m where not m.open_to_all
  on conflict (clinic_id, module) do nothing;
  update public.module_lock_settings s set existing_users_at = now() where s.only_row;
  insert into public.module_grant_log (action, after) values ('existing_users', jsonb_build_object('users', v_users));
  raise notice 'Tamam: % hesaba bir kişilik klinik kuruldu, bütün modüller süresiz açıldı.', v_users;
end;
$$;

commit;

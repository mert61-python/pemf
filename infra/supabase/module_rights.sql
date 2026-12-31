-- Author: mertaygn, cglrgrkn
-- =============================================================================
-- MODÜL HAKLARI — TEMEL (2.4.5 · sahip kararları Y821, Y822, Y823)
-- =============================================================================
--
-- NE YAPAR: hangi modülün kimde açık olduğunu tutar. Modülü KLİNİK alır; BİZ kliniğe açarız (panel_* işlevleri), program yalnız sonucu okur
--   (my_module_rights). Tek başına çalışan = bir kişilik klinik.
--   Klinik yöneticisinin dağıtma işlemleri ve çalışan çağrısı BURADA YOK: rol / modül mimarisi gelince eklenir (Y823).
--
-- KARAR SIRASI (tek yer: _member_modules; başka hiçbir yerde yeniden hesaplanmaz)
--   1. Herkese açık modül (modules.open_to_all) → açık.
--   2. Modül klinikte açık mı (clinic_modules)? Değilse kapalı.
--   3. Bu kişi için ayrıca bir şey yazılmışsa (member_modules) o; yazılmamışsa rolünün hazır modülleri (role_modules).
--   Birden çok kliniğin üyesinde sonuç birleşimdir (_module_rights).
--
-- ROLLER VE DAĞILIM VERİDİR: hiçbir işlev rol adı bilmez. Rol eklemek, adını ya da modüllerini değiştirmek = satır değiştirmek.
--
-- GENEL DÜĞME: module_lock_settings.lock_on = false iken herkeste her şey açıktır. BAŞLANGIÇ DEĞERİ BUDUR; geri dönüş de budur:
--   update public.module_lock_settings set lock_on = false;
--
-- GÜVENLİK
--   * Rol yalnız clinic_members'tan gelir. Hesabın kayıt bilgilerindeki hesap türünü kullanıcının KENDİSİ değiştirebilir: burada okunmaz.
--   * Tablolarda anon / authenticated yetkisi yoktur. Kullanıcı yalnız kendi hakkını okur; kimlik parametre DEĞİLDİR (auth.uid()).
--   * panel_* işlevleri yalnız SQL Editor'den (postgres) çalışır.
--
-- HESAP SİLME: üyelik ve kişiye yazılanlar hesapla birlikte silinir (on delete cascade). Klinik ve satın aldıkları kalır.
--
-- UYGULAMA: SQL Editor → yapıştır → Run ya da `python tools/dev/supabase_sql.py --dosya infra/supabase/module_rights.sql --yaz`.
--   Yeniden çalıştırmak zararsızdır: sonradan değiştirdiğiniz satırlara dokunmaz. Geri alma: module_rights_revert.sql.
-- =============================================================================

begin;

-- ── TABLOLAR ─────────────────────────────────────────────────────────────────

create table if not exists public.modules (
  code        text primary key,
  name_tr     text not null,
  name_en     text not null,
  sort        integer not null,
  open_to_all boolean not null default false       -- klinik satırı istemez
);

create table if not exists public.roles (
  code    text primary key,
  name_tr text not null,
  name_en text not null,
  sort    integer not null,
  manages boolean not null default false           -- klinik yöneticisi rolü: panel_clinic_create bu rolü verir
);

-- O role hazır gelen modüller.
create table if not exists public.role_modules (
  role   text not null references public.roles (code) on update cascade on delete cascade,
  module text not null references public.modules (code) on update cascade on delete cascade,
  primary key (role, module)
);

create table if not exists public.clinics (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

-- Kliniğin satın aldıkları: YALNIZ BİZ yazarız.
create table if not exists public.clinic_modules (
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  module     text not null references public.modules (code) on update cascade,
  state      text not null default 'open' check (state in ('open', 'closed')),
  until      date,                                 -- son gün; boş = süresiz
  closed_on  date,                                 -- kapattığımız gün
  source     text not null default 'sale',
  note       text,
  updated_at timestamptz not null default now(),
  primary key (clinic_id, module),
  check ((state = 'closed') = (closed_on is not null))
);

create table if not exists public.clinic_members (
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  role      text not null references public.roles (code) on update cascade,
  joined_at timestamptz not null default now(),
  primary key (clinic_id, user_id)
);
create index if not exists clinic_members_user on public.clinic_members (user_id);

-- Kişiye özel karar: rolün hazır modüllerinin önündedir.
create table if not exists public.member_modules (
  clinic_id uuid not null,
  user_id   uuid not null,
  module    text not null references public.modules (code) on update cascade on delete cascade,
  allowed   boolean not null,
  primary key (clinic_id, user_id, module),
  foreign key (clinic_id, user_id) references public.clinic_members (clinic_id, user_id) on delete cascade
);

-- Kim, ne zaman, ne yaptı. Yalnız eklenir. Hesaba BAĞLI DEĞİL (hesap silinince satır kalır); ad ve e-posta YAZILMAZ.
create table if not exists public.module_grant_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor     uuid,                                  -- boş = biz (panel)
  action    text not null,
  clinic_id uuid,
  user_id   uuid,
  module    text,
  detail    text
);

create table if not exists public.module_lock_settings (
  only_row   boolean primary key default true check (only_row),
  lock_on    boolean not null default false,
  grace_days integer not null default 30 check (grace_days >= 0)   -- bitişten sonra modülün açık kaldığı ek süre
);

alter table public.modules              enable row level security;
alter table public.roles                enable row level security;
alter table public.role_modules         enable row level security;
alter table public.clinics              enable row level security;
alter table public.clinic_modules       enable row level security;
alter table public.clinic_members       enable row level security;
alter table public.member_modules       enable row level security;
alter table public.module_grant_log     enable row level security;
alter table public.module_lock_settings enable row level security;

revoke all on public.modules, public.roles, public.role_modules, public.clinics, public.clinic_modules, public.clinic_members,
  public.member_modules, public.module_grant_log, public.module_lock_settings
  from public, anon, authenticated;

-- ── BAŞLANGIÇ VERİSİ (var olan satıra dokunulmaz) ────────────────────────────

insert into public.modules (code, name_tr, name_en, sort, open_to_all) values
  ('seans',            'Seans yönetimi',            'Session management',                 1, true),
  ('ai-pro-kedi',      'AI Pro (kedi)',             'AI Pro (cat)',                       2, false),
  ('on-degerlendirme', 'Ön değerlendirme',          'Preliminary assessment',             3, false),
  ('klinik-goruntu',   'Klinik görüntüleme',        'Clinical imaging',                   4, false),
  ('petri-fantom',     'Petri ve fantom deneyleri', 'Well plate and phantom experiments', 5, false),
  ('bobrek',           'Böbrek araştırma seti',     'Kidney research set',                6, false),
  ('yara',             'Yara kapanma analizi',      'Wound closure analysis',             7, false),
  ('simulasyon',       'Simülasyon',                'Simulation',                         8, false)
on conflict (code) do nothing;

-- Roller ve dağılım TASLAKTIR (Y822-3); mimari gelince satırları değişir. İkisi de yalnız tablo BOŞKEN yazılır: sonradan sildiğiniz ya da
-- değiştirdiğiniz satır yeniden çalıştırınca geri gelmez.
insert into public.roles (code, name_tr, name_en, sort, manages)
select v.* from (values
  ('clinic_admin', 'Klinik yöneticisi', 'Clinic administrator',               1, true),
  ('veterinarian', 'Veteriner',         'Veterinarian',                       2, false),
  ('technician',   'Teknisyen',         'Technician',                         3, false),
  ('researcher',   'Araştırmacı',       'Researcher',                         4, false)
) as v (code, name_tr, name_en, sort, manages)
 where not exists (select 1 from public.roles);

-- ⚠️ Yalnız tablo BOŞKEN dolar (sahibin değiştirdiği dağılım ezilmesin). Sonradan eklenen modülün rol satırı elle yazılır; yazılmazsa modül
--    kliniğe açılsa da orada kimse kullanamaz (`not_given`), yönetici de:
--      insert into public.role_modules (role, module) select code, '<yeni modül>' from public.roles where code <> 'technician';
insert into public.role_modules (role, module)
select r.code, m.code
  from public.roles r cross join public.modules m
 where (r.code <> 'technician' or m.open_to_all)
   and not exists (select 1 from public.role_modules);

insert into public.module_lock_settings (only_row) values (true) on conflict (only_row) do nothing;

-- ── ORTAK YARDIMCILAR (dışarıdan çağrılamaz) ─────────────────────────────────

create or replace function public._module_log_locked()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'module_grant_log yalnız eklenir: değiştirilemez, silinemez.';
end;
$$;
drop trigger if exists module_grant_log_locked on public.module_grant_log;
create trigger module_grant_log_locked before update or delete or truncate on public.module_grant_log
  for each statement execute function public._module_log_locked();

create or replace function public._module_log(p_action text, p_clinic uuid, p_user uuid, p_module text, p_detail text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.module_grant_log (actor, action, clinic_id, user_id, module, detail)
  values (auth.uid(), p_action, p_clinic, p_user, p_module, p_detail);
$$;

-- TEK KARAR: bir üyenin bir klinikteki modülleri.
--   state: open (açık) | not_given (klinikte var, bu kişiye verilmemiş) | expired (süresi + ek süre bitti) | closed (biz kapattık) | none (alınmamış)
create or replace function public._member_modules(p_clinic uuid, p_user uuid)
returns table (code text, state text, until date)
language sql
stable
security definer
set search_path = public
as $$
  select m.code,
         case
           when m.open_to_all then 'open'
           when cm.module is null then 'none'
           when cm.state = 'closed' then 'closed'
           when cm.until + s.grace_days < current_date then 'expired'
           when coalesce(mm.allowed, rm.module is not null) then 'open'
           else 'not_given'
         end,
         case when m.open_to_all then null when cm.state = 'closed' then cm.closed_on else cm.until end
    from public.clinic_members cb
    cross join public.modules m
    cross join public.module_lock_settings s
    left join public.clinic_modules cm on cm.clinic_id = cb.clinic_id and cm.module = m.code
    left join public.member_modules mm on mm.clinic_id = cb.clinic_id and mm.user_id = cb.user_id and mm.module = m.code
    left join public.role_modules   rm on rm.role = cb.role and rm.module = m.code
   where cb.clinic_id = p_clinic and cb.user_id = p_user;
$$;

-- Kişinin bütün kliniklerinin birleşimi: her modülde en iyi durum, eşitse en geç bitiş (boş = süresiz). Kliniği olmayan: yalnız herkese açıklar.
create or replace function public._module_rights(p_user uuid)
returns table (code text, state text, until date)
language sql
stable
security definer
set search_path = public
as $$
  select distinct on (m.sort, m.code)
         m.code,
         coalesce(x.state, case when m.open_to_all then 'open' else 'none' end),
         x.until
    from public.modules m
    left join (
      select r.code, r.state, r.until
        from public.clinic_members cb
        cross join lateral public._member_modules(cb.clinic_id, cb.user_id) r
       where cb.user_id = p_user
    ) x on x.code = m.code
   order by m.sort, m.code,
            array_position(array['open', 'not_given', 'expired', 'closed', 'none'], x.state),
            x.until desc nulls first;
$$;

-- ── PROGRAMIN OKUDUĞU ────────────────────────────────────────────────────────

-- Çağıranın kendi hakkı: {"lock": …, "modules": [{"code", "state", "until"}]}. Kilit kapalıyken hepsi açık ve süresiz. Girişsiz çağrıya boş.
create or replace function public.my_module_rights()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'lock',    s.lock_on,
    'modules', (select jsonb_agg(jsonb_build_object(
                         'code',  r.code,
                         'state', case when s.lock_on then r.state else 'open' end,
                         'until', case when s.lock_on then r.until end))
                  from public._module_rights(auth.uid()) r))
    from public.module_lock_settings s
   where auth.uid() is not null;
$$;

-- ── BİZ (SQL Editor) ─────────────────────────────────────────────────────────
-- Tanınmayan her değer açık bir hata verir ve hiçbir şey yazılmaz.

create or replace function public._find_user(p_email text)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
begin
  select array_agg(u.id) into v_ids from auth.users u where lower(u.email) = lower(btrim(p_email)) and u.deleted_at is null;
  if v_ids is null then
    raise exception '"%" e-postasıyla açılmış hesap yok. Kişi önce programdan ya da siteden kayıt olmalı.', p_email;
  end if;
  if cardinality(v_ids) > 1 then
    raise exception '"%" e-postasıyla birden çok hesap var: %', p_email, array_to_string(v_ids, ', ');
  end if;
  return v_ids[1];
end;
$$;

-- Klinik adıyla ya da numarasıyla yazılır.
create or replace function public._find_clinic(p_clinic text)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
begin
  select array_agg(c.id order by c.id) into v_ids from public.clinics c
   where c.id::text = lower(btrim(p_clinic)) or lower(c.name) = lower(btrim(p_clinic));
  if v_ids is null then
    raise exception '"%" adında klinik yok. Önce panel_clinic_create ile kurun.', p_clinic;
  end if;
  if cardinality(v_ids) > 1 then
    raise exception '"%" adında birden çok klinik var; klinik numarasını yazın: %', p_clinic, array_to_string(v_ids, ', ');
  end if;
  return v_ids[1];
end;
$$;

-- 'hepsi' → satılan bütün modüller; değilse kısa ad ya da Türkçe ad.
create or replace function public._find_modules(p_module text)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_codes text[];
begin
  select array_agg(m.code order by m.sort) into v_codes from public.modules m
   where not m.open_to_all and (lower(btrim(p_module)) = 'hepsi' or m.code = lower(btrim(p_module)) or m.name_tr = btrim(p_module));
  if v_codes is null then
    raise exception '"%" diye satılan bir modül yok. Yazılabilecekler: hepsi, %', p_module,
      (select string_agg(m.code, ', ' order by m.sort) from public.modules m where not m.open_to_all);
  end if;
  return v_codes;
end;
$$;

create or replace function public.panel_clinic_create(p_name text, p_admin_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := public._find_user(p_admin_email);
  v_role text := (select r.code from public.roles r where r.manages order by r.sort, r.code limit 1);
  v_id   uuid;
begin
  if coalesce(length(btrim(p_name)), 0) not between 1 and 120 then
    raise exception 'Klinik adı boş olamaz ve 120 harfi geçemez.';
  end if;
  if v_role is null then
    raise exception 'Yönetici rolü tanımlı değil: roles tablosunda bir satırın "manages" değeri true olmalı.';
  end if;
  select c.id into v_id from public.clinics c join public.clinic_members m on m.clinic_id = c.id
   where c.name = btrim(p_name) and m.user_id = v_user and m.role = v_role;
  if v_id is not null then
    return format('"%s" zaten kurulu (numarası %s), yöneticisi %s.', btrim(p_name), v_id, p_admin_email);
  end if;
  insert into public.clinics (name) values (btrim(p_name)) returning id into v_id;
  insert into public.clinic_members (clinic_id, user_id, role) values (v_id, v_user, v_role);
  perform public._module_log('clinic_create', v_id, v_user, null, v_role);
  return format('"%s" kuruldu (numarası %s), yöneticisi %s.', btrim(p_name), v_id, p_admin_email);
end;
$$;

create or replace function public.panel_module_open(p_clinic text, p_module text, p_until date default null, p_note text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id    uuid := public._find_clinic(p_clinic);
  v_codes text[] := public._find_modules(p_module);
begin
  if p_until < current_date then
    raise exception 'Bitiş günü (%) geçmişte. İleri bir gün yazın ya da süresiz açmak için boş bırakın.', to_char(p_until, 'DD.MM.YYYY');
  end if;
  insert into public.clinic_modules (clinic_id, module, until, note)
  select v_id, x, p_until, p_note from unnest(v_codes) x
  on conflict (clinic_id, module) do update
    set state = 'open', until = excluded.until, closed_on = null, source = excluded.source, note = excluded.note, updated_at = now();
  perform public._module_log('open', v_id, null, x, coalesce(p_until::text, 'süresiz')) from unnest(v_codes) x;
  return format('Açıldı: %s · %s · %s.', (select c.name from public.clinics c where c.id = v_id), array_to_string(v_codes, ', '),
                coalesce('bitiş ' || to_char(p_until, 'DD.MM.YYYY'), 'süresiz'));
end;
$$;

create or replace function public.panel_module_close(p_clinic text, p_module text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id    uuid := public._find_clinic(p_clinic);
  v_codes text[] := public._find_modules(p_module);
  v_done  text[];
begin
  with done as (
    update public.clinic_modules cm set state = 'closed', closed_on = current_date, updated_at = now()
     where cm.clinic_id = v_id and cm.module = any (v_codes) and cm.state = 'open'
    returning cm.module)
  select array_agg(d.module order by d.module) into v_done from done d;
  if v_done is null then
    raise exception 'Kapatılacak bir şey yok: "%" bu klinikte zaten açık değil.', p_module;
  end if;
  perform public._module_log('close', v_id, null, x, null) from unnest(v_done) x;
  return format('Kapatıldı: %s · %s.', (select c.name from public.clinics c where c.id = v_id), array_to_string(v_done, ', '));
end;
$$;

-- Bir kişinin bütün hakları, klinik klinik. Hiçbir şey değiştirmez. Boş sonuç = hiçbir kliniğin üyesi değil, yalnız herkese açık modüller.
create or replace function public.panel_rights(p_email text)
returns table (klinik text, rol text, modul text, durum text, bitis date)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := public._find_user(p_email);      -- önce: kliniği olmayan ile hiç kayıtlı olmayan karışmasın
begin
  return query
    select c.name, r.name_tr, m.name_tr,
           case d.state when 'open' then 'açık' when 'not_given' then 'klinikte var, kişiye verilmemiş' when 'expired' then 'süresi bitti'
                        when 'closed' then 'kapatıldı' else 'alınmamış' end,
           d.until
      from public.clinic_members b
      join public.clinics c on c.id = b.clinic_id
      join public.roles r on r.code = b.role
      cross join lateral public._member_modules(b.clinic_id, b.user_id) d
      join public.modules m on m.code = d.code
     where b.user_id = v_user
     order by c.name, c.id, m.sort;
end;
$$;

-- ── YETKİLER ─────────────────────────────────────────────────────────────────
-- Rol rol yazılır: Supabase yeni işleve anon ve authenticated yetkisini AYRICA verir; yalnız `from public` yetmez.

revoke all on function public._module_log_locked() from public, anon, authenticated;
revoke all on function public._module_log(text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public._member_modules(uuid, uuid) from public, anon, authenticated;
revoke all on function public._module_rights(uuid) from public, anon, authenticated;
revoke all on function public._find_user(text) from public, anon, authenticated;
revoke all on function public._find_clinic(text) from public, anon, authenticated;
revoke all on function public._find_modules(text) from public, anon, authenticated;
revoke all on function public.panel_clinic_create(text, text) from public, anon, authenticated;
revoke all on function public.panel_module_open(text, text, date, text) from public, anon, authenticated;
revoke all on function public.panel_module_close(text, text) from public, anon, authenticated;
revoke all on function public.panel_rights(text) from public, anon, authenticated;
revoke all on function public.my_module_rights() from public, anon;
grant execute on function public.my_module_rights() to authenticated;

notify pgrst, 'reload schema';

commit;

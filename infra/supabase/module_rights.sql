-- Author: mertaygn, cglrgrkn
-- =============================================================================
-- ERİŞİM HAKLARI (2.4.5 · sahip kararları Y821, Y822, Y839)
-- =============================================================================
--
-- NE TUTAR: kliniğin aldığı modüller ve analizler · kimin hangi klinikte, hangi rolle çalıştığı · rolün izinleri · bekleyen çağrılar · kim ne
--   değiştirdi. Modülü KLİNİK alır, BİZ açarız (admin_* / panel_*); klinik yöneticisi çalışanlarına dağıtır (team_*); program yalnız sonucu
--   okur (my_access). Tek başına çalışan = bir kişilik klinik. Bir kişi tek klinikte çalışır.
--
-- KARAR (tek yer: _member_access ve _may; ekip ekranı, yönetim sayfası ve değişiklik işlevleri de bunları kullanır)
--   Modül: herkese açıksa açık → klinikte satırı yoksa alınmamış → kapatılmışsa / süresi + ek süresi geçmişse kapalı → kişinin listesi.
--   Analiz (parça): kliniğin listesi ∩ kişinin listesi. İzin: kişiye özel istisna varsa o, yoksa rolün satırları.
--   Kapalı klinikte (clinics.active = false) yalnız herkese açık modül kalır, hiçbir izin verilmez.
--
-- ⚠️ BOŞ LİSTENİN ANLAMI: `null` = sınır yok (kişide kliniğin tamamı, klinikte paketin bütün analizleri) · `[]` = HİÇBİRİ.
--   Modül ekseninde ise klinikte SATIR YOKSA modül ALINMAMIŞTIR: «boş», kliniğin modülünde kapalı, analiz listesinde açık demektir.
--
-- GENEL DÜĞME: module_lock_settings.lock_on = false iken herkeste her şey açıktır. BAŞLANGIÇ DEĞERİ BUDUR; geri dönüş de budur:
--   update public.module_lock_settings set lock_on = false;
--
-- GÜVENLİK
--   * Rol yalnız clinic_members'tan gelir. Hesabın kayıt bilgilerini kullanıcının KENDİSİ değiştirebilir: hiçbir kararda okunmaz.
--   * Tablolarda anon / authenticated yetkisi yoktur; bütün erişim işlevlerledir. Kimlik parametre DEĞİLDİR (auth.uid()).
--   * Yönetim işlevi reddi `raise` ile DEĞİL yanıtla verir ({"ok": false, "code": …}): `raise` ret kaydını da geri alırdı.
--   * Değişiklik klinik satırını kilitler, yetkiyi kilitten SONRA okur: iki yönetici aynı anda birbirini düşüremez.
--   * E-posta eşlemesi yalnız ASCII küçük harfledir. Türkçe `İ` / `ı` hesap tarafında `i` SAYILMAZ (benzer harfli başka bir adres
--     sahibinin çağrıyı almaması için); yöneticinin yazdığı `İ` düzeltilir.
--   * panel_* işlevleri yalnız SQL Editor'den (postgres) çalışır.
--
-- ÇAĞRI: 14 gün geçerli, klinikte en çok 50 bekleyen. Çağıranı artık o kliniği yönetemeyen çağrı silinir (çıkarılan yönetici, bıraktığı çağrıyla
--   geri giremez); klinikte kimse kalmayınca yalnız BİZİM yönetici çağrımız durur (çağrılan kişi yöneticisiz kliniğe düşmez).
--
-- HESAP SİLME: üyelik, kişiye yazılanlar ve platform yöneticiliği hesapla birlikte silinir (on delete cascade); o e-postaya yazılmış çağrıları
--   auth.users'taki tetik siler. Klinik ve aldıkları kalır; değişiklik kaydında yalnız hesap numarası kalır.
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
  open_to_all boolean not null default false       -- klinik satırı istemez, kapatılamaz
);

-- Paketin içindeki analizler. Parçası olmayan modül tek parçadır.
create table if not exists public.module_parts (
  code    text primary key,                        -- bütün paketlerde tek
  module  text not null references public.modules (code) on update cascade,
  name_tr text not null,
  name_en text not null,
  sort    integer not null
);

create table if not exists public.roles (
  code    text primary key,
  name_tr text not null,
  name_en text not null,
  sort    integer not null
);

create table if not exists public.permissions (
  code    text primary key,
  name_tr text not null,
  name_en text not null,
  sort    integer not null
);

create table if not exists public.role_permissions (
  role       text not null references public.roles (code) on update cascade on delete cascade,
  permission text not null references public.permissions (code) on update cascade on delete cascade,
  primary key (role, permission)
);

create table if not exists public.clinics (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 120),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- Kliniğin aldıkları: YALNIZ BİZ yazarız.
create table if not exists public.clinic_modules (
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  module     text not null references public.modules (code) on update cascade,
  state      text not null default 'open' check (state in ('open', 'closed')),
  until      date,                                 -- son gün; boş = süresiz
  closed_on  date,                                 -- kapattığımız gün
  parts      text[],
  source     text not null default 'sale',
  note       text,
  updated_at timestamptz not null default now(),
  primary key (clinic_id, module),
  check ((state = 'closed') = (closed_on is not null))
);
comment on table public.clinic_modules is 'Kliniğin aldığı modüller. SATIR YOK = ALINMAMIŞ (kapalı).';
comment on column public.clinic_modules.parts is
  'Bu pakette açık analizler. null = HEPSİ açık · {} = HİÇBİRİ açık değil · dolu = yalnız yazılanlar. (Modülde «satır yok» kapalı, burada «null» açık demektir.)';

create table if not exists public.clinic_members (
  user_id   uuid primary key references auth.users (id) on delete cascade,       -- bir kişi tek klinikte
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  role      text not null references public.roles (code) on update cascade,
  modules   text[],
  parts     text[],
  joined_at timestamptz not null default now()
);
create index if not exists clinic_members_clinic on public.clinic_members (clinic_id);
comment on column public.clinic_members.modules is
  'Kişiye verilen modüller. null = kliniğin TAMAMI (sonradan alınanlar da) · {} = HİÇBİRİ · dolu = yalnız yazılanlar. Kliniğin almadığı modülü açmaz.';
comment on column public.clinic_members.parts is
  'Kişiye verilen analizler (bütün paketler için tek liste). null = kliniğinki · {} = HİÇBİRİ · dolu = yalnız yazılanlar.';

-- Kişiye özel izin istisnası: rolün satırlarının önündedir. Satır yok = rolünki geçerli.
create table if not exists public.member_permissions (
  user_id    uuid not null references public.clinic_members (user_id) on delete cascade,
  permission text not null references public.permissions (code) on update cascade on delete cascade,
  allowed    boolean not null,
  primary key (user_id, permission)
);

create table if not exists public.clinic_invites (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  email      text not null,                        -- _email_key biçiminde
  role       text not null references public.roles (code) on update cascade,
  invited_by uuid,                                 -- çağıran klinik yöneticisi; boş = BİZ. Hesaba bağlı değil: silinince boşalıp bizimki sayılmasın
  expires_at timestamptz not null default now() + interval '14 days',
  unique (clinic_id, email)
);
create index if not exists clinic_invites_email on public.clinic_invites (email);

-- Biz. Yalnız SQL Editor'den eklenir (panel_platform_admin). Kliniğe üye olamaz.
create table if not exists public.platform_admins (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- Kim, ne zaman, neyi neden neye çevirdi; reddedilen denemeler de. Yalnız eklenir. Hesaba BAĞLI DEĞİL (hesap silinince satır kalır);
-- ad ve e-posta YAZILMAZ.
create table if not exists public.module_grant_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor     uuid,                                  -- boş = SQL Editor
  action    text not null,
  code      text,                                  -- boş = yapıldı; dolu = ret nedeni
  clinic_id uuid,
  user_id   uuid,
  subject   text,                                  -- modül, izin ya da çağrı
  before    jsonb,
  after     jsonb
);
create index if not exists module_grant_log_refusals on public.module_grant_log (actor, at) where code is not null;

create table if not exists public.module_lock_settings (
  only_row          boolean primary key default true check (only_row),
  lock_on           boolean not null default false,
  grace_days        integer not null default 30 check (grace_days >= 0),  -- bitişten sonra modülün açık kaldığı ek süre
  existing_users_at timestamptz                    -- module_rights_existing_users.sql ne zaman çalıştı
);

alter table public.modules              enable row level security;
alter table public.module_parts         enable row level security;
alter table public.roles                enable row level security;
alter table public.permissions          enable row level security;
alter table public.role_permissions     enable row level security;
alter table public.clinics              enable row level security;
alter table public.clinic_modules       enable row level security;
alter table public.clinic_members       enable row level security;
alter table public.member_permissions   enable row level security;
alter table public.clinic_invites       enable row level security;
alter table public.platform_admins      enable row level security;
alter table public.module_grant_log     enable row level security;
alter table public.module_lock_settings enable row level security;

revoke all on public.modules, public.module_parts, public.roles, public.permissions, public.role_permissions, public.clinics,
  public.clinic_modules, public.clinic_members, public.member_permissions, public.clinic_invites, public.platform_admins,
  public.module_grant_log, public.module_lock_settings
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

insert into public.module_parts (code, module, name_tr, name_en, sort) values
  ('landmark',       'on-degerlendirme', 'Yüz Ağrısı (FGS)',        'Facial Pain (FGS)',       1),
  ('disease',        'on-degerlendirme', 'Hastalık',                'Disease',                 2),
  ('cat_sound',      'on-degerlendirme', 'Kedi Sesi',               'Cat Sound',               3),
  ('thermal',        'klinik-goruntu',   'Termal',                  'Thermal',                 4),
  ('reticulocytes',  'klinik-goruntu',   'Retikülosit',             'Reticulocyte',            5),
  ('cat_organ',      'klinik-goruntu',   'Kedi Organ',              'Feline Organ',            6),
  ('segmentation',   'klinik-goruntu',   'Segmentasyon',            'Segmentation',            7),
  ('em_petri',       'petri-fantom',     'Petri Kuyu',              'Well Plate',              8),
  ('em_fantom',      'petri-fantom',     'Fantom Tümör',            'Tumor Phantom',           9),
  ('aipro_petri',    'petri-fantom',     'AI Pro (petri)',          'AI Pro (well plate)',    10),
  ('aipro_fantom',   'petri-fantom',     'AI Pro (fantom)',         'AI Pro (phantom)',       11),
  ('kidney_ct',      'bobrek',           'Böbrek CT',               'Kidney CT',              12),
  ('histopath',      'bobrek',           'Böbrek Patoloji',         'Kidney Pathology',       13),
  ('kidney_rna',     'bobrek',           'Böbrek RNA',              'Kidney RNA',             14),
  ('kidney_disease', 'bobrek',           'Böbrek Hastalığı',        'Kidney Disease',         15),
  ('cell_scratch',   'yara',             'Yara Kapanma (Scratch)',  'Wound Closure (Scratch)', 16)
on conflict (code) do nothing;

insert into public.permissions (code, name_tr, name_en, sort) values
  ('patient.write',  'Hasta ekleme ve düzenleme', 'Add and edit patients', 1),
  ('record.delete',  'Kayıt silme',               'Delete records',        2),
  ('session.start',  'Seans başlatma',            'Start sessions',        3),
  ('aipro.start',    'AI Pro başlatma',           'Start AI Pro',          4),
  ('analysis.run',   'Yapay zekâ analizi',        'Run AI analyses',       5),
  ('simulation.run', 'Simülasyon çalıştırma',     'Run simulations',       6),
  ('team.manage',    'Ekip yönetimi',             'Manage the team',       7)
on conflict (code) do nothing;

-- Roller ve izinleri yalnız tablo BOŞKEN yazılır: sonradan sildiğiniz satır yeniden çalıştırınca geri gelmez.
insert into public.roles (code, name_tr, name_en, sort)
select v.code, v.name_tr, v.name_en, v.sort
  from (values ('clinic_admin', 'Klinik yöneticisi', 'Clinic administrator', 1),
               ('veterinarian', 'Veteriner',         'Veterinarian',         2),
               ('technician',   'Teknisyen',         'Technician',           3),
               ('researcher',   'Araştırmacı',       'Researcher',           4)) as v (code, name_tr, name_en, sort)
 where not exists (select 1 from public.roles);

insert into public.role_permissions (role, permission)
select v.role, unnest(v.permissions)
  from (values ('clinic_admin', array['patient.write', 'record.delete', 'session.start', 'aipro.start', 'analysis.run', 'simulation.run', 'team.manage']),
               ('veterinarian', array['patient.write', 'record.delete', 'session.start', 'aipro.start', 'analysis.run', 'simulation.run']),
               ('technician',   array['session.start']),
               ('researcher',   array['patient.write', 'session.start', 'aipro.start', 'analysis.run', 'simulation.run'])) as v (role, permissions)
  join public.roles r on r.code = v.role
 where not exists (select 1 from public.role_permissions);

insert into public.module_lock_settings (only_row) values (true) on conflict (only_row) do nothing;

-- ── KARAR (dışarıdan çağrılamaz) ─────────────────────────────────────────────

-- Kliniğin durumu, her modül için bir satır.
--   state: open (açık) | expired (süresi + ek süre bitti) | closed (biz kapattık; until = kapanış günü) | none (alınmamış)
create or replace function public._clinic_access(p_clinic uuid)
returns table (code text, sort integer, open_to_all boolean, state text, until date, parts text[])
language sql
stable
security definer
set search_path = public
as $$
  select m.code, m.sort, m.open_to_all,
         case
           when m.open_to_all then 'open'
           when cm.module is null then 'none'
           when cm.state = 'closed' then 'closed'
           when cm.until + s.grace_days < current_date then 'expired'
           else 'open'
         end,
         case when m.open_to_all then null when cm.state = 'closed' then cm.closed_on else cm.until end,
         cm.parts
    from public.modules m
    cross join public.module_lock_settings s
    left join public.clinic_modules cm on cm.clinic_id = p_clinic and cm.module = m.code;
$$;

-- TEK MODÜL KARARI: kliniğin aldığı ∩ kişiye verilen. Ek durum: not_given (klinikte var, bu kişiye verilmemiş).
--   parts: açık analizler; null = hepsi (ya da modülün parçası yok). Açık olmayan modülde parçalı pakette {}.
create or replace function public._member_access(p_user uuid)
returns table (code text, sort integer, state text, until date, parts text[])
language sql
stable
security definer
set search_path = public
as $$
  select d.code, d.sort, d.state, d.until,
         case
           when not exists (select 1 from public.module_parts p where p.module = d.code) then null
           when d.state <> 'open' then '{}'::text[]
           when d.clinic_parts is null and d.user_parts is null then null
           else array(select p.code from public.module_parts p
                       where p.module = d.code
                         and (d.clinic_parts is null or p.code = any (d.clinic_parts))
                         and (d.user_parts is null or p.code = any (d.user_parts))
                       order by p.sort)
         end
    from (
      select a.code, a.sort,
             case
               when a.open_to_all then 'open'
               when b.user_id is null then 'none'
               when not c.active then 'closed'
               when a.state <> 'open' then a.state
               when b.modules is null or a.code = any (b.modules) then 'open'
               else 'not_given'
             end as state,
             case when c.active then a.until end as until,
             a.parts as clinic_parts, b.parts as user_parts
        from (select 1) one
        left join public.clinic_members b on b.user_id = p_user
        left join public.clinics c on c.id = b.clinic_id
        cross join lateral public._clinic_access(b.clinic_id) a
    ) d;
$$;

-- Kişinin izinleri (klinik kapalı olsa da): istisna varsa o, yoksa rolü.
create or replace function public._member_permissions(p_user uuid)
returns setof text
language sql
stable
security definer
set search_path = public
as $$
  select p.code
    from public.clinic_members b
    cross join public.permissions p
    left join public.role_permissions rp on rp.role = b.role and rp.permission = p.code
    left join public.member_permissions mp on mp.user_id = b.user_id and mp.permission = p.code
   where b.user_id = p_user and coalesce(mp.allowed, rp.permission is not null);
$$;

-- TEK İZİN KARARI: kliniği etkin olan kişinin bu izni var mı?
create or replace function public._may(p_user uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.clinic_members b join public.clinics c on c.id = b.clinic_id where b.user_id = p_user and c.active)
     and p_permission in (select public._member_permissions(p_user));
$$;

-- Kişiye özel izin istisnaları: {"izin": true | false}.
create or replace function public._member_exceptions(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(x.permission, x.allowed), '{}'::jsonb) from public.member_permissions x where x.user_id = p_user;
$$;

-- Ekranda görünecek ad (kişinin kendi yazdığı); yazmamışsa null.
create or replace function public._member_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select nullif(left(btrim(u.raw_user_meta_data ->> 'full_name'), 120), '') from auth.users u where u.id = p_user;
$$;

-- Kliniği yönetebilen kişiler (rolüyle ya da istisnayla).
create or replace function public._clinic_managers(p_clinic uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select b.user_id from public.clinic_members b
   where b.clinic_id = p_clinic and 'team.manage' in (select public._member_permissions(b.user_id));
$$;

-- Bu kişi kliniğin TEK yöneticisi mi?
create or replace function public._only_manager(p_clinic uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select array(select public._clinic_managers(p_clinic)) = array[p_user];
$$;

-- Modül, parça, rol ve izin adları; iznin yanında onu bugün taşıyan roller.
create or replace function public._catalog()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'modules',     (select jsonb_agg(jsonb_build_object('code', m.code, 'tr', m.name_tr, 'en', m.name_en, 'sort', m.sort, 'open_to_all', m.open_to_all) order by m.sort)
                      from public.modules m),
    'parts',       (select jsonb_agg(jsonb_build_object('code', p.code, 'module', p.module, 'tr', p.name_tr, 'en', p.name_en) order by p.sort) from public.module_parts p),
    'roles',       (select jsonb_agg(jsonb_build_object('code', r.code, 'tr', r.name_tr, 'en', r.name_en) order by r.sort) from public.roles r),
    'permissions', (select jsonb_agg(jsonb_build_object('code', p.code, 'tr', p.name_tr, 'en', p.name_en,
                             'roles', array(select r.code from public.role_permissions rp join public.roles r on r.code = rp.role
                                             where rp.permission = p.code order by r.sort)) order by p.sort) from public.permissions p));
$$;

-- ── PROGRAMIN OKUDUĞU ────────────────────────────────────────────────────────

-- Çağıranın kendi hakkı. Belirteçsiz çağrıya ve hesabı silinmiş kişinin süresi dolmamış belirtecine null döner (bilgisayarlar silinen kişinin
-- hakkını yeniden kaydetmesin).
create or replace function public.my_access()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'v',                 1,
    'lock',              s.lock_on,
    'grace_days',        s.grace_days,
    'user_id',           me.id,
    'is_platform_admin', exists (select 1 from public.platform_admins a where a.user_id = me.id),
    'clinic',            case when c.id is not null then jsonb_build_object('id', c.id, 'name', c.name, 'active', c.active) end,
    'role',              b.role,
    'role_name',         case when r.code is not null then jsonb_build_object('tr', r.name_tr, 'en', r.name_en) end,
    'permissions',       coalesce((select jsonb_agg(p.code order by p.sort) from public.permissions p where public._may(me.id, p.code)), '[]'::jsonb),
    'clinic_modules',    coalesce((select jsonb_agg(a.code order by a.sort) from public._clinic_access(c.id) a
                                    where c.id is not null and a.state = 'open' and (c.active or a.open_to_all)), '[]'::jsonb),
    'user_modules',      to_jsonb(b.modules),
    'enabled_modules',   (select jsonb_agg(d.code order by d.sort) from public._member_access(me.id) d where d.state = 'open' or not s.lock_on),
    'clinic_parts',      (select jsonb_object_agg(a.code, to_jsonb(a.parts)) from public._clinic_access(c.id) a where a.parts is not null),
    'user_parts',        to_jsonb(b.parts),
    'modules',           (select jsonb_agg(jsonb_build_object(
                                   'code',  d.code,
                                   'state', case when s.lock_on then d.state else 'open' end,
                                   'until', case when s.lock_on then d.until end,
                                   'parts', case when s.lock_on then to_jsonb(d.parts) end) order by d.sort)
                            from public._member_access(me.id) d),
    'catalog',           public._catalog())
    from (select auth.uid() as id) me
    cross join public.module_lock_settings s
    left join public.clinic_members b on b.user_id = me.id
    left join public.clinics c on c.id = b.clinic_id
    left join public.roles r on r.code = b.role
   where me.id is not null and exists (select 1 from auth.users u where u.id = me.id);
$$;

-- ── YÖNETİMİN ORTAK PARÇALARI (dışarıdan çağrılamaz) ─────────────────────────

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

-- Yapılan iş: değişiklik varsa kaydeder. Yanıt {"ok": true, "changed": …}.
create or replace function public._done(p_action text, p_clinic uuid, p_user uuid, p_subject text, p_before jsonb, p_after jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_before is distinct from p_after then
    insert into public.module_grant_log (actor, action, clinic_id, user_id, subject, before, after)
    values (auth.uid(), p_action, p_clinic, p_user, p_subject, p_before, p_after);
  end if;
  return jsonb_build_object('ok', true, 'changed', p_before is distinct from p_after);
end;
$$;

-- Ret: kaydeder. İstenen değer yalnız doğrulanmış kodlardan oluşuyorsa yazılır (serbest metin, e-posta kayda girmesin).
-- Bir kişinin bir saatte 200'den sonraki retleri yazılmaz (kaydı dolduramasın); istek yine reddedilir. Değişiklikler her zaman yazılır.
create or replace function public._refuse(p_action text, p_code text, p_clinic uuid, p_user uuid, p_subject text, p_before jsonb, p_after jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_checked boolean := p_code in ('self_change', 'not_found', 'last_admin', 'not_in_clinic_license');
begin
  if (select count(*) from (select from public.module_grant_log l
                             where l.actor = auth.uid() and l.code is not null and l.at > now() - interval '1 hour' limit 200) x) < 200 then
    insert into public.module_grant_log (actor, action, code, clinic_id, user_id, subject, before, after)
    values (auth.uid(), p_action, p_code, p_clinic, p_user, case when v_checked then p_subject end,
            case when v_checked then p_before end, case when v_checked then p_after end);
  end if;
  return jsonb_build_object('ok', false, 'code', p_code);
end;
$$;

-- Bu klinikte artık geçerli olmayan çağrılar silinir ve kayda geçer: çağıranı kliniği yönetemeyenler; klinikte kimse kalmadıysa yönetici
-- çağrısı olmayan hepsi. Bizim yazdığımız (invited_by boş) çağrı, klinikte biri varken hep kalır: `is not null` bu yüzden yazılı, yöneticisi
-- olmayan klinikte `null not in (boş küme)` doğru çıkardı.
create or replace function public._drop_lost_invites(p_clinic uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  i record;
begin
  for i in
    delete from public.clinic_invites x
     where x.clinic_id = p_clinic
       and (x.invited_by is not null and x.invited_by not in (select public._clinic_managers(p_clinic))
            or not exists (select 1 from public.clinic_members m where m.clinic_id = p_clinic)
               and not exists (select 1 from public.role_permissions rp where rp.role = x.role and rp.permission = 'team.manage'))
    returning x.id, x.role
  loop
    perform public._done('invite_cancel', p_clinic, null, i.id::text, jsonb_build_object('role', i.role), null);
  end loop;
end;
$$;

-- Üyelik nasıl biterse bitsin (çıkarma, başka kliniğe geçme, hesap silme) ya da rol değişirse.
create or replace function public._member_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public._drop_lost_invites(old.clinic_id);
  return null;
end;
$$;
drop trigger if exists clinic_members_invites on public.clinic_members;
create trigger clinic_members_invites after delete or update of role, clinic_id on public.clinic_members
  for each row execute function public._member_changed();

-- Hesap silinince o e-postaya yazılmış çağrılar da silinir. auth.users'ın sahibi biz değiliz: tetik `drop trigger` ile değil `or replace` ile yenilenir.
create or replace function public._account_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  i record;
begin
  for i in delete from public.clinic_invites x where x.email = lower(old.email collate "C") returning x.id, x.clinic_id, x.role loop
    perform public._done('invite_cancel', i.clinic_id, null, i.id::text, jsonb_build_object('role', i.role), null);
  end loop;
  return null;
end;
$$;
create or replace trigger account_deleted_invites after delete on auth.users
  for each row execute function public._account_deleted();

-- Süresi geçen çağrılar (e-posta içerir) saklanmaz. O sırada başka işlemin tuttuğu satır atlanır: kilitlenme olmaz, sonraki çağrıda silinir.
create or replace function public._drop_expired_invites()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.clinic_invites i
   where i.id in (select x.id from public.clinic_invites x where x.expires_at <= now() for update skip locked);
$$;

-- Yazılan e-posta → saklanan biçim; geçersizse null. Türkçe klavyenin `İ`'si (ve küçültülmüş hâli i + U+0307) düzeltilir, başka ASCII dışı
-- harf kabul edilmez.
create or replace function public._email_key(p_email text)
returns text
language sql
immutable
set search_path = public
as $$
  select case when length(k.v) <= 254 and k.v ~ '^[!-?A-~]+@[!-?A-~]+\.[!-?A-~]+$' then k.v end
    from (select lower(replace(replace(btrim(p_email), 'İ', 'i'), 'i' || chr(775), 'i') collate "C") as v) k;
$$;

-- Bu e-postanın doğrulanmış hesabı.
create or replace function public._account_of(p_email_key text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select u.id from auth.users u
   where lower(u.email collate "C") = p_email_key and u.email_confirmed_at is not null and u.deleted_at is null
   order by u.created_at limit 1;
$$;

-- Kişi bir kliniğe girebilir mi? null = girebilir. Kişiyi işlem bitene dek kilitler (aynı anda iki yere eklenemez).
create or replace function public._join_block(p_user uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  return case
    when exists (select 1 from public.platform_admins a where a.user_id = p_user) then 'platform_admin_cannot_join'
    when exists (select 1 from public.clinic_members m where m.user_id = p_user) then 'already_member'
  end;
end;
$$;

-- Elle yazılan satır için de geçerli: platform yöneticisi üye olamaz, üye platform yöneticisi olamaz.
create or replace function public._membership_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public._join_block(new.user_id) = (case when tg_table_name = 'platform_admins' then 'already_member' else 'platform_admin_cannot_join' end) then
    raise exception 'Bir hesap hem kliniğe üye hem platform yöneticisi olamaz.';
  end if;
  return new;
end;
$$;
drop trigger if exists clinic_members_guard on public.clinic_members;
create trigger clinic_members_guard before insert or update of user_id on public.clinic_members
  for each row execute function public._membership_guard();
drop trigger if exists platform_admins_guard on public.platform_admins;
create trigger platform_admins_guard before insert or update of user_id on public.platform_admins
  for each row execute function public._membership_guard();

-- Çağıran biz miyiz? null = evet.
create or replace function public._platform_block()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null then 'not_signed_in'
    when not exists (select 1 from public.platform_admins a where a.user_id = auth.uid()) then 'not_allowed'
  end;
$$;

-- YÖNETİM KAPISI. p_as = 'team': çağıranın KENDİ kliniği, `team.manage` izniyle · 'platform': p_clinic, yalnız biz.
-- Klinik satırını kilitler; yetki kilitten SONRA okunur (önce gelen istek çağıranı düşürmüş olabilir).
create or replace function public._enter(p_as text, p_clinic uuid, out o_clinic uuid, out o_code text)
language plpgsql
security definer
set search_path = public
as $$
begin
  o_clinic := p_clinic;
  if auth.uid() is null then
    o_code := 'not_signed_in';
    return;
  end if;
  if p_as = 'team' then
    select m.clinic_id into o_clinic from public.clinic_members m where m.user_id = auth.uid();
  else
    o_code := public._platform_block();
    if o_code is not null then
      return;
    end if;
  end if;
  perform 1 from public.clinics c where c.id = o_clinic for no key update;
  if p_as = 'team' then
    if not public._may(auth.uid(), 'team.manage')
       or not exists (select 1 from public.clinic_members m where m.user_id = auth.uid() and m.clinic_id = o_clinic) then
      o_code := 'not_allowed';
    end if;
  elsif not exists (select 1 from public.clinics c where c.id = o_clinic) then
    o_code := 'not_found';
  end if;
end;
$$;

-- ── EKİP İŞLEMLERİ (dışarıdan çağrılamaz; team_* ve admin_team_* aynı gövdeyi kullanır) ───────────────

create or replace function public._team_get(p_as text, p_clinic uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g record;
begin
  select * into g from public._enter(p_as, p_clinic);
  if g.o_code is not null then
    return public._refuse('team_get', g.o_code, g.o_clinic, null, null, null, null);
  end if;
  perform public._drop_expired_invites();
  return (
    select jsonb_build_object(
      'ok',      true,
      'clinic',  jsonb_build_object('id', c.id, 'name', c.name, 'active', c.active),
      'modules', (select jsonb_agg(jsonb_build_object('code', a.code, 'state', a.state, 'until', a.until) order by a.sort)
                    from public._clinic_access(c.id) a where a.state <> 'none'),
      'parts',   coalesce((select jsonb_agg(p.code order by p.sort) from public._clinic_access(c.id) a join public.module_parts p on p.module = a.code
                            where a.state = 'open' and (a.parts is null or p.code = any (a.parts))), '[]'::jsonb),
      'members', coalesce((select jsonb_agg(jsonb_build_object(
                                    'user_id', m.user_id, 'email', u.email, 'name', public._member_name(m.user_id), 'role', m.role,
                                    'modules', to_jsonb(m.modules), 'parts', to_jsonb(m.parts), 'is_me', m.user_id = auth.uid(),
                                    'exceptions', public._member_exceptions(m.user_id))
                                  order by r.sort, u.email)
                             from public.clinic_members m join auth.users u on u.id = m.user_id join public.roles r on r.code = m.role
                            where m.clinic_id = c.id), '[]'::jsonb),
      'invites', coalesce((select jsonb_agg(jsonb_build_object(
                                    'id', i.id, 'email', i.email, 'role', i.role, 'expires', i.expires_at,
                                    'invited_by', coalesce(public._member_name(a.id), a.email)) order by i.email)     -- null = biz çağırdık
                             from public.clinic_invites i left join auth.users a on a.id = i.invited_by
                            where i.clinic_id = c.id and i.expires_at > now()), '[]'::jsonb),
      'roles',   public._catalog() -> 'roles')
      from public.clinics c where c.id = g.o_clinic);
end;
$$;

-- Çalışan çağırır; yinelenirse rolü, süreyi ve çağıranı tazeler. Klinikte en çok 50 bekleyen çağrı olur (tek hesap tabloyu dolduramasın).
-- Yanıt e-postanın kayıtlı ya da başka klinikte olup olmadığını SÖYLEMEZ.
create or replace function public._team_invite(p_as text, p_clinic uuid, p_email text, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g       record;
  v_email text := public._email_key(p_email);
  v_code  text;
  v_old   text;
  v_id    uuid;
begin
  select * into g from public._enter(p_as, p_clinic);
  v_code := case
    when g.o_code is not null then g.o_code
    when v_email is null then 'invalid_value'
    when not exists (select 1 from public.roles r where r.code = p_role) then 'unknown_role'
    when exists (select 1 from public.clinic_members m join auth.users u on u.id = m.user_id
                  where m.clinic_id = g.o_clinic and lower(u.email collate "C") = v_email) then 'already_member'
    when (select count(*) from public.clinic_invites i where i.clinic_id = g.o_clinic and i.email <> v_email and i.expires_at > now()) >= 50 then 'too_many_invites'
  end;
  if v_code is not null then
    return public._refuse('invite', v_code, g.o_clinic, null, null, null, null);
  end if;
  select i.role into v_old from public.clinic_invites i where i.clinic_id = g.o_clinic and i.email = v_email;
  insert into public.clinic_invites as i (clinic_id, email, role, invited_by)
  values (g.o_clinic, v_email, p_role, case when p_as = 'team' then auth.uid() end)
  on conflict (clinic_id, email) do update set role = excluded.role, invited_by = excluded.invited_by, expires_at = excluded.expires_at
  returning i.id into v_id;
  perform public._drop_expired_invites();
  return public._done('invite', g.o_clinic, null, v_id::text, case when v_old is not null then jsonb_build_object('role', v_old) end,
                      jsonb_build_object('role', p_role)) || jsonb_build_object('invite', v_id);
end;
$$;

create or replace function public._team_invite_cancel(p_as text, p_clinic uuid, p_invite uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g      record;
  v_role text;
begin
  select * into g from public._enter(p_as, p_clinic);
  if g.o_code is null then
    delete from public.clinic_invites i where i.id = p_invite and i.clinic_id = g.o_clinic returning i.role into v_role;
  end if;
  if v_role is null then
    return public._refuse('invite_cancel', coalesce(g.o_code, 'not_found'), g.o_clinic, null, p_invite::text, null, null);
  end if;
  return public._done('invite_cancel', g.o_clinic, null, p_invite::text, jsonb_build_object('role', v_role), null);
end;
$$;

create or replace function public._team_set_role(p_as text, p_clinic uuid, p_user uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g      record;
  v_old  text;
  v_code text;
begin
  select * into g from public._enter(p_as, p_clinic);
  select m.role into v_old from public.clinic_members m where m.clinic_id = g.o_clinic and m.user_id = p_user;
  v_code := case
    when g.o_code is not null then g.o_code
    when not exists (select 1 from public.roles r where r.code = p_role) then 'unknown_role'
    when p_user = auth.uid() then 'self_change'
    when v_old is null then 'not_found'
    when public._only_manager(g.o_clinic, p_user)
         and not coalesce((select x.allowed from public.member_permissions x where x.user_id = p_user and x.permission = 'team.manage'),
                          exists (select 1 from public.role_permissions rp where rp.role = p_role and rp.permission = 'team.manage')) then 'last_admin'
  end;
  if v_code is not null then
    return public._refuse('set_role', v_code, g.o_clinic, p_user, null, jsonb_build_object('role', v_old), jsonb_build_object('role', p_role));
  end if;
  update public.clinic_members m set role = p_role where m.user_id = p_user;
  return public._done('set_role', g.o_clinic, p_user, null, jsonb_build_object('role', v_old), jsonb_build_object('role', p_role));
end;
$$;

-- p_modules: null = kliniğin tamamı, {} = hiçbiri. Yeni verilen modül klinikte AÇIK olmalı; süresi biten ama zaten verilmiş olan listede
-- kalabilir (hak vermez; klinik yenileyince geri gelir).
create or replace function public._team_set_modules(p_as text, p_clinic uuid, p_user uuid, p_modules text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g      record;
  m_old  record;
  v_new  text[] := case when p_modules is not null then array(select m.code from public.modules m where m.code = any (p_modules) order by m.sort) end;
  v_code text;
begin
  select * into g from public._enter(p_as, p_clinic);
  select m.user_id, m.modules into m_old from public.clinic_members m where m.clinic_id = g.o_clinic and m.user_id = p_user;
  v_code := case
    when g.o_code is not null then g.o_code
    when exists (select 1 from unnest(p_modules) x where not exists (select 1 from public.modules m where m.code = x)) then 'unknown_module'
    when p_user = auth.uid() then 'self_change'
    when m_old.user_id is null then 'not_found'
    when exists (select 1 from public._clinic_access(g.o_clinic) a
                  where a.code = any (v_new) and a.state <> 'open' and not coalesce(a.code = any (m_old.modules), false)) then 'not_in_clinic_license'
  end;
  if v_code is not null then
    return public._refuse('set_modules', v_code, g.o_clinic, p_user, null, jsonb_build_object('modules', m_old.modules), jsonb_build_object('modules', v_new));
  end if;
  update public.clinic_members m set modules = v_new where m.user_id = p_user;
  return public._done('set_modules', g.o_clinic, p_user, null, jsonb_build_object('modules', m_old.modules), jsonb_build_object('modules', v_new));
end;
$$;

-- p_parts: bütün paketler için TEK liste. null = kliniğinki, {} = hiçbiri. Yeni verilen analiz klinikte açık olmalı.
create or replace function public._team_set_parts(p_as text, p_clinic uuid, p_user uuid, p_parts text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g      record;
  m_old  record;
  v_new  text[] := case when p_parts is not null then array(select p.code from public.module_parts p where p.code = any (p_parts) order by p.sort) end;
  v_code text;
begin
  select * into g from public._enter(p_as, p_clinic);
  select m.user_id, m.parts into m_old from public.clinic_members m where m.clinic_id = g.o_clinic and m.user_id = p_user;
  v_code := case
    when g.o_code is not null then g.o_code
    when exists (select 1 from unnest(p_parts) x where not exists (select 1 from public.module_parts p where p.code = x)) then 'unknown_part'
    when p_user = auth.uid() then 'self_change'
    when m_old.user_id is null then 'not_found'
    when exists (select 1 from public.module_parts p join public._clinic_access(g.o_clinic) a on a.code = p.module
                  where p.code = any (v_new) and not (a.state = 'open' and (a.parts is null or p.code = any (a.parts)))
                    and not coalesce(p.code = any (m_old.parts), false)) then 'not_in_clinic_license'
  end;
  if v_code is not null then
    return public._refuse('set_parts', v_code, g.o_clinic, p_user, null, jsonb_build_object('parts', m_old.parts), jsonb_build_object('parts', v_new));
  end if;
  update public.clinic_members m set parts = v_new where m.user_id = p_user;
  return public._done('set_parts', g.o_clinic, p_user, null, jsonb_build_object('parts', m_old.parts), jsonb_build_object('parts', v_new));
end;
$$;

create or replace function public._team_remove(p_as text, p_clinic uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g      record;
  v_old  jsonb;
  v_code text;
begin
  select * into g from public._enter(p_as, p_clinic);
  select jsonb_build_object('role', m.role, 'modules', m.modules, 'parts', m.parts, 'exceptions', public._member_exceptions(m.user_id)) into v_old
    from public.clinic_members m where m.clinic_id = g.o_clinic and m.user_id = p_user;
  v_code := case
    when g.o_code is not null then g.o_code
    when p_user = auth.uid() then 'self_change'
    when v_old is null then 'not_found'
    when public._only_manager(g.o_clinic, p_user) then 'last_admin'
  end;
  if v_code is not null then
    return public._refuse('remove', v_code, g.o_clinic, p_user, null, v_old, null);
  end if;
  delete from public.clinic_members m where m.user_id = p_user;
  return public._done('remove', g.o_clinic, p_user, null, v_old, null);
end;
$$;

-- ── KLİNİK YÖNETİCİSİ («Ekibim») ─────────────────────────────────────────────

create or replace function public.team_get()
returns jsonb language sql security definer set search_path = public
as $$ select public._team_get('team', null) $$;

create or replace function public.team_invite(p_email text, p_role text)
returns jsonb language sql security definer set search_path = public
as $$ select public._team_invite('team', null, p_email, p_role) $$;

create or replace function public.team_invite_cancel(p_invite uuid)
returns jsonb language sql security definer set search_path = public
as $$ select public._team_invite_cancel('team', null, p_invite) $$;

create or replace function public.team_set_role(p_user uuid, p_role text)
returns jsonb language sql security definer set search_path = public
as $$ select public._team_set_role('team', null, p_user, p_role) $$;

create or replace function public.team_set_modules(p_user uuid, p_modules text[])
returns jsonb language sql security definer set search_path = public
as $$ select public._team_set_modules('team', null, p_user, p_modules) $$;

create or replace function public.team_set_parts(p_user uuid, p_parts text[])
returns jsonb language sql security definer set search_path = public
as $$ select public._team_set_parts('team', null, p_user, p_parts) $$;

create or replace function public.team_remove(p_user uuid)
returns jsonb language sql security definer set search_path = public
as $$ select public._team_remove('team', null, p_user) $$;

-- ── ÇAĞRILAN KİŞİ ────────────────────────────────────────────────────────────

-- Kliniğinde tek başına olan kişinin kliniği (bir kişilik klinik); yoksa null. Çağrı kabul ederken oradan ayrılabilir.
create or replace function public._solo_clinic(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select b.clinic_id from public.clinic_members b
   where b.user_id = p_user and not exists (select 1 from public.clinic_members o where o.clinic_id = b.clinic_id and o.user_id <> p_user);
$$;

-- Doğrulanmış e-postama gelen, süresi geçmemiş çağrılar. `leaves`: kabul edince ayrılacağım bir kişilik klinik (yoksa null).
create or replace function public.my_invites()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null then jsonb_build_object('ok', false, 'code', 'not_signed_in') else jsonb_build_object('ok', true, 'invites',
    coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'clinic', c.name, 'role', i.role, 'role_name', jsonb_build_object('tr', r.name_tr, 'en', r.name_en),
                                                  'expires', i.expires_at, 'leaves', (select o.name from public.clinics o where o.id = public._solo_clinic(u.id)))
                               order by c.name, i.id)
                from auth.users u
                join public.clinic_invites i on i.email = lower(u.email collate "C") and i.expires_at > now()
                join public.clinics c on c.id = i.clinic_id and c.active
                join public.roles r on r.code = i.role
               where u.id = auth.uid() and u.email_confirmed_at is not null), '[]'::jsonb)) end;
$$;

-- Kabul: başka çalışanı olan bir klinikteyse `already_member`; bir kişilik kliniğindeyse oradan ayrılıp yenisine geçer (eski klinik ve
-- aldıkları kalır, çağrıları silinir). Çağıranı artık yönetemeyen çağrı `invite_expired`. Klinik satırları numara sırasıyla kilitlenir, durum
-- kilitten SONRA okunur.
create or replace function public.invite_answer(p_invite uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clinic uuid := (select i.clinic_id from public.clinic_invites i where i.id = p_invite);
  v_before jsonb;
  v        record;
  v_code   text;
begin
  perform 1 from public.clinics c
    where c.id = v_clinic or c.id = (select m.clinic_id from public.clinic_members m where m.user_id = auth.uid())
    order by c.id for no key update;
  select i.role, i.expires_at, i.invited_by into v
    from public.clinic_invites i
    join public.clinics c on c.id = i.clinic_id and c.active
    join auth.users u on u.id = auth.uid() and u.email_confirmed_at is not null and lower(u.email collate "C") = i.email
   where i.id = p_invite;
  v_code := case
    when auth.uid() is null then 'not_signed_in'
    when v.role is null then 'not_found'
    when p_accept is null then 'invalid_value'
    when v.expires_at <= now() or v.invited_by is not null and v.invited_by not in (select public._clinic_managers(v_clinic)) then 'invite_expired'
    when p_accept then public._join_block(auth.uid())
  end;
  if v_code = 'already_member' and public._solo_clinic(auth.uid()) <> v_clinic then
    v_code := null;
  end if;
  if v_code is not null then
    return public._refuse('invite_answer', v_code, case when v.role is not null then v_clinic end, auth.uid(), p_invite::text, null, null);
  end if;
  delete from public.clinic_invites i where i.id = p_invite;
  if p_accept then
    select jsonb_build_object('clinic', m.clinic_id, 'role', m.role, 'modules', m.modules, 'parts', m.parts, 'exceptions', public._member_exceptions(m.user_id))
      into v_before from public.clinic_members m where m.user_id = auth.uid();
    delete from public.clinic_members m where m.user_id = auth.uid();
    insert into public.clinic_members (user_id, clinic_id, role) values (auth.uid(), v_clinic, v.role);
    return public._done('invite_accept', v_clinic, auth.uid(), p_invite::text, v_before, jsonb_build_object('clinic', v_clinic, 'role', v.role));
  end if;
  return public._done('invite_reject', v_clinic, auth.uid(), p_invite::text, jsonb_build_object('role', v.role), null);
end;
$$;

-- ── BİZ ──────────────────────────────────────────────────────────────────────

create or replace function public.admin_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := public._platform_block();
begin
  if v_code is not null then
    return public._refuse('overview', v_code, null, null, null, null, null);
  end if;
  return (
    select jsonb_build_object(
      'ok',               true,
      'lock',             s.lock_on,
      'grace_days',       s.grace_days,
      'catalog',          public._catalog(),
      'role_permissions', (select jsonb_object_agg(r.code, array(select rp.permission from public.role_permissions rp join public.permissions p on p.code = rp.permission
                                                                  where rp.role = r.code order by p.sort)) from public.roles r),
      'clinics',          coalesce((select jsonb_agg(jsonb_build_object(
                                             'id', c.id, 'name', c.name, 'active', c.active, 'created_at', c.created_at,
                                             'members', (select count(*) from public.clinic_members m where m.clinic_id = c.id),
                                             'admins',  coalesce((select jsonb_agg(u.email order by u.email) from auth.users u where u.id in (select public._clinic_managers(c.id))), '[]'::jsonb),
                                             'invites', (select count(*) from public.clinic_invites i where i.clinic_id = c.id and i.expires_at > now()),
                                             'modules', (select jsonb_agg(jsonb_build_object('code', a.code, 'state', a.state, 'until', a.until, 'parts', to_jsonb(a.parts)) order by a.sort)
                                                           from public._clinic_access(c.id) a))
                                           order by lower(c.name), c.id) from public.clinics c), '[]'::jsonb))
      from public.module_lock_settings s);
end;
$$;

-- Yöneticinin doğrulanmış hesabı varsa hemen üye olur ("added"), yoksa çağrı bekler ("invited", 14 gün).
create or replace function public.admin_clinic_create(p_name text, p_admin_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name   text := btrim(p_name);
  v_email  text := public._email_key(p_admin_email);
  v_user   uuid := public._account_of(v_email);
  v_role   text;
  v_clinic uuid;
  v_code   text := public._platform_block();
begin
  -- Yönetici rolü = ekip yönetebilen ilk rol.
  select r.code into v_role from public.roles r join public.role_permissions rp on rp.role = r.code and rp.permission = 'team.manage' order by r.sort limit 1;
  v_code := case
    when v_code is not null then v_code
    when coalesce(length(v_name), 0) not between 1 and 120 or v_email is null then 'invalid_value'
    when v_role is null then 'unknown_role'
    when v_user is not null then public._join_block(v_user)
  end;
  if v_code is not null then
    return public._refuse('clinic_create', v_code, null, v_user, null, null, null);
  end if;
  insert into public.clinics (name) values (v_name) returning id into v_clinic;
  if v_user is not null then
    insert into public.clinic_members (user_id, clinic_id, role) values (v_user, v_clinic, v_role);
  else
    insert into public.clinic_invites (clinic_id, email, role) values (v_clinic, v_email, v_role);
  end if;
  return public._done('clinic_create', v_clinic, v_user, null, null, jsonb_build_object('active', true, 'admin', case when v_user is null then 'invited' else 'added' end))
         || jsonb_build_object('clinic', v_clinic, 'admin', case when v_user is null then 'invited' else 'added' end);
end;
$$;

create or replace function public.admin_clinic_rename(p_clinic uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g         record;
  v_changed boolean;
begin
  select * into g from public._enter('platform', p_clinic);
  if g.o_code is not null or coalesce(length(btrim(p_name)), 0) not between 1 and 120 then
    return public._refuse('clinic_rename', coalesce(g.o_code, 'invalid_value'), p_clinic, null, null, null, null);
  end if;
  update public.clinics c set name = btrim(p_name) where c.id = p_clinic and c.name <> btrim(p_name);
  v_changed := found;
  -- Ad kayda yazılmaz (bir kişilik klinikte kişinin adı olabilir); yalnız değiştiği yazılır.
  return public._done('clinic_rename', p_clinic, null, null, null, case when v_changed then jsonb_build_object('renamed', true) end);
end;
$$;

create or replace function public.admin_clinic_set_active(p_clinic uuid, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g     record;
  v_old boolean;
begin
  select * into g from public._enter('platform', p_clinic);
  if g.o_code is not null or p_active is null then
    return public._refuse('clinic_active', coalesce(g.o_code, 'invalid_value'), p_clinic, null, null, null, null);
  end if;
  select c.active into v_old from public.clinics c where c.id = p_clinic;
  update public.clinics c set active = p_active where c.id = p_clinic;
  return public._done('clinic_active', p_clinic, null, null, jsonb_build_object('active', v_old), jsonb_build_object('active', p_active));
end;
$$;

-- Modülü yazar ve kaydeder (panel_module_* da bunu kullanır). Klinik satırı çağıranda kilitlidir.
create or replace function public._write_clinic_module(p_clinic uuid, p_module text, p_open boolean, p_until date, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
begin
  select jsonb_build_object('state', cm.state, 'until', cm.until) into v_old
    from public.clinic_modules cm where cm.clinic_id = p_clinic and cm.module = p_module;
  if p_open then
    insert into public.clinic_modules (clinic_id, module, until, note) values (p_clinic, p_module, p_until, p_note)
    on conflict (clinic_id, module) do update
      set state = 'open', until = excluded.until, closed_on = null, note = coalesce(excluded.note, clinic_modules.note), updated_at = now();
  else
    update public.clinic_modules cm set state = 'closed', closed_on = current_date, updated_at = now()
     where cm.clinic_id = p_clinic and cm.module = p_module and cm.state = 'open';
  end if;
  select jsonb_build_object('state', cm.state, 'until', cm.until) into v_new
    from public.clinic_modules cm where cm.clinic_id = p_clinic and cm.module = p_module;
  return public._done('clinic_module', p_clinic, null, p_module, v_old, v_new);
end;
$$;

-- p_until: son gün; null = süresiz. Kapatırken okunmaz.
create or replace function public.admin_set_clinic_module(p_clinic uuid, p_module text, p_open boolean, p_until date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g      record;
  v_code text;
begin
  select * into g from public._enter('platform', p_clinic);
  v_code := case
    when g.o_code is not null then g.o_code
    when not exists (select 1 from public.modules m where m.code = p_module and not m.open_to_all) then 'unknown_module'
    when p_open is null or (p_open and p_until < current_date) then 'invalid_value'
  end;
  if v_code is not null then
    return public._refuse('clinic_module', v_code, p_clinic, null, null, null, null);
  end if;
  return public._write_clinic_module(p_clinic, p_module, p_open, p_until, null);
end;
$$;

-- p_parts: null = paketin hepsi, {} = hiçbiri.
create or replace function public.admin_set_clinic_parts(p_clinic uuid, p_module text, p_parts text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g      record;
  cm_old record;
  v_new  text[] := case when p_parts is not null then array(select p.code from public.module_parts p where p.code = any (p_parts) order by p.sort) end;
  v_code text;
begin
  select * into g from public._enter('platform', p_clinic);
  select cm.module, cm.parts into cm_old from public.clinic_modules cm where cm.clinic_id = p_clinic and cm.module = p_module;
  v_code := case
    when g.o_code is not null then g.o_code
    when not exists (select 1 from public.modules m where m.code = p_module and not m.open_to_all) then 'unknown_module'
    when exists (select 1 from unnest(p_parts) x where not exists (select 1 from public.module_parts p where p.code = x and p.module = p_module)) then 'unknown_part'
    when cm_old.module is null then 'not_in_clinic_license'
  end;
  if v_code is not null then
    return public._refuse('clinic_parts', v_code, p_clinic, null, p_module, null, jsonb_build_object('parts', v_new));
  end if;
  update public.clinic_modules cm set parts = v_new, updated_at = now() where cm.clinic_id = p_clinic and cm.module = p_module;
  return public._done('clinic_parts', p_clinic, null, p_module, jsonb_build_object('parts', cm_old.parts), jsonb_build_object('parts', v_new));
end;
$$;

create or replace function public.admin_set_role_permission(p_role text, p_permission text, p_allowed boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old  boolean;
  v_code text := public._platform_block();
begin
  if v_code is null then
    -- Bütün klinikleri etkiler: süren ekip değişiklikleri biter, yenileri bekler (okuma beklemez).
    lock table public.clinics in exclusive mode;
  end if;
  v_old := exists (select 1 from public.role_permissions rp where rp.role = p_role and rp.permission = p_permission);
  v_code := case
    when v_code is not null then v_code
    when not exists (select 1 from public.roles r where r.code = p_role) then 'unknown_role'
    when not exists (select 1 from public.permissions p where p.code = p_permission) then 'unknown_permission'
    when p_allowed is null then 'invalid_value'
    -- Bu rol dışında yöneticisi olmayan klinik yöneticisiz kalırdı.
    when p_permission = 'team.manage' and not p_allowed and exists (
      select 1 from public.clinics c
       where exists (select public._clinic_managers(c.id))
         and not exists (select 1 from public.clinic_members m
                           left join public.member_permissions x on x.user_id = m.user_id and x.permission = 'team.manage'
                          where m.clinic_id = c.id and m.user_id in (select public._clinic_managers(c.id)) and (m.role <> p_role or x.allowed))) then 'last_admin'
  end;
  if v_code is not null then
    return public._refuse('role_permission', v_code, null, null, p_permission, jsonb_build_object('role', p_role, 'allowed', v_old),
                          jsonb_build_object('role', p_role, 'allowed', p_allowed));
  end if;
  if p_allowed then
    insert into public.role_permissions (role, permission) values (p_role, p_permission) on conflict do nothing;
  else
    delete from public.role_permissions rp where rp.role = p_role and rp.permission = p_permission;
    perform public._drop_lost_invites(x.clinic_id) from (select distinct i.clinic_id from public.clinic_invites i where i.invited_by is not null) x;
  end if;
  return public._done('role_permission', null, null, p_permission, jsonb_build_object('role', p_role, 'allowed', v_old),
                      jsonb_build_object('role', p_role, 'allowed', p_allowed));
end;
$$;

-- p_allowed: null = istisnayı kaldır (rolünki geçerli olur).
create or replace function public.admin_set_user_permission(p_user uuid, p_permission text, p_allowed boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g      record;
  v_role text;
  v_old  boolean;
  v_code text;
begin
  select * into g from public._enter('platform', (select m.clinic_id from public.clinic_members m where m.user_id = p_user));
  select m.role into v_role from public.clinic_members m where m.user_id = p_user and m.clinic_id = g.o_clinic;
  select x.allowed into v_old from public.member_permissions x where x.user_id = p_user and x.permission = p_permission;
  v_code := case
    when g.o_code is not null then g.o_code
    when v_role is null then 'not_found'
    when not exists (select 1 from public.permissions p where p.code = p_permission) then 'unknown_permission'
    when p_permission = 'team.manage' and public._only_manager(g.o_clinic, p_user)
         and not coalesce(p_allowed, exists (select 1 from public.role_permissions rp where rp.role = v_role and rp.permission = p_permission)) then 'last_admin'
  end;
  if v_code is not null then
    return public._refuse('user_permission', v_code, g.o_clinic, p_user, case when v_code = 'last_admin' then p_permission end,
                          jsonb_build_object('allowed', v_old), jsonb_build_object('allowed', p_allowed));
  end if;
  if p_allowed is null then
    delete from public.member_permissions x where x.user_id = p_user and x.permission = p_permission;
  else
    insert into public.member_permissions (user_id, permission, allowed) values (p_user, p_permission, p_allowed)
    on conflict (user_id, permission) do update set allowed = excluded.allowed;
  end if;
  perform public._drop_lost_invites(g.o_clinic);
  return public._done('user_permission', g.o_clinic, p_user, p_permission, jsonb_build_object('allowed', v_old), jsonb_build_object('allowed', p_allowed));
end;
$$;

-- Son değişiklikler ve retler, yeniden eskiye. p_before: önceki sayfanın `next` değeri. E-posta ve ad okurken eklenir, kayıtta durmaz.
create or replace function public.admin_log(p_limit integer default 50, p_before bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code  text := public._platform_block();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if v_code is not null then
    return public._refuse('log', v_code, null, null, null, null, null);
  end if;
  return (
    select jsonb_build_object(
      'ok',    true,
      'items', coalesce(jsonb_agg(jsonb_build_object(
                 'id', l.id, 'at', l.at, 'actor', l.actor, 'actor_email', a.email, 'action', l.action, 'ok', l.code is null, 'code', l.code,
                 'clinic_id', l.clinic_id, 'clinic', c.name, 'user_id', l.user_id, 'email', u.email, 'subject', l.subject,
                 'before', l.before, 'after', l.after) order by l.id desc), '[]'::jsonb),
      'next',  case when count(*) = v_limit then min(l.id) end)
      from (select * from public.module_grant_log x where p_before is null or x.id < p_before order by x.id desc limit v_limit) l
      left join auth.users a on a.id = l.actor
      left join auth.users u on u.id = l.user_id
      left join public.clinics c on c.id = l.clinic_id);
end;
$$;

create or replace function public.admin_team_get(p_clinic uuid)
returns jsonb language sql security definer set search_path = public
as $$ select public._team_get('platform', p_clinic) $$;

create or replace function public.admin_team_invite(p_clinic uuid, p_email text, p_role text)
returns jsonb language sql security definer set search_path = public
as $$ select public._team_invite('platform', p_clinic, p_email, p_role) $$;

create or replace function public.admin_team_invite_cancel(p_clinic uuid, p_invite uuid)
returns jsonb language sql security definer set search_path = public
as $$ select public._team_invite_cancel('platform', p_clinic, p_invite) $$;

create or replace function public.admin_team_set_role(p_clinic uuid, p_user uuid, p_role text)
returns jsonb language sql security definer set search_path = public
as $$ select public._team_set_role('platform', p_clinic, p_user, p_role) $$;

create or replace function public.admin_team_set_modules(p_clinic uuid, p_user uuid, p_modules text[])
returns jsonb language sql security definer set search_path = public
as $$ select public._team_set_modules('platform', p_clinic, p_user, p_modules) $$;

create or replace function public.admin_team_set_parts(p_clinic uuid, p_user uuid, p_parts text[])
returns jsonb language sql security definer set search_path = public
as $$ select public._team_set_parts('platform', p_clinic, p_user, p_parts) $$;

create or replace function public.admin_team_remove(p_clinic uuid, p_user uuid)
returns jsonb language sql security definer set search_path = public
as $$ select public._team_remove('platform', p_clinic, p_user) $$;

-- ── SQL EDITOR ───────────────────────────────────────────────────────────────
-- Klinik; adıyla, numarasıyla ya da yöneticisinin e-postasıyla yazılır. Tanınmayan her değer açık bir hata verir ve hiçbir şey yazılmaz.

create or replace function public._find_user(p_email text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := public._account_of(public._email_key(p_email));
begin
  if v_id is null then
    raise exception '"%" e-postasıyla açılmış, e-postası doğrulanmış hesap yok. Kişi önce programdan ya da siteden kayıt olmalı.', p_email;
  end if;
  return v_id;
end;
$$;

create or replace function public._find_clinic(p_clinic text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
begin
  select array_agg(c.id order by c.id) into v_ids from public.clinics c
   where c.id::text = lower(btrim(p_clinic))
      or lower(c.name) = lower(btrim(p_clinic))
      or public._account_of(public._email_key(p_clinic)) in (select public._clinic_managers(c.id));
  if v_ids is null then
    raise exception '"%" adında (ya da bu e-postanın yönettiği) klinik yok. Önce panel_clinic_create ile kurun.', p_clinic;
  end if;
  if cardinality(v_ids) > 1 then
    raise exception '"%" birden çok kliniğe uyuyor; klinik numarasını yazın: %', p_clinic, array_to_string(v_ids, ', ');
  end if;
  perform 1 from public.clinics c where c.id = v_ids[1] for no key update;
  return v_ids[1];
end;
$$;

-- 'hepsi' → satılan bütün modüller; değilse kısa ad ya da Türkçe ad.
create or replace function public._find_modules(p_module text)
returns text[]
language plpgsql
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
  v_user  uuid := public._find_user(p_admin_email);
  v_block text := public._join_block(v_user);
  v_role  text;
  v_id    uuid;
begin
  if coalesce(length(btrim(p_name)), 0) not between 1 and 120 then
    raise exception 'Klinik adı boş olamaz ve 120 harfi geçemez.';
  end if;
  if v_block = 'platform_admin_cannot_join' then
    raise exception '% platform yöneticisi: kliniğe üye olamaz. Klinik için ayrı bir hesap kullanın.', p_admin_email;
  end if;
  select c.id into v_id from public.clinics c join public.clinic_members m on m.clinic_id = c.id
   where c.name = btrim(p_name) and m.user_id = v_user and v_user in (select public._clinic_managers(c.id));
  if v_id is not null then
    return format('"%s" zaten kurulu (numarası %s), yöneticisi %s.', btrim(p_name), v_id, p_admin_email);
  end if;
  if v_block is not null then
    raise exception '% başka bir klinikte kayıtlı. Bir kişi tek klinikte çalışır; önce oradan çıkarılmalı.', p_admin_email;
  end if;
  select r.code into v_role from public.roles r join public.role_permissions rp on rp.role = r.code and rp.permission = 'team.manage' order by r.sort limit 1;
  if v_role is null then
    raise exception 'Hiçbir rolde ekip yönetme izni yok: role_permissions tablosuna bir satır yazın (team.manage).';
  end if;
  insert into public.clinics (name) values (btrim(p_name)) returning id into v_id;
  insert into public.clinic_members (user_id, clinic_id, role) values (v_user, v_id, v_role);
  perform public._done('clinic_create', v_id, v_user, null, null, jsonb_build_object('active', true, 'admin', 'added'));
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
  perform public._write_clinic_module(v_id, x, true, p_until, p_note) from unnest(v_codes) x;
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
  v_id   uuid := public._find_clinic(p_clinic);
  v_done text[];
begin
  select array_agg(x) into v_done from unnest(public._find_modules(p_module)) x
   where (public._write_clinic_module(v_id, x, false, null, null) ->> 'changed')::boolean;
  if v_done is null then
    raise exception 'Kapatılacak bir şey yok: "%" bu klinikte zaten açık değil.', p_module;
  end if;
  return format('Kapatıldı: %s · %s. Süren seans kesilmez; bilgisayar internete bağlanınca yeni iş kapanır.',
                (select c.name from public.clinics c where c.id = v_id), array_to_string(v_done, ', '));
end;
$$;

-- Bir kliniğin (adı, numarası) ya da bir kişinin (e-posta) bütün hakları. Hiçbir şey değiştirmez.
create or replace function public.panel_rights(p_who text)
returns table (klinik text, kisi text, rol text, modul text, durum text, bitis date, analizler text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user   uuid;
  v_clinic uuid;
begin
  if position('@' in p_who) > 0 then
    v_user := public._find_user(p_who);
  else
    v_clinic := public._find_clinic(p_who);
  end if;
  return query
    select c.name, u.email::text, r.name_tr, m.name_tr,
           case d.state when 'open' then 'açık' when 'not_given' then 'kişiye verilmemiş' when 'expired' then 'süresi bitti'
                        when 'closed' then 'kapatıldı' else 'alınmamış' end,
           d.until,
           case when d.state = 'open' and exists (select 1 from public.module_parts p where p.module = d.code)
                then coalesce(nullif(array_to_string(d.parts, ', '), ''), case when d.parts is null then 'hepsi' else 'hiçbiri' end) end
      from public.clinic_members b
      join public.clinics c on c.id = b.clinic_id
      join auth.users u on u.id = b.user_id
      join public.roles r on r.code = b.role
      cross join lateral public._member_access(b.user_id) d
      join public.modules m on m.code = d.code
     where b.user_id = v_user or b.clinic_id = v_clinic
     order by c.name, r.sort, u.email, m.sort;
  if not found then
    raise notice '% hiçbir kliniğin üyesi değil: yalnız herkese açık modülleri kullanır.', p_who;
  end if;
end;
$$;

-- Yönetim sayfasını kullanacak hesabı ekler (true) ya da çıkarır (false).
create or replace function public.panel_platform_admin(p_email text, p_on boolean default true)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := public._find_user(p_email);
  v_old  boolean;
begin
  if public._join_block(v_user) = 'already_member' then
    raise exception '% bir kliniğin üyesi: platform yöneticisi olamaz. Yönetim için ayrı bir hesap kullanın.', p_email;
  end if;
  v_old := exists (select 1 from public.platform_admins a where a.user_id = v_user);
  if p_on then
    insert into public.platform_admins (user_id) values (v_user) on conflict (user_id) do nothing;
  else
    delete from public.platform_admins a where a.user_id = v_user;
  end if;
  perform public._done('platform_admin', null, v_user, null, jsonb_build_object('on', v_old), jsonb_build_object('on', p_on));
  return format(case when p_on then '%s artık platform yöneticisi.' else '%s artık platform yöneticisi değil.' end, p_email);
end;
$$;

-- Genel düğme: true = haklar uygulanır, false = herkeste her şey açık.
create or replace function public.panel_lock(p_on boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s record;
begin
  select * into s from public.module_lock_settings for update;
  if p_on is null then
    raise exception 'true (haklar uygulansın) ya da false (herkeste her şey açık) yazın.';
  end if;
  if p_on and s.existing_users_at is null then
    raise exception 'Önce bugünkü kullanıcıların haklarını yazın: module_rights_existing_users.sql. Yoksa hepsinin modülleri kapanırdı.';
  end if;
  update public.module_lock_settings x set lock_on = p_on where x.only_row;
  perform public._done('lock', null, null, null, jsonb_build_object('on', s.lock_on), jsonb_build_object('on', p_on));
  return case when p_on then 'Kilit AÇIK: herkes yalnız hakkı olan modülleri kullanır.' else 'Kilit KAPALI: herkeste her şey açık.' end;
end;
$$;

-- ── YETKİLER ─────────────────────────────────────────────────────────────────
-- Rol rol yazılır: Supabase yeni işleve anon ve authenticated yetkisini AYRICA verir; yalnız `from public` yetmez.

revoke all on function public._clinic_access(uuid) from public, anon, authenticated;
revoke all on function public._member_access(uuid) from public, anon, authenticated;
revoke all on function public._member_permissions(uuid) from public, anon, authenticated;
revoke all on function public._may(uuid, text) from public, anon, authenticated;
revoke all on function public._member_exceptions(uuid) from public, anon, authenticated;
revoke all on function public._member_name(uuid) from public, anon, authenticated;
revoke all on function public._clinic_managers(uuid) from public, anon, authenticated;
revoke all on function public._only_manager(uuid, uuid) from public, anon, authenticated;
revoke all on function public._catalog() from public, anon, authenticated;
revoke all on function public._module_log_locked() from public, anon, authenticated;
revoke all on function public._done(text, uuid, uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public._refuse(text, text, uuid, uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public._drop_lost_invites(uuid) from public, anon, authenticated;
revoke all on function public._member_changed() from public, anon, authenticated;
revoke all on function public._account_deleted() from public, anon, authenticated;
revoke all on function public._drop_expired_invites() from public, anon, authenticated;
revoke all on function public._email_key(text) from public, anon, authenticated;
revoke all on function public._account_of(text) from public, anon, authenticated;
revoke all on function public._join_block(uuid) from public, anon, authenticated;
revoke all on function public._membership_guard() from public, anon, authenticated;
revoke all on function public._platform_block() from public, anon, authenticated;
revoke all on function public._enter(text, uuid) from public, anon, authenticated;
revoke all on function public._team_get(text, uuid) from public, anon, authenticated;
revoke all on function public._team_invite(text, uuid, text, text) from public, anon, authenticated;
revoke all on function public._team_invite_cancel(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public._team_set_role(text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public._team_set_modules(text, uuid, uuid, text[]) from public, anon, authenticated;
revoke all on function public._team_set_parts(text, uuid, uuid, text[]) from public, anon, authenticated;
revoke all on function public._team_remove(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public._solo_clinic(uuid) from public, anon, authenticated;
revoke all on function public._write_clinic_module(uuid, text, boolean, date, text) from public, anon, authenticated;
revoke all on function public._find_user(text) from public, anon, authenticated;
revoke all on function public._find_clinic(text) from public, anon, authenticated;
revoke all on function public._find_modules(text) from public, anon, authenticated;
revoke all on function public.panel_clinic_create(text, text) from public, anon, authenticated;
revoke all on function public.panel_module_open(text, text, date, text) from public, anon, authenticated;
revoke all on function public.panel_module_close(text, text) from public, anon, authenticated;
revoke all on function public.panel_rights(text) from public, anon, authenticated;
revoke all on function public.panel_platform_admin(text, boolean) from public, anon, authenticated;
revoke all on function public.panel_lock(boolean) from public, anon, authenticated;

revoke all on function public.my_access() from public, anon;
revoke all on function public.my_invites() from public, anon;
revoke all on function public.invite_answer(uuid, boolean) from public, anon;
revoke all on function public.team_get() from public, anon;
revoke all on function public.team_invite(text, text) from public, anon;
revoke all on function public.team_invite_cancel(uuid) from public, anon;
revoke all on function public.team_set_role(uuid, text) from public, anon;
revoke all on function public.team_set_modules(uuid, text[]) from public, anon;
revoke all on function public.team_set_parts(uuid, text[]) from public, anon;
revoke all on function public.team_remove(uuid) from public, anon;
revoke all on function public.admin_overview() from public, anon;
revoke all on function public.admin_clinic_create(text, text) from public, anon;
revoke all on function public.admin_clinic_rename(uuid, text) from public, anon;
revoke all on function public.admin_clinic_set_active(uuid, boolean) from public, anon;
revoke all on function public.admin_set_clinic_module(uuid, text, boolean, date) from public, anon;
revoke all on function public.admin_set_clinic_parts(uuid, text, text[]) from public, anon;
revoke all on function public.admin_set_role_permission(text, text, boolean) from public, anon;
revoke all on function public.admin_set_user_permission(uuid, text, boolean) from public, anon;
revoke all on function public.admin_log(integer, bigint) from public, anon;
revoke all on function public.admin_team_get(uuid) from public, anon;
revoke all on function public.admin_team_invite(uuid, text, text) from public, anon;
revoke all on function public.admin_team_invite_cancel(uuid, uuid) from public, anon;
revoke all on function public.admin_team_set_role(uuid, uuid, text) from public, anon;
revoke all on function public.admin_team_set_modules(uuid, uuid, text[]) from public, anon;
revoke all on function public.admin_team_set_parts(uuid, uuid, text[]) from public, anon;
revoke all on function public.admin_team_remove(uuid, uuid) from public, anon;

grant execute on function public.my_access() to authenticated;
grant execute on function public.my_invites() to authenticated;
grant execute on function public.invite_answer(uuid, boolean) to authenticated;
grant execute on function public.team_get() to authenticated;
grant execute on function public.team_invite(text, text) to authenticated;
grant execute on function public.team_invite_cancel(uuid) to authenticated;
grant execute on function public.team_set_role(uuid, text) to authenticated;
grant execute on function public.team_set_modules(uuid, text[]) to authenticated;
grant execute on function public.team_set_parts(uuid, text[]) to authenticated;
grant execute on function public.team_remove(uuid) to authenticated;
-- admin_* girişli herkese açıktır; platform yöneticisi olmayanı işlevin kendisi reddeder ve kaydeder.
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_clinic_create(text, text) to authenticated;
grant execute on function public.admin_clinic_rename(uuid, text) to authenticated;
grant execute on function public.admin_clinic_set_active(uuid, boolean) to authenticated;
grant execute on function public.admin_set_clinic_module(uuid, text, boolean, date) to authenticated;
grant execute on function public.admin_set_clinic_parts(uuid, text, text[]) to authenticated;
grant execute on function public.admin_set_role_permission(text, text, boolean) to authenticated;
grant execute on function public.admin_set_user_permission(uuid, text, boolean) to authenticated;
grant execute on function public.admin_log(integer, bigint) to authenticated;
grant execute on function public.admin_team_get(uuid) to authenticated;
grant execute on function public.admin_team_invite(uuid, text, text) to authenticated;
grant execute on function public.admin_team_invite_cancel(uuid, uuid) to authenticated;
grant execute on function public.admin_team_set_role(uuid, uuid, text) to authenticated;
grant execute on function public.admin_team_set_modules(uuid, uuid, text[]) to authenticated;
grant execute on function public.admin_team_set_parts(uuid, uuid, text[]) to authenticated;
grant execute on function public.admin_team_remove(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;

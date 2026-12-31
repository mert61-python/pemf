-- Author: mertaygn, cglrgrkn
-- =============================================================================
-- GERİ ALMA — module_rights.sql (2.4.5 · Y821, Y822, Y839)
-- =============================================================================
--
-- ÖNCE BUNU DENEYİN: `update public.module_lock_settings set lock_on = false;` herkeste her şeyi açar; dosya geri alınmadan sorun durur.
--
-- NE YAPAR: işlevlerin ve tetiklerin hepsini kaldırır. Program ve site işlevleri bulamayınca kilidi kapalı sayar.
-- NE YAPMAZ: tablolara DOKUNMAZ. Kliniklerin aldıkları, çalışanlar ve değişiklik kaydı durur; module_rights.sql yeniden çalıştırılınca kaldığı
--   yerden sürer.

begin;

drop trigger if exists module_grant_log_locked on public.module_grant_log;
drop trigger if exists clinic_members_guard on public.clinic_members;
drop trigger if exists clinic_members_invites on public.clinic_members;
drop trigger if exists platform_admins_guard on public.platform_admins;

drop function if exists public.panel_clinic_create(text, text);
drop function if exists public.panel_module_open(text, text, date, text);
drop function if exists public.panel_module_close(text, text);
drop function if exists public.panel_rights(text);
drop function if exists public.panel_platform_admin(text, boolean);
drop function if exists public.panel_lock(boolean);
drop function if exists public.my_access();
drop function if exists public.my_invites();
drop function if exists public.invite_answer(uuid, boolean);
drop function if exists public.team_get();
drop function if exists public.team_invite(text, text);
drop function if exists public.team_invite_cancel(uuid);
drop function if exists public.team_set_role(uuid, text);
drop function if exists public.team_set_modules(uuid, text[]);
drop function if exists public.team_set_parts(uuid, text[]);
drop function if exists public.team_remove(uuid);
drop function if exists public.admin_overview();
drop function if exists public.admin_clinic_create(text, text);
drop function if exists public.admin_clinic_rename(uuid, text);
drop function if exists public.admin_clinic_set_active(uuid, boolean);
drop function if exists public.admin_set_clinic_module(uuid, text, boolean, date);
drop function if exists public.admin_set_clinic_parts(uuid, text, text[]);
drop function if exists public.admin_set_role_permission(text, text, boolean);
drop function if exists public.admin_set_user_permission(uuid, text, boolean);
drop function if exists public.admin_log(integer, bigint);
drop function if exists public.admin_team_get(uuid);
drop function if exists public.admin_team_invite(uuid, text, text);
drop function if exists public.admin_team_invite_cancel(uuid, uuid);
drop function if exists public.admin_team_set_role(uuid, uuid, text);
drop function if exists public.admin_team_set_modules(uuid, uuid, text[]);
drop function if exists public.admin_team_set_parts(uuid, uuid, text[]);
drop function if exists public.admin_team_remove(uuid, uuid);
drop function if exists public._find_modules(text);
drop function if exists public._find_clinic(text);
drop function if exists public._find_user(text);
drop function if exists public._write_clinic_module(uuid, text, boolean, date, text);
drop function if exists public._solo_clinic(uuid);
drop function if exists public._team_remove(text, uuid, uuid);
drop function if exists public._team_set_parts(text, uuid, uuid, text[]);
drop function if exists public._team_set_modules(text, uuid, uuid, text[]);
drop function if exists public._team_set_role(text, uuid, uuid, text);
drop function if exists public._team_invite_cancel(text, uuid, uuid);
drop function if exists public._team_invite(text, uuid, text, text);
drop function if exists public._team_get(text, uuid);
drop function if exists public._enter(text, uuid);
drop function if exists public._platform_block();
drop function if exists public._membership_guard();
drop function if exists public._join_block(uuid);
drop function if exists public._account_of(text);
drop function if exists public._email_key(text);
drop function if exists public._drop_expired_invites();
-- auth.users'taki tetiği de kaldırır: tablonun sahibi biz olmadığımız için `drop trigger` reddedilir.
drop function if exists public._account_deleted() cascade;
drop function if exists public._member_changed();
drop function if exists public._drop_lost_invites(uuid);
drop function if exists public._refuse(text, text, uuid, uuid, text, jsonb, jsonb);
drop function if exists public._done(text, uuid, uuid, text, jsonb, jsonb);
drop function if exists public._module_log_locked();
drop function if exists public._catalog();
drop function if exists public._only_manager(uuid, uuid);
drop function if exists public._clinic_managers(uuid);
drop function if exists public._member_name(uuid);
drop function if exists public._member_exceptions(uuid);
drop function if exists public._may(uuid, text);
drop function if exists public._member_permissions(uuid);
drop function if exists public._member_access(uuid);
drop function if exists public._clinic_access(uuid);

notify pgrst, 'reload schema';

commit;

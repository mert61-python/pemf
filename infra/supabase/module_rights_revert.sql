-- Author: mertaygn, cglrgrkn
-- =============================================================================
-- GERİ ALMA — module_rights.sql (2.4.5 · Y821, Y822, Y823)
-- =============================================================================
--
-- ÖNCE BUNU DENEYİN: `update public.module_lock_settings set lock_on = false;` herkeste her şeyi açar; dosya geri alınmadan sorun durur.
--
-- NE YAPAR: işlevlerin hepsini ve kayıt tablosunun tetiğini kaldırır.
-- NE YAPMAZ: tablolara DOKUNMAZ. Hangi kliniğin ne aldığı durur; module_rights.sql yeniden çalıştırılınca kaldığı yerden sürer.

begin;

drop trigger if exists module_grant_log_locked on public.module_grant_log;

drop function if exists public.my_module_rights();
drop function if exists public.panel_clinic_create(text, text);
drop function if exists public.panel_module_open(text, text, date, text);
drop function if exists public.panel_module_close(text, text);
drop function if exists public.panel_rights(text);
drop function if exists public._find_user(text);
drop function if exists public._find_clinic(text);
drop function if exists public._find_modules(text);
drop function if exists public._module_rights(uuid);
drop function if exists public._member_modules(uuid, uuid);
drop function if exists public._module_log(text, uuid, uuid, text, text);
drop function if exists public._module_log_locked();

notify pgrst, 'reload schema';

commit;

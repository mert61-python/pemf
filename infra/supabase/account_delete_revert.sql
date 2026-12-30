-- Author: mertaygn, cglrgrkn
-- =============================================================================
-- GERİ ALMA — account_delete.sql (2.4.5 · Y808)
-- =============================================================================
--
-- NE YAPAR: üç işlevi kaldırır. Uygulama yayındaysa hesap silme penceresi kendiliğinden «şu an yapılamıyor» der, başka bir şey bozulmaz.
-- NE YAPMAZ: silinmiş hesabı GERİ GETİRMEZ. public.account_deletions tablosuna DOKUNMAZ (silme kaydı 3 yıl saklanır, Y810).

begin;

drop function if exists public.delete_my_account();
drop function if exists public.account_delete_info();
drop function if exists public._account_delete_block(uuid);

notify pgrst, 'reload schema';

commit;

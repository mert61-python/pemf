-- Author: mertaygn, cglrgrkn
-- LE1 f (istem 68 · koordinatör canlı denetimi 2026-11-26 S1 + S2, `DENETIM\SUPABASE-DENETIM-2026-11-26.md`) — EŞLEŞTİRME SERTLEŞTİRMESİ.
-- ⚠️ CANLIYA YALNIZ LE2 5'te (sahip Y333 ön onaylı, ön şartlarıyla): önce canlı tanım yedeği → `--dosya … --yaz` → `--denetim` TEMİZ →
--    geri oku → telefonla kodla eşleştirme + kapat-aç yeniden bağlanma. Bozulursa HEMEN yedekteki tanıma dön (geri alma: dosya sonu).
--
-- S1 (ORTA): `resolve_device(p_code, p_device_id)` YALNIZ `p_device_id` ile (kodsuz, sırsız) cihazın `tunnel_url` + `local_ip` + adını
--    veriyordu. `device_id` = ağ kartının MAC adresi (`uuid.getnode()`) → gizli değil (klinik ağında ARP; üretici öneki içinde 2^24
--    tarama) → dışarıdan tünel adresi → tünelde anahtarsız STOP (A-25) ile seansı uzaktan durdurma / taciz.
--    DÜZELTME: kimlikle çözümleme EŞLEŞTİRME SIRRI (`p_sir`) ister. Sır, kodla eşleştirmede telefona verilir (cihazın KENDİ bulut sırrı
--    telefona VERİLMEZ); cihaz bulutta yalnız SHA-256 özetini tutar (`set_resolve_secret`, kendi cihaz sırrıyla kimliklenir).
--    Kodla ilk eşleştirme (`p_code`) AYNEN.
-- S2 (ORTA): A-30 ("`pairing_code` TEKİL", 2026-10-01) canlıda UYGULANMAMIŞ (yalnız `devices_pkey`) → aynı kodla sahte cihaz kaydedip
--    `last_seen`'i taze tutan, kodla eşleşen telefonu kendine bağlayabilirdi. DÜZELTME: büyük / küçük harf duyarsız tekil dizin (bugün
--    tekrarlanan kod 0 — 6 cihaz, ölçüldü). Çakışmada `upsert_device` 23505 alır → cihaz yeni kod üretir (backend `sync_worker`).
-- S3 (DÜŞÜK, yalnız ölçüm): bütün cihazlar 6 karakterde → `length in (6, 8)` KALIR (8 yaygınlaşınca ayrı istem).
--
-- GERİYE UYUM (önce-kırmızı uyum testi: backend/server/tests/test_LE1_f_supabase_ESLESME_sertlestirmesi.py): yayındaki istemciler resolve_device'ı
-- ADLI parametreyle çağırır (`{p_code}` / `{p_device_id}`) → 3 parametreli sürüm varsayılanlarla aynı çağrıyı karşılar. ESKİ
-- `(text, text)` aşırı yüklemesi KALDIRILIR (ikisi birden = PostgREST PGRST203 belirsizliği → HER çağrı düşerdi). Kod yolu birebir
-- aynı (30 gün pencere, `length in (6, 8)`, büyük / küçük harf duyarsız). Kimlik yolu sırsız artık BOŞ döner — bilinçli (açığın kendisi):
-- yayındaki telefon uzaktan kimlikle yeniden bağlanamazsa bir kez kodla eşleştirilir (güncellemeden sonra zaten gerekli — Y329).
-- Dönüş tablosu AYNI. `upsert_device` DEĞİŞMEZ (yayındaki backend'ler aynı imzayla yazmaya devam eder).
begin;

alter table public.devices add column if not exists resolve_sir_ozet text;

-- S2 · A-30: tekil kod (NULL kodlar serbest). Tekrarlayan kod varsa dizin KURULAMAZ → işlem bütünüyle geri alınır (yarım değişiklik yok).
create unique index if not exists devices_pairing_code_tekil on public.devices (upper(pairing_code)) where pairing_code is not null;

drop function if exists public.resolve_device(text, text);

create or replace function public.resolve_device(p_code text default null, p_device_id text default null, p_sir text default null)
returns table (device_id text, name text, tunnel_url text, local_ip text, last_seen timestamptz)
language sql security definer set search_path = public, extensions as $$
    select d.device_id, d.name, d.tunnel_url, d.local_ip, d.last_seen
    from public.devices d
    where d.last_seen > now() - interval '30 days'
      and ( (p_device_id is not null and p_sir is not null and length(p_sir) >= 32
             and d.device_id = p_device_id
             and d.resolve_sir_ozet is not null
             and d.resolve_sir_ozet = encode(digest(p_sir, 'sha256'), 'hex'))
            or (p_code is not null and length(p_code) in (6, 8) and upper(d.pairing_code) = upper(p_code)) )
    order by d.last_seen desc limit 1;
$$;

revoke all on function public.resolve_device(text, text, text) from public;
grant execute on function public.resolve_device(text, text, text) to anon;

-- Cihaz, eşleştirme sırrının ÖZETİNİ kendi bulut sırrıyla kimliklenerek yazar (sır buluta GİTMEZ). Biçim dışı özet / yanlış sır → false.
create or replace function public.set_resolve_secret(p_device_id text, p_secret text, p_sir_ozet text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
    if p_sir_ozet is null or p_sir_ozet !~ '^[0-9a-f]{64}$' then
        return false;
    end if;
    if not public._pemf_verify_device(p_device_id, p_secret) then
        return false;
    end if;
    update public.devices set resolve_sir_ozet = p_sir_ozet where device_id = p_device_id;
    return found;
end;
$$;

revoke all on function public.set_resolve_secret(text, text, text) from public;
grant execute on function public.set_resolve_secret(text, text, text) to anon;

commit;

-- GERİ ALMA (LE2 5'te bozulursa — yedekteki canlı tanım esastır; bu blok onun depo eşidir, `cihaz_kodu_8_karakter.sql` gövdesi):
-- begin;
--   drop function if exists public.set_resolve_secret(text, text, text);
--   drop function if exists public.resolve_device(text, text, text);
--   create or replace function public.resolve_device(p_code text default null, p_device_id text default null)
--   returns table (device_id text, name text, tunnel_url text, local_ip text, last_seen timestamptz)
--   language sql security definer set search_path = public as $$
--       select d.device_id, d.name, d.tunnel_url, d.local_ip, d.last_seen from public.devices d
--       where d.last_seen > now() - interval '30 days'
--         and ( (p_device_id is not null and d.device_id = p_device_id)
--               or (p_code is not null and length(p_code) in (6, 8) and upper(d.pairing_code)=upper(p_code)) )
--       order by d.last_seen desc limit 1; $$;
--   revoke all on function public.resolve_device(text,text) from public;
--   grant execute on function public.resolve_device(text,text) to anon;
--   drop index if exists public.devices_pairing_code_tekil;
-- commit;   -- `resolve_sir_ozet` sütunu zararsız kalır (veri taşımaz).

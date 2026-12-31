// Author: mertaygn, cglrgrkn
/**
 * Yönetim sayfasının veri tabanı çağrıları (2.4.5, Y839) — işlevler `infra/supabase/module_rights.sql`.
 * İşlev bir değişikliği reddederken de 200 döner: `{ ok: false, code }`. Yetkiyi her çağrıda sunucu denetler; `isPlatformAdmin` yalnız
 * sayfanın gösterilip gösterilmeyeceğine karar verir.
 */
import i18n from '../i18n/adminResources'
import { attempt } from './accountSecurity'
import { supabase } from './supabase'

export type Named = { code: string; tr: string; en: string }
export type ModuleState = 'open' | 'expired' | 'closed' | 'none'
export type Catalog = {
  modules: (Named & { open_to_all: boolean })[]
  parts: (Named & { module: string })[]
  roles: Named[]
  permissions: Named[]
}
/** `parts`: null = paketin bütün analizleri açık · [] = hiçbiri. */
export type ClinicModule = { code: string; state: ModuleState; until: string | null; parts: string[] | null }
export type Clinic = {
  id: string
  name: string
  active: boolean
  members: number
  admins: string[]
  invites: number
  modules: ClinicModule[]
}
export type Overview = { lock: boolean; grace_days: number; catalog: Catalog; role_permissions: Record<string, string[]>; clinics: Clinic[] }
/** `modules` / `parts`: null = kliniğin tamamı · [] = hiçbiri. */
export type Member = {
  user_id: string
  email: string
  name: string | null
  role: string
  modules: string[] | null
  parts: string[] | null
  exceptions: Record<string, boolean>
}
/** `invited_by`: çağıran klinik yöneticisinin adı ya da e-postası; null = biz çağırdık. */
export type Invite = { id: string; email: string; role: string; expires: string; invited_by: string | null }
/** `modules` alınmamışları, `parts` klinikte açık olmayanları içermez. */
export type Team = { modules: { code: string; state: ModuleState }[]; parts: string[]; members: Member[]; invites: Invite[] }
export type LogItem = {
  id: number
  at: string
  actor: string | null
  actor_email: string | null
  action: string
  ok: boolean
  code: string | null
  clinic: string | null
  user_id: string | null
  email: string | null
  subject: string | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

const REFUSALS = {
  not_signed_in: 'admin.ret.girisYok',
  not_allowed: 'admin.ret.yetkiYok',
  self_change: 'admin.ret.kendisi',
  not_found: 'admin.ret.bulunamadi',
  last_admin: 'admin.ret.sonYonetici',
  not_in_clinic_license: 'admin.ret.klinikteYok',
  unknown_role: 'admin.ret.rolYok',
  unknown_module: 'admin.ret.modulYok',
  unknown_part: 'admin.ret.analizYok',
  unknown_permission: 'admin.ret.izinYok',
  already_member: 'admin.ret.zatenUye',
  invite_expired: 'admin.ret.cagriBitti',
  too_many_invites: 'admin.ret.cokCagri',
  platform_admin_cannot_join: 'admin.ret.platformYoneticisi',
  invalid_value: 'admin.ret.gecersiz',
} as const

export function refusalText(code: string | null | undefined): string {
  const key = REFUSALS[code as keyof typeof REFUSALS]
  return key ? i18n.t(key) : i18n.t('admin.ret.bilinmiyor', { kod: code ?? '?' })
}

/** `noReply`: sunucudan yanıt gelmedi; değişiklik yapılmış da olabilir. `code`: ret kodu (sayfa aynı ret için yerine özel cümle yazabilir). */
export type Reply<T> = { ok: true; data: T } | { ok: false; noReply: boolean; error: string; code?: string }

export async function adminCall<T>(fn: string, args?: Record<string, unknown>): Promise<Reply<T>> {
  const r = await attempt(() => supabase.rpc(fn, args))
  if (r.error) {
    // Veri tabanının verdiği her yanıtta kod vardır; kodsuz hata = yanıt gelmedi.
    const kod = r.error.code
    return { ok: false, noReply: !kod, error: kod ? i18n.t('admin.hata.sunucu', { kod }) : i18n.t('hesap.hata.sunucuyaUlasilamadi') }
  }
  const data = r.data as (T & { ok?: boolean; code?: string }) | null
  return data?.ok ? { ok: true, data } : { ok: false, noReply: false, error: refusalText(data?.code), code: data?.code }
}

/** null = yanıt gelmedi (yeniden sorulur). İşlev canlıda yoksa ya da oturum geçersizse false. */
export async function isPlatformAdmin(): Promise<boolean | null> {
  const r = await attempt(() => supabase.rpc('my_access'))
  if (r.error) return r.error.code ? false : null
  return (r.data as { is_platform_admin?: boolean } | null)?.is_platform_admin === true
}

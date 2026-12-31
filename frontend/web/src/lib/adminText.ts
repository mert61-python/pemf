// Author: mertaygn, cglrgrkn
/** Yönetim sayfasının ortak yazıları (2.4.5, Y839): katalog adı, tarih, modül durumu ve kayıt satırı. */
import i18n from '../i18n/adminResources'
import type { Catalog, LogItem, ModuleState, Named } from './adminApi'

/** Katalogdaki adın etkin dildeki hâli; katalogda olmayan kod olduğu gibi yazılır. */
export function nameOf(list: readonly Named[], code: string): string {
  const x = list.find((n) => n.code === code)
  return x ? (i18n.language === 'en' ? x.en : x.tr) : code
}

/** Veri tabanındaki gün (2027-06-30) saat dilimine göre kaymaz. */
export const dayText = (day: string) =>
  new Date(`${day.slice(0, 10)}T00:00:00`).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' })
export const timeText = (at: string) => new Date(at).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })

/** Bugün, bu bilgisayarın takvimine göre (2026-12-31). */
export function today(now = new Date()): string {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

export function moduleStateText(m: { state: ModuleState; until: string | null }, openToAll: boolean): string {
  if (openToAll) return i18n.t('admin.durum.herkese')
  if (m.state === 'none') return i18n.t('admin.durum.yok')
  if (!m.until) return i18n.t('admin.durum.suresiz')
  const tarih = dayText(m.until)
  if (m.state === 'expired') return i18n.t('admin.durum.bitti', { tarih })
  if (m.state === 'closed') return i18n.t('admin.durum.kapali', { tarih })
  return m.until < today() ? i18n.t('admin.durum.ekSure', { tarih }) : i18n.t('admin.durum.acik', { tarih })
}

const ACTIONS = {
  team_get: 'admin.islem.ekipOkuma',
  invite: 'admin.islem.cagri',
  invite_cancel: 'admin.islem.cagriGeriAl',
  invite_answer: 'admin.islem.cagriYanit',
  invite_accept: 'admin.islem.cagriKabul',
  invite_reject: 'admin.islem.cagriRet',
  set_role: 'admin.islem.rol',
  set_modules: 'admin.islem.kisiModul',
  set_parts: 'admin.islem.kisiAnaliz',
  remove: 'admin.islem.cikarma',
  overview: 'admin.islem.genelOkuma',
  log: 'admin.islem.kayitOkuma',
  clinic_create: 'admin.islem.klinikKurma',
  clinic_rename: 'admin.islem.klinikAdi',
  clinic_active: 'admin.islem.klinikEtkin',
  clinic_module: 'admin.islem.klinikModul',
  clinic_parts: 'admin.islem.klinikAnaliz',
  role_permission: 'admin.islem.rolIzni',
  user_permission: 'admin.islem.kisiIzni',
  platform_admin: 'admin.islem.sistemYoneticisi',
  lock: 'admin.islem.kilit',
  existing_users: 'admin.islem.bugunkuKullanicilar',
} as const

/** İşlem + konusu (modül ya da izin adı; çağrı numarası yazılmaz). */
export function logTitle(item: LogItem, catalog: Catalog): string {
  const key = ACTIONS[item.action as keyof typeof ACTIONS]
  const subject = [...catalog.modules, ...catalog.permissions].find((x) => x.code === item.subject)
  return (key ? i18n.t(key) : item.action) + (subject ? `: ${nameOf([subject], subject.code)}` : '')
}

const listText = (list: unknown, names: readonly Named[]) =>
  !Array.isArray(list) ? i18n.t('admin.kayit.tamami') : list.map((c) => nameOf(names, c)).join(', ') || i18n.t('admin.kayit.hicbiri')
const onOff = (v: unknown) => (v ? i18n.t('admin.kayit.acik') : i18n.t('admin.kayit.kapali'))

/** Kişiye özel izinler: «Kayıt silme: kapalı, Seans başlatma: açık»; yoksa boş. */
export const exceptionsText = (own: Record<string, unknown>, permissions: readonly Named[]) =>
  Object.entries(own).map(([code, on]) => `${nameOf(permissions, code)}: ${onOff(on)}`).join(', ')

/** Kayıttaki önceki ya da sonraki değer; yazılacak bir şey yoksa boş. */
function valueText(v: Record<string, unknown>, catalog: Catalog): string {
  const out: string[] = []
  if (typeof v.role === 'string') out.push(nameOf(catalog.roles, v.role))
  if ('modules' in v) out.push(i18n.t('admin.kayit.moduller', { deger: listText(v.modules, catalog.modules) }))
  if ('parts' in v) out.push(i18n.t('admin.kayit.analizler', { deger: listText(v.parts, catalog.parts) }))
  const ozel = exceptionsText((v.exceptions ?? {}) as Record<string, unknown>, catalog.permissions)
  if (ozel) out.push(i18n.t('admin.kayit.ozelIzinler', { deger: ozel }))
  if ('allowed' in v) out.push(v.allowed === null ? i18n.t('admin.kayit.rolunki') : onOff(v.allowed))
  if (v.state === 'open') {
    out.push(i18n.t('admin.kayit.modulAcik', { tarih: typeof v.until === 'string' ? dayText(v.until) : i18n.t('admin.kayit.suresiz') }))
  }
  if (v.state === 'closed') out.push(i18n.t('admin.kayit.modulKapali'))
  if ('active' in v) out.push(v.active ? i18n.t('admin.klinik.etkin') : i18n.t('admin.klinik.kapali'))
  if (v.admin === 'added') out.push(i18n.t('admin.kayit.yoneticiEklendi'))
  if (v.admin === 'invited') out.push(i18n.t('admin.kayit.yoneticiCagrildi'))
  if ('on' in v) out.push(onOff(v.on))
  if ('users' in v) out.push(i18n.t('admin.kayit.hesapSayisi', { sayi: v.users }))
  return out.join(', ')
}

/** «önce → sonra»; iki yanı da boşsa boş. */
export function logChange(item: LogItem, catalog: Catalog): string {
  const [once, sonra] = [item.before, item.after].map((v) => (v ? valueText(v, catalog) : ''))
  if (!once && !sonra) return ''
  const bos = i18n.t('admin.kayit.bos')
  return i18n.t('admin.kayit.gecis', { once: once || bos, sonra: sonra || bos })
}

export function logActor(item: LogItem): string {
  return item.actor_email ?? (item.actor ? i18n.t('admin.kayit.silinmis') : i18n.t('admin.kayit.panel'))
}

/** Klinik ve kişi; ikisi de yoksa boş. */
export function logTarget(item: LogItem): string {
  const person = item.email ?? (item.user_id ? i18n.t('admin.kayit.silinmis') : null)
  return [item.clinic, person].filter(Boolean).join(' · ')
}

/** 2.4.5 Y839 · yönetim sayfasının yazıları: modül durumu, kayıt satırı, katalog adı (saf işlevler, iki dil). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import type { Catalog, LogItem } from '../adminApi'
import { dayText, logActor, logChange, logTarget, logTitle, moduleStateText, nameOf, timeText, today } from '../adminText'

const catalog: Catalog = {
  modules: [{ code: 'yara', tr: 'Yara', en: 'Wound', open_to_all: false }, { code: 'bobrek', tr: 'Böbrek', en: 'Kidney', open_to_all: false }],
  parts: [{ code: 'thermal', module: 'klinik', tr: 'Termal', en: 'Thermal' }],
  roles: [{ code: 'technician', tr: 'Teknisyen', en: 'Technician' }],
  permissions: [{ code: 'record.delete', tr: 'Kayıt silme', en: 'Delete records' }],
}
const item = (x: Partial<LogItem>): LogItem => ({
  id: 1, at: '2026-12-31T16:00:00Z', actor: null, actor_email: null, action: 'lock', ok: true, code: null, clinic: null, user_id: null, email: null, subject: null,
  before: null, after: null, ...x,
})
afterEach(async () => {
  vi.useRealTimers()
  await i18n.changeLanguage('tr')
})

describe('ad ve tarih', () => {
  it('ad etkin dilde; katalogda olmayan kod olduğu gibi', async () => {
    expect([nameOf(catalog.modules, 'yara'), nameOf(catalog.modules, 'yeni')]).toEqual(['Yara', 'yeni'])
    await i18n.changeLanguage('en')
    expect(nameOf(catalog.modules, 'yara')).toBe('Wound')
    expect(dayText('2027-06-30')).toBe('June 30, 2027')
  })
  it('gün saat diliminden etkilenmez; saatli değerden de gün okunur', () => {
    expect(dayText('2027-06-30')).toBe('30 Haziran 2027')
    expect(dayText('2027-01-01T00:00:00+00:00')).toBe('1 Ocak 2027')
    expect(timeText('2026-12-31T16:05:00Z')).toMatch(/2026.*\d\d:05/)
  })
  it('bugün, bilgisayarın takvimidir (gece yarısından sonra da)', () => {
    expect(today(new Date(2026, 11, 31, 0, 5))).toBe('2026-12-31')
    expect(today(new Date(2026, 11, 31, 23, 55))).toBe('2026-12-31')
  })
})

describe('modül durumu', () => {
  it('altı durumun her biri ayrı yazar; son gün AÇIK sayılır, ertesi gün ek süre', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 31, 12) })
    const s = (state: 'open' | 'expired' | 'closed' | 'none', until: string | null = null, all = false) => moduleStateText({ state, until }, all)
    expect(s('open', null, true)).toBe('Herkese açık')
    expect(s('none')).toBe('Alınmamış')
    expect(s('open')).toBe('Açık, bitiş günü yok')
    expect(s('open', '2026-12-31')).toBe('31 Aralık 2026 gününe kadar açık')
    expect(s('open', '2026-12-30')).toBe('30 Aralık 2026 günü bitti, ek sürede (hâlâ açık)')
    expect(s('expired', '2026-11-01')).toBe('Süresi bitti (1 Kasım 2026)')
    expect(s('closed', '2026-12-01')).toBe('Kapatıldı (1 Aralık 2026)')
  })
})

describe('kayıt satırı', () => {
  it('konu: modül ya da izin adı; çağrı numarası yazılmaz; bilinmeyen işlem kodu yazılır', () => {
    expect(logTitle(item({ action: 'clinic_module', subject: 'yara' }), catalog)).toBe('Klinik modülü: Yara')
    expect(logTitle(item({ action: 'role_permission', subject: 'record.delete' }), catalog)).toBe('Rol izni: Kayıt silme')
    expect(logTitle(item({ action: 'invite', subject: '9f0c-uuid' }), catalog)).toBe('Çağrı')
    expect(logTitle(item({ action: 'yeni_islem' }), catalog)).toBe('yeni_islem')
  })
  it.each([
    ['modül listesi', { modules: ['yara', 'bobrek'] }, { modules: [] }, 'modüller: Yara, Böbrek → modüller: hiçbiri'],
    ['null = tamamı', { parts: null }, { parts: ['thermal'] }, 'analizler: tamamı → analizler: Termal'],
    ['rol', { role: 'technician' }, null, 'Teknisyen → yok'],
    ['rol izni', { role: 'technician', allowed: false }, { role: 'technician', allowed: true }, 'Teknisyen, kapalı → Teknisyen, açık'],
    ['kişi izni kaldırıldı', { allowed: true }, { allowed: null }, 'açık → rolündeki'],
    ['kişiye özel izinler', { role: 'technician', exceptions: { 'record.delete': false, yeni: true } }, null, 'Teknisyen, kişiye özel izinler: Kayıt silme: kapalı, yeni: açık → yok'],
    ['özel izni yok', { role: 'technician', exceptions: {} }, null, 'Teknisyen → yok'],
    ['modül açıldı', null, { state: 'open', until: '2027-06-30' }, 'yok → açık, 30 Haziran 2027'],
    ['modül kapandı', { state: 'open', until: null }, { state: 'closed', until: null }, 'açık, süresiz → kapalı'],
    ['klinik durumu', { active: true }, { active: false }, 'Etkin → Kapalı'],
    ['klinik kuruldu', null, { active: true, admin: 'added' }, 'yok → Etkin, yönetici eklendi'],
    ['klinik kuruldu, çağrı', null, { active: true, admin: 'invited' }, 'yok → Etkin, yönetici çağrıldı'],
    ['kilit', { on: false }, { on: true }, 'kapalı → açık'],
    ['bugünkü kullanıcılar', null, { users: 42 }, 'yok → 42 hesap'],
    ['yazacak bir şey yok', null, { renamed: true }, ''],
    ['ikisi de boş', null, null, ''],
  ])('%s', (_ad, before, after, beklenen) => {
    expect(logChange(item({ before, after }), catalog)).toBe(beklenen)
  })
  it('yapan: e-posta · hesabı silinmiş · SQL Editor', () => {
    expect(logActor(item({ actor: 'u', actor_email: 'a@b.c' }))).toBe('a@b.c')
    expect(logActor(item({ actor: 'u' }))).toBe('Silinmiş hesap')
    expect(logActor(item({}))).toBe('SQL Editor')
  })
  it('kimde: klinik · kişi; olmayan yanı yazılmaz', () => {
    expect(logTarget(item({ clinic: 'Mavi', user_id: 'u', email: 'a@b.c' }))).toBe('Mavi · a@b.c')
    expect(logTarget(item({ user_id: 'u' }))).toBe('Silinmiş hesap')
    expect(logTarget(item({ clinic: 'Mavi' }))).toBe('Mavi')
    expect(logTarget(item({}))).toBe('')
  })
})

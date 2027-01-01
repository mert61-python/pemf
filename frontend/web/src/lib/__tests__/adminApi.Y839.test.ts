/** 2.4.5 Y839 · yönetim çağrıları: yanıt, ret kodu, yanıt gelmemesi ve kimin yönetici sayıldığı (gerçek `adminApi` + zaman aşımı; sahte ağ). */
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

const rpc = vi.hoisted(() => ({ fn: null as unknown as Mock<(...a: unknown[]) => unknown> }))
vi.mock('../supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc.fn(...a) }, createVerifierClient: vi.fn() }))

const { TR } = await import('../../__tests__/_sourceText')
const { adminCall, isPlatformAdmin, refusalText } = await import('../adminApi')
const { loadAdmin } = await import('../loadAdmin')
const answers = (r: unknown) => { rpc.fn = vi.fn(async () => r) }
beforeEach(() => answers({ data: { ok: true }, error: null }))

describe('adminCall', () => {
  it('işlev adı ve değerler olduğu gibi gider; yanıt döner', async () => {
    answers({ data: { ok: true, changed: false }, error: null })
    expect(await adminCall('admin_x', { p_a: null })).toEqual({ ok: true, data: { ok: true, changed: false } })
    expect(rpc.fn).toHaveBeenCalledWith('admin_x', { p_a: null })
  })
  it('ret 200 ile gelir ve başarı SAYILMAZ; boş yanıt da', async () => {
    answers({ data: { ok: false, code: 'last_admin' }, error: null })
    expect(await adminCall('x')).toEqual({ ok: false, noReply: false, error: TR['admin.ret.sonYonetici'], code: 'last_admin' })
    answers({ data: null, error: null })
    expect(await adminCall('x')).toMatchObject({ ok: false, noReply: false })
  })
  it('kodlu hata = sunucu yanıtladı; kodsuz hata = yanıt gelmedi', async () => {
    answers({ data: null, error: { code: '42501', message: 'permission denied' } })
    const r = await adminCall('x')
    expect(r).toMatchObject({ ok: false, noReply: false })
    expect(!r.ok && r.error).toContain('42501')
    expect(!r.ok && r.error).not.toContain('permission')
    answers({ data: null, error: { code: '', message: 'TypeError: Failed to fetch' } })
    expect(await adminCall('x')).toEqual({ ok: false, noReply: true, error: TR['hesap.hata.sunucuyaUlasilamadi'] })
  })
})

describe('refusalText', () => {
  it('bilinen kod kendi cümlesi, bilinmeyen kod koduyla', () => {
    expect(refusalText('self_change')).toBe(TR['admin.ret.kendisi'])
    expect(refusalText('too_many_invites')).toBe(TR['admin.ret.cokCagri'])
    expect(refusalText('yeni_kod')).toContain('yeni_kod')
    expect(refusalText(null)).toContain('?')
  })
})

describe('isPlatformAdmin', () => {
  it.each([
    ['yönetici', { data: { is_platform_admin: true }, error: null }, true],
    ['yönetici değil', { data: { is_platform_admin: false }, error: null }, false],
    ['alan yok', { data: {}, error: null }, false],
    ['boş yanıt', { data: null, error: null }, false],
    ['işlev canlıda yok', { data: null, error: { code: 'PGRST202', message: 'not found' } }, false],
    ['yanıt gelmedi', { data: null, error: { code: '', message: 'fetch failed' } }, null],
  ])('%s → %o', async (_ad, r, beklenen) => {
    answers(r)
    expect(await isPlatformAdmin()).toBe(beklenen)
    expect(rpc.fn.mock.calls[0][0]).toBe('my_access')
  })
})

describe('sayfanın ayrı dosyası', () => {
  it('iner: yönetim sayfası; inmezse olağan «sayfa bulunamadı»', async () => {
    expect((await loadAdmin()).default).toBe((await import('../../pages/Admin')).default)
    vi.resetModules()
    vi.doMock('../../pages/Admin', () => { throw new Error('Failed to fetch dynamically imported module') })
    const fresh = await import('../loadAdmin')
    expect((await fresh.loadAdmin()).default).toBe((await import('../../pages/NotFound')).default)
    vi.doUnmock('../../pages/Admin')
    await import('../../i18n/adminResources') // taze kayıt çeviriyi yeniden kurar ve yönetim metinlerini düşürür; sonraki test onlarsız kalmasın
  })
})

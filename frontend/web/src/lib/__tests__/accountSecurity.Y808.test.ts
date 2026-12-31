/**
 * 2.4.5 Y808 · Sitede hesap silme: programdaki servis testiyle AYNI sözleşme (şifre yeniden sınanır, silme sunucudaki tek işleme bırakılır,
 * "silindi" yalnız sunucu öyle dediyse yazılır). Sahte: yalnız `createClient`; hata sınıfları supabase-js'in kendisidir.
 */
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Fn = ReturnType<typeof vi.fn>
type FakeClient = { rpc: Fn; auth: Record<string, Fn> }
const made = vi.hoisted(() => [] as unknown[]) as FakeClient[]
const next = vi.hoisted(() => ({ signIn: null as unknown, rpc: null as unknown })) as { signIn: Fn; rpc: Fn }
vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<object>()),
  createClient: () => {
    const c: FakeClient = {
      rpc: next.rpc ?? vi.fn(),
      auth: { signInWithPassword: next.signIn ?? vi.fn(), signOut: vi.fn(async () => ({ error: null })), onAuthStateChange: vi.fn() },
    }
    made.push(c)
    return c
  },
}))

const i18n = (await import('../../i18n')).default
const { COMPANY } = await import('../../config')
const { deleteAccount, deletionStateText, readDeletionInfo } = await import('../accountSecurity')

const main = made[0]
const verifier = () => made[1]
const answer = (data: unknown) => ({ data, error: null })
const refusal = (code: string) => ({ data: null, error: { code, message: 'ham ileti' } })
/** postgrest-js ağ hatasını fırlatmaz: kodu boş hata döner. */
const noAnswer = { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }
const text = (k: string) => i18n.t(k as never, { eposta: COMPANY.email }) as unknown as string
const remove = () => deleteAccount('a@b.co', ' Sifre123')

beforeEach(() => {
  made.length = 1
  main.rpc.mockReset()
  next.signIn = vi.fn().mockResolvedValue({ data: { session: {} }, error: null })
  next.rpc = vi.fn().mockResolvedValue(answer({ status: 'deleted' }))
})

it('#Z1: silme şifresi önce yazıldığı gibi, olmazsa boşluksuz sınanır', async () => {
  next.signIn.mockResolvedValueOnce({ data: { session: null }, error: new AuthApiError('Invalid login credentials', 400, 'invalid_credentials') })
  expect(await remove()).toEqual({ deleted: true })
  expect(next.signIn.mock.calls.map(([a]) => a.password)).toEqual([' Sifre123', 'Sifre123'])
})

describe('silinebilir mi', () => {
  it.each([
    ['engel yok', answer({ block: '', credits: 12 }), { state: 'ready', credits: 12 }],
    ['jeton bilgisi gelmedi', answer(null), { state: 'ready', credits: 0 }],
    ['süren abonelik', answer({ block: 'subscription', credits: 3 }), { state: 'subscription' }],
    ['borç', answer({ block: 'debt', credits: 0 }), { state: 'debt' }],
    ['işlev canlıda yok', refusal('PGRST202'), { state: 'unavailable' }],
    ['oturumun süresi dolmuş: engel şifre adımında çıkar', refusal('PGRST301'), { state: 'ready', credits: 0 }],
    ['internet yok', noAnswer, { state: 'offline' }],
  ])('%s', async (_ad, reply, expected) => {
    main.rpc.mockResolvedValue(reply)
    expect(await readDeletionInfo()).toEqual(expected)
    expect(main.rpc).toHaveBeenCalledWith('account_delete_info')
  })
  it('istemci fırlatırsa da internet yok sayılır', async () => {
    main.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await readDeletionInfo()).toEqual({ state: 'offline' })
  })
})

it.each([
  ['unavailable', 'hesap.sil.hata.yapilamiyor'],
  ['subscription', 'hesap.sil.hata.abonelik'],
  ['debt', 'hesap.sil.hata.borc'],
  ['offline', 'hesap.sil.hata.internet'],
] as const)('silinemiyorsa (%s) nedeni kendi metniyle yazar', (state, key) => {
  expect(deletionStateText(state)).toBe(text(key))
})

describe('silme', () => {
  it('şifre sınanır, silmeyi az önce şifreyle açılan oturum yapar', async () => {
    expect(await remove()).toEqual({ deleted: true })
    expect(next.signIn).toHaveBeenCalledWith({ email: 'a@b.co', password: ' Sifre123' })
    expect(verifier().rpc.mock.calls).toEqual([['delete_my_account']])
    expect(main.rpc).not.toHaveBeenCalled()
    expect(verifier().auth.signOut).not.toHaveBeenCalled() // oturum hesapla birlikte gitti
  })
  it('şifre yanlış → kutunun altına yazılır, silme istenmez, sınama oturumu kapanır', async () => {
    next.signIn.mockResolvedValue({ error: new AuthApiError('Invalid login credentials', 400, 'invalid_credentials') })
    expect(await remove()).toEqual({ deleted: false, onPassword: true, error: text('hesap.sil.hata.sifreHatali') })
    expect(next.rpc).not.toHaveBeenCalled()
    expect(verifier().auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
  it.each([
    ['internet yok', new AuthRetryableFetchError('Load failed', 0), 'hesap.hata.sunucuyaUlasilamadi'],
    ['çok deneme', new AuthApiError('Request rate limit reached', 429, 'over_request_rate_limit'), 'hesap.hata.cokFazlaDeneme'],
    ['tanınmayan ret', new AuthApiError('Database error', 500, 'unexpected_failure'), 'hesap.sil.hata.silinemedi'],
  ])('şifre sınanamadı (%s) → silme istenmez, nedeni yazar', async (_ad, error, key) => {
    next.signIn.mockResolvedValue({ error })
    expect(await remove()).toEqual({ deleted: false, error: text(key) })
    expect(next.rpc).not.toHaveBeenCalled()
  })
  it.each([
    ['abonelik', answer({ status: 'subscription' }), { error: 'hesap.sil.hata.abonelik' }],
    ['borç', answer({ status: 'debt' }), { error: 'hesap.sil.hata.borc' }],
    ['onayın süresi doldu', answer({ status: 'reauth' }), { onPassword: true, error: 'hesap.sil.hata.sureDoldu' }],
    ['tanınmayan yanıt', answer({ status: '?' }), { error: 'hesap.sil.hata.silinemedi' }],
    ['boş yanıt', answer(null), { error: 'hesap.sil.hata.silinemedi' }],
    ['veritabanı reddi', refusal('P0001'), { error: 'hesap.sil.hata.silinemedi' }],
    ['işlev canlıda yok', refusal('PGRST202'), { error: 'hesap.sil.hata.yapilamiyor' }],
  ])('sunucu silmedi (%s) → nedeni yazar, ikinci kez istenmez', async (_ad, reply, expected) => {
    next.rpc.mockResolvedValue(reply)
    expect(await remove()).toEqual({ deleted: false, ...expected, error: text(expected.error) })
    expect(next.rpc).toHaveBeenCalledTimes(1)
  })
  it('yanıt gelmedi → bir kez daha sorulur; silinmişse «silindi» denir', async () => {
    next.rpc.mockResolvedValueOnce(noAnswer)
    expect(await remove()).toEqual({ deleted: true })
    expect(next.rpc).toHaveBeenCalledTimes(2)
  })
  it('ikincisi de yanıtsız → «silinmiş olabilir»', async () => {
    next.rpc.mockResolvedValue(noAnswer)
    expect(await remove()).toEqual({ deleted: false, error: text('hesap.sil.hata.belirsiz') })
    expect(next.rpc).toHaveBeenCalledTimes(2)
  })
})

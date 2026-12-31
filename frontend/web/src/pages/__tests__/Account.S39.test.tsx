/**
 * 2.4.5 #39 · /hesap sayfası + şifre formu (GERÇEK sayfa, form, metin; sahte: `changePassword`, oturum bağlamı).
 */
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { MiniCizici, dugme, hepsi, metin, tek } from '../../__tests__/_miniRenderer'

const state = vi.hoisted(() => ({
  email: 'vet@ornek.test' as string | null,
  loading: false,
  requireAuth: null as unknown as ReturnType<typeof vi.fn>,
  change: null as unknown as Mock<(...a: unknown[]) => unknown>,
}))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ email: state.email, loading: state.loading }) }))
vi.mock('../../context/AuthModal', () => ({ useAuthModal: () => ({ requireAuth: state.requireAuth }) }))
vi.mock('../../lib/accountSecurity', () => ({ changePassword: (...a: unknown[]) => state.change(...a) }))

const i18n = (await import('../../i18n')).default
const Account = (await import('../Account')).default
const t = (k: string, o?: Record<string, unknown>) => i18n.t(k as never, o as never) as unknown as string

let c: MiniCizici
const draw = async () => {
  c = new MiniCizici()
  c.ciz(<Account />)
  await c.bosalt()
}
const box = (name: string) => tek(c.agac, (d) => d.props['data-testid'] === `sifre-${name}`, name)
const form = () => tek(c.agac, (d) => d.tip === 'form', 'form')
const errorOf = (name: string) => {
  const id = box(name).props['aria-describedby']
  return id ? metin(tek(c.agac, (d) => d.props.id === id, id)) : null
}
async function fill(current: string, next: string, repeat: string) {
  await c.yaz(box('current'), current)
  await c.yaz(box('next'), next)
  await c.yaz(box('repeat'), repeat)
}
beforeEach(async () => {
  state.email = 'vet@ornek.test'
  state.loading = false
  state.requireAuth = vi.fn()
  state.change = vi.fn(async () => ({ ok: true }))
  await draw()
})

describe('sayfa', () => {
  it('girişli: hangi hesap + öteki cihazlara ne olacağı yazar', () => {
    expect(metin(c.agac)).toContain('vet@ornek.test')
    expect(metin(c.agac)).toContain(t('hesap.sifre.digerCihazlar'))
  })
  it('girişsiz: form yok, düğme giriş penceresini «hesap» nedeniyle açar', async () => {
    state.email = null
    await draw()
    expect(hepsi(c.agac, (d) => d.tip === 'form')).toEqual([])
    expect(metin(c.agac)).toContain(t('hesap.sayfa.girisGerekli'))
    await c.tikla(dugme(c.agac, t('hesap.girisYap')))
    expect(state.requireAuth).toHaveBeenCalledWith(undefined, 'account')
  })
  it('oturum okunurken «giriş yapın» parlamaz', async () => {
    state.email = null
    state.loading = true
    await draw()
    expect(metin(c.agac)).not.toContain(t('hesap.sayfa.girisGerekli'))
    expect(metin(c.agac)).toContain(t('hesap.bekleyin'))
  })
  it('başka hesaba geçilince yazılanlar öteki hesaba taşınmaz', async () => {
    await fill('Eski1234', 'Yeni1234', 'Yeni1234')
    state.email = 'oteki@ornek.test'
    c.yenile()
    expect(box('current').props.value).toBe('')
  })
})

describe('form', () => {
  it('boş gönderim: her kutunun altında nedeni, sunucuya gidilmez', async () => {
    const e = await c.gonder(form())
    expect(e.preventDefault).toHaveBeenCalled()
    expect(errorOf('current')).toBe(t('hesap.sifre.hata.mevcutYaz'))
    expect(errorOf('next')).toBe(t('hesap.hata.sifreZayif', { aciklama: t('hesap.sifreKurali') }))
    expect(box('next').props['aria-invalid']).toBe(true)
    expect(state.change).not.toHaveBeenCalled()
  })
  it('tekrar farklı / yeni = mevcut: gidilmez; yazmaya başlayınca hata silinir', async () => {
    await fill('Eski1234', 'Yeni1234', 'Yeni12345')
    await c.gonder(form())
    expect(errorOf('repeat')).toBe(t('hesap.hata.sifrelerEslesmiyor'))
    expect(errorOf('current')).toBeNull()
    await fill('Eski1234', 'Eski1234', 'Eski1234')
    expect(errorOf('repeat')).toBeNull()
    await c.gonder(form())
    expect(errorOf('next')).toBe(t('hesap.hata.sifreAyni'))
    expect(state.change).not.toHaveBeenCalled()
  })
  it('geçerli: sürerken kilitli ve ikinci gönderim yok; bitince kutular boş, sonuç yazar', async () => {
    let finish!: (r: unknown) => void
    state.change = vi.fn(() => new Promise((r) => { finish = r }))
    await c.isaretleKutu(tek(c.agac, (d) => d.props.type === 'checkbox', 'göster'), true)
    expect(box('current').props.type).toBe('text')
    await fill(' Eski1234', 'Yeni1234', 'Yeni1234') // mevcut şifre aynen gider
    await c.gonder(form())
    await c.gonder(form())
    expect(state.change).toHaveBeenCalledTimes(1)
    expect(state.change).toHaveBeenCalledWith('vet@ornek.test', ' Eski1234', 'Yeni1234')
    expect(dugme(c.agac, t('hesap.bekleyin')).props.disabled).toBe(true)
    expect(box('next').props.disabled).toBe(true)
    finish({ ok: true })
    await c.bosalt()
    expect(metin(tek(c.agac, (d) => d.props.role === 'status', 'sonuç'))).toBe(t('hesap.sifre.degisti'))
    expect([box('current'), box('next'), box('repeat')].map((d) => [d.props.value, d.props.type])).toEqual([['', 'password'], ['', 'password'], ['', 'password']])
    await c.yaz(box('current'), 'x')
    expect(hepsi(c.agac, (d) => d.props.role === 'status')).toEqual([])
  })
  it.each([' Yeni1234', 'Yeni1234 '])('#Z1: boşlukla başlayan / biten yeni şifre (%j) sessizce kesilmez: nedeni yazar, gidilmez', async (next) => {
    await fill('Eski1234', next, next)
    await c.gonder(form())
    expect(errorOf('next')).toBe(t('hesap.hata.sifreBosluk'))
    expect(box('next').props.value).toBe(next)
    expect(state.change).not.toHaveBeenCalled()
  })
  it('mevcut şifre yanlış: o kutunun altında, yazılanlar durur, yeniden denenir', async () => {
    state.change = vi.fn(async () => ({ ok: false, field: 'current', error: 'YANLIŞ' }))
    await fill('Eski1234', 'Yeni1234', 'Yeni1234')
    await c.gonder(form())
    expect(errorOf('current')).toBe('YANLIŞ')
    expect(box('next').props.value).toBe('Yeni1234')
    await c.gonder(form())
    expect(state.change).toHaveBeenCalledTimes(2)
  })
  it.each([[{ ok: false, error: 'İNTERNET YOK' }, 'İNTERNET YOK'], [{ ok: false }, null]])('genel hata düğmenin üstünde yazar (%j)', async (result, expected) => {
    state.change = vi.fn(async () => result)
    await fill('Eski1234', 'Yeni1234', 'Yeni1234')
    await c.gonder(form())
    const alerts = hepsi(c.agac, (d) => d.props.role === 'alert')
    expect(alerts.map((d) => metin(d))).toEqual(expected ? [expected] : [])
  })
})

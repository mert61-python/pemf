/**
 * 2.4.5 Y808 · /hesap sayfasında hesap silme (GERÇEK sayfa, bölüm, metin; sahte: sunucuyla konuşan servis, oturum bağlamı).
 */
import { beforeEach, expect, it, vi, type Mock } from 'vitest'
import { MiniCizici, dugme, hepsi, metin, tek } from '../../__tests__/_miniRenderer'

type Fn = Mock<(...a: unknown[]) => unknown>
const state = vi.hoisted(() => ({ email: 'vet@ornek.test' as string | null })) as { email: string | null; signOut: Fn; info: Fn; remove: Fn }
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ email: state.email, loading: false, signOut: state.signOut }) }))
vi.mock('../../context/AuthModal', () => ({ useAuthModal: () => ({ requireAuth: vi.fn() }) }))
vi.mock('../../lib/accountSecurity', () => ({
  changePassword: vi.fn(),
  readDeletionInfo: () => state.info(),
  deleteAccount: (...a: unknown[]) => state.remove(...a),
  deletionStateText: (s: string) => `engel:${s}`,
}))

const i18n = (await import('../../i18n')).default
const Account = (await import('../Account')).default
const t = (k: string, o?: Record<string, unknown>) => i18n.t(k as never, o as never) as unknown as string

let c: MiniCizici
const section = () => tek(c.agac, (d) => d.props['data-testid'] === 'hesap-sil', 'silme bölümü')
const box = () => tek(c.agac, (d) => d.props['data-testid'] === 'hesap-sil-sifre', 'şifre')
const boxes = () => hepsi(c.agac, (d) => d.props['data-testid'] === 'hesap-sil-sifre')
const button = (key: string) => dugme([section()], t(key))
const alerts = () => hepsi([section()], (d) => d.props.role === 'alert').map((d) => metin(d))
const start = async () => {
  await c.tikla(button('hesap.sil.baslik'))
  await c.bosalt()
}
const submit = async () => {
  await c.gonder(section())
  await c.bosalt()
}
beforeEach(async () => {
  state.email = 'vet@ornek.test'
  state.signOut = vi.fn(async () => undefined)
  state.info = vi.fn(async () => ({ state: 'ready', credits: 0 }))
  state.remove = vi.fn(async () => ({ deleted: true }))
  c = new MiniCizici()
  c.ciz(<Account />)
  await c.bosalt()
})

it('kapalı başlar; açılınca ne silinir, ne kalır, geri alınamaz: şifreden önce okunur', async () => {
  expect(boxes()).toEqual([])
  expect(state.info).not.toHaveBeenCalled()
  await start()
  const text = metin(section())
  for (const k of ['uyari', 'silinenler', 'silinenBilgi', 'silinenAbonelik', 'silinenOturum', 'kalanlar', 'kalanKayit', 'kalanAd', 'kalanIz', 'kalanOdeme']) {
    expect(text).toContain(t(`hesap.sil.${k}`))
  }
  expect(text).toContain(t('hesap.sil.uyariMetin', { eposta: 'vet@ornek.test' }))
  expect(box().props.type).toBe('password')
})

it('kalan jeton varsa sayısı yazar', async () => {
  state.info = vi.fn(async () => ({ state: 'ready', credits: 7 }))
  await start()
  expect(metin(section())).toContain(t('hesap.sil.silinenJeton', { sayi: 7 }))
})

it('hesap kontrol edilirken düğme kapalı, şifre kutusu yok', async () => {
  let finish!: (r: unknown) => void
  state.info = vi.fn(() => new Promise((r) => { finish = r }))
  await start()
  expect(metin(section())).toContain(t('hesap.sil.kontrol'))
  expect(button('hesap.sil.onayla').props.disabled).toBe(true)
  expect(boxes()).toEqual([])
  await submit() // Enter pasif düğmeyi atlasa da
  expect(state.remove).not.toHaveBeenCalled()
  finish({ state: 'ready', credits: 0 })
  await c.bosalt()
  expect(alerts()).toEqual([]) // kutu yeni geldi, «şifrenizi yazın» hatasıyla açılmaz
})

it.each(['unavailable', 'subscription', 'debt'])('silinemiyor (%s): nedeni yazar, düğme kapalı, iptal açık', async (why) => {
  state.info = vi.fn(async () => ({ state: why }))
  await start()
  expect(alerts()).toEqual([`engel:${why}`])
  expect(button('hesap.sil.onayla').props.disabled).toBe(true)
  expect(button('hesap.sil.iptal').props.disabled).toBe(false)
  expect(hepsi([section()], (d) => d.tip === 'button')).toHaveLength(2)
})

it('internet yok: [Yeniden dene] baştan sorar', async () => {
  state.info = vi.fn(async () => ({ state: 'ready', credits: 0 })).mockResolvedValueOnce({ state: 'offline' } as never)
  await start()
  await c.tikla(button('hesap.sil.yenidenDene'))
  await c.bosalt()
  expect(alerts()).toEqual([])
  expect(button('hesap.sil.onayla').props.disabled).toBe(false)
})

it('şifre yazılmadan gitmez; yazınca hata silinir; çift gönderim tek istektir', async () => {
  state.remove = vi.fn(() => new Promise(() => {}))
  await start()
  await submit()
  expect(state.remove).not.toHaveBeenCalled()
  expect(alerts()).toEqual([t('hesap.sil.hata.sifreYaz')])
  await c.yaz(box(), 'Sifre123')
  expect(alerts()).toEqual([])
  await submit()
  await submit()
  expect(state.remove.mock.calls).toEqual([['vet@ornek.test', 'Sifre123']])
  expect(button('hesap.sil.iptal').props.disabled).toBe(true)
  expect(button('hesap.bekleyin').props.disabled).toBe(true)
})

it.each([
  [{ deleted: false, onPassword: true, error: 'YANLIŞ' }, true],
  [{ deleted: false, error: 'OLMADI' }, false],
])('silinmedi (%j): nedeni yazar, oturum açık kalır, yeniden denenir', async (result, onBox) => {
  state.remove = vi.fn(async () => result)
  await start()
  await c.yaz(box(), 'x')
  await submit()
  expect(alerts()).toEqual([result.error])
  expect(box().props['aria-invalid'] === true).toBe(onBox)
  expect(state.signOut).not.toHaveBeenCalled()
  await submit()
  expect(state.remove).toHaveBeenCalledTimes(2)
})

it('silindi: formlar gider, sonuç yazar, site oturumu kapanır; başka hesapla girilince sayfa olağan', async () => {
  await start()
  await c.yaz(box(), 'Sifre123')
  await submit()
  expect(state.signOut).toHaveBeenCalledTimes(1)
  const done = () => hepsi(c.agac, (d) => d.props.role === 'status').map((d) => metin(d))
  expect(done()).toEqual([t('hesap.sil.silindi')]) // çıkış sürerken de
  expect(hepsi(c.agac, (d) => d.tip === 'form')).toEqual([])
  state.email = null
  c.yenile()
  expect(done()).toEqual([t('hesap.sil.silindi')])
  state.email = 'yeni@ornek.test'
  c.yenile()
  expect(done()).toEqual([])
  expect(metin(c.agac)).toContain('yeni@ornek.test')
})

it('[İptal] kapatır; yeniden açılınca şifre kutusu boştur', async () => {
  await start()
  await c.yaz(box(), 'Sifre123')
  await c.tikla(button('hesap.sil.iptal'))
  expect(boxes()).toEqual([])
  await start()
  expect(box().props.value).toBe('')
})

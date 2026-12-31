/**
 * 2.4.5 Y839 · /admin: kim görür, her düğme hangi işlevi hangi değerle çağırır, ekrandaki değer yalnız sunucudan gelir, geç ve gelmeyen yanıt.
 * Gerçek sayfa, bölümler, çağrı katmanı ve metinler; sahte: Supabase istemcisi (aşağıdaki `server`), oturum, «sayfa bulunamadı».
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MiniCizici, dugme, hepsi, metin, tek, type Dugum } from '../../__tests__/_miniRenderer'

type Reply = { data?: unknown; error?: { code?: string; message?: string } | null }
const state = vi.hoisted(() => ({ session: null as { user: { id: string } } | null, loading: false, rpc: (() => {}) as (fn: string, args?: unknown) => unknown }))
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: (fn: string, args?: unknown) => state.rpc(fn, args) }, createVerifierClient: vi.fn() }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ session: state.session, loading: state.loading }) }))
vi.mock('../NotFound', () => ({ default: () => <h1>404</h1> }))

const i18n = (await import('../../i18n')).default
const Admin = (await import('../Admin')).default
const { RETRY_MS } = await import('../Admin')
const t = (k: string, o?: Record<string, unknown>) => i18n.t(k as never, o as never) as unknown as string

const doc = { title: '', focused: '', getElementById: (id: string) => ({ focus: () => { doc.focused = id } }) }
vi.stubGlobal('document', doc)

const NET: Reply = { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }
const catalog = {
  modules: [
    { code: 'seans', tr: 'Seans yönetimi', en: 'Session management', open_to_all: true },
    { code: 'on', tr: 'Ön değerlendirme', en: 'Preliminary assessment', open_to_all: false },
    { code: 'goruntu', tr: 'Klinik görüntüleme', en: 'Clinical imaging', open_to_all: false },
    { code: 'yara', tr: 'Yara kapanma', en: 'Wound closure', open_to_all: false },
  ],
  parts: [
    { code: 'landmark', module: 'on', tr: 'Yüz Ağrısı', en: 'Facial Pain' },
    { code: 'disease', module: 'on', tr: 'Hastalık', en: 'Disease' },
    { code: 'thermal', module: 'goruntu', tr: 'Termal', en: 'Thermal' },
    { code: 'scratch', module: 'yara', tr: 'Scratch', en: 'Scratch' },
  ],
  roles: [{ code: 'clinic_admin', tr: 'Klinik yöneticisi', en: 'Clinic administrator' }, { code: 'technician', tr: 'Teknisyen', en: 'Technician' }],
  permissions: [{ code: 'record.delete', tr: 'Kayıt silme', en: 'Delete records' }, { code: 'team.manage', tr: 'Ekip yönetimi', en: 'Manage the team' }],
}
const fresh = () => ({
  overview: {
    ok: true, lock: false, grace_days: 30, catalog,
    role_permissions: { clinic_admin: ['record.delete', 'team.manage'], technician: [] as string[] } as Record<string, string[]>,
    clinics: [
      { id: 'm', name: 'Mavi Klinik', active: true, members: 2, admins: ['ayse@ornek.test'], invites: 1, modules: [
        { code: 'seans', state: 'open', until: null, parts: null },
        { code: 'on', state: 'open', until: '2099-06-30', parts: null as string[] | null },
        { code: 'goruntu', state: 'expired', until: '2026-01-01', parts: ['thermal'] },
        { code: 'yara', state: 'none', until: null, parts: null },
      ] },
      { id: 'y', name: 'Yeşil Klinik', active: false, members: 0, admins: [] as string[], invites: 0, modules: [] },
    ],
  },
  teams: {
    m: {
      ok: true, modules: [{ code: 'seans', state: 'open' }, { code: 'on', state: 'open' }, { code: 'goruntu', state: 'expired' }], parts: ['landmark', 'disease'],
      members: [
        { user_id: 'u1', email: 'ayse@ornek.test', name: 'Ayşe', role: 'clinic_admin', modules: null as string[] | null, parts: null as string[] | null, exceptions: {} },
        { user_id: 'u2', email: 'tekin@ornek.test', name: null, role: 'technician', modules: ['goruntu'], parts: ['landmark', 'thermal'], exceptions: { 'record.delete': true } as Record<string, boolean> },
      ],
      invites: [
        { id: 'i1', email: 'gelen@ornek.test', role: 'technician', expires: '2027-01-14T10:00:00Z', invited_by: 'Ayşe' },
        { id: 'i2', email: 'bizden@ornek.test', role: 'technician', expires: '2027-01-14T10:00:00Z', invited_by: null },
      ],
    },
    y: { ok: true, modules: [], parts: [], members: [], invites: [] },
  } as Record<string, any>,
  log: { ok: true, items: [] as unknown[], next: null as number | null },
})
let server: ReturnType<typeof fresh>
let calls: [string, any][]
/** İşlev adı → yanıt (değer, söz ya da işlev); yoksa olağan yanıt. */
let on: Record<string, unknown>
let c: MiniCizici

const changes = () => calls.filter(([fn]) => !['my_access', 'admin_overview', 'admin_team_get', 'admin_log'].includes(fn))
const text = () => metin(c.agac)
const notice = () => metin(tek(c.agac, (d) => d.props['aria-live'] === 'polite', 'ileti alanı'))
const byId = (id: string) => tek(c.agac, (d) => d.props['data-testid'] === id, id)
const within = (d: Dugum) => [d]
const inputs = (d: Dugum) => hepsi(within(d), (x) => x.tip === 'input')
/** Görünen yazısı `label` ile başlayan düğme (ardından ekran okuyucuya özel ad gelebilir). */
const button = (label: string, scope?: Dugum, n = 0) => {
  const found = hepsi(scope ? within(scope) : c.agac, (d) => d.tip === 'button' && metin(d).startsWith(label))
  if (!found[n]) throw new Error(`düğme yok: ${label}`)
  return found[n]
}
const pick = async (id: string) => c.yaz(hepsi(c.agac, (d) => d.tip === 'select')[0], id)
const openTab = async (id: string) => c.tikla(tek(c.agac, (d) => d.props.id === `bolum-${id}`, id))
const box = (scope: Dugum, name: string) => {
  const label = tek(within(scope), (d) => d.tip === 'label' && metin(d).startsWith(name), name)
  return inputs(label)[0]
}
async function draw() {
  c = new MiniCizici()
  c.ciz(<Admin />)
  await c.bosalt()
}

beforeEach(() => {
  server = fresh()
  calls = []
  on = {}
  doc.title = ''
  state.session = { user: { id: 'p1' } }
  state.loading = false
  state.rpc = async (fn, args: any) => {
    calls.push([fn, args])
    if (fn in on) {
      const r = on[fn]
      return structuredClone(await (typeof r === 'function' ? r(args) : r))
    }
    const data: Record<string, unknown> = {
      my_access: { is_platform_admin: true },
      admin_overview: server.overview,
      admin_team_get: server.teams[args?.p_clinic],
      admin_log: server.log,
    }
    return { data: structuredClone(data[fn] ?? { ok: true, changed: true }), error: null }
  }
})
afterEach(async () => {
  c.sokHepsi()
  vi.useRealTimers()
  await i18n.changeLanguage('tr')
})

describe('kim görür', () => {
  it('girişsiz: bulunamadı, sunucuya hiç sorulmaz', async () => {
    state.session = null
    await draw()
    expect(text()).toBe('404')
    expect(calls).toEqual([])
  })
  it.each([
    ['yönetici olmayan', { data: { is_platform_admin: false }, error: null }],
    ['SQL canlıda yok', { data: null, error: { code: 'PGRST202', message: '' } }],
  ])('%s: bulunamadı; yönetim işlevi çağrılmaz, başlık değişmez', async (_ad, r) => {
    on.my_access = r
    await draw()
    expect(text()).toBe('404')
    expect(calls.map(([fn]) => fn)).toEqual(['my_access'])
    expect(doc.title).toBe('')
  })
  it('oturum ya da yanıt beklenirken ne «bulunamadı» ne yönetim yazar', async () => {
    state.loading = true
    state.session = null
    await draw()
    expect(text()).toBe('')
    state.loading = false
    state.session = { user: { id: 'p1' } }
    on.my_access = new Promise(() => {})
    c.yenile()
    await c.bosalt()
    expect(text()).toBe('')
  })
  it('yönetici: sayfa ve kendi başlığı, dil değişince başlık da', async () => {
    await draw()
    expect(text()).toContain('Yönetim')
    expect(doc.title).toBe('Yönetim — PEMF Vet')
    await i18n.changeLanguage('en')
    await c.bosalt()
    expect(doc.title).toBe('Administration — PEMF Vet')
    expect(text()).toContain('Clinic modules')
  })
  it('yanıt gelmediyse bulunamadı; sonra kendiliğinden yeniden sorar ve açılır', async () => {
    vi.useFakeTimers()
    on.my_access = NET
    await draw()
    expect(text()).toBe('404')
    delete on.my_access
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    await c.bosalt()
    expect(text()).toContain('Yönetim')
  })
  it('hesap değişince eski yanıt sayılmaz; geç gelen eski yanıt da açmaz', async () => {
    let late!: (r: Reply) => void
    on.my_access = new Promise((r) => { late = r })
    await draw()
    on.my_access = { data: { is_platform_admin: false }, error: null }
    state.session = { user: { id: 'baska' } }
    c.yenile()
    await c.bosalt()
    expect(text()).toBe('404')
    late({ data: { is_platform_admin: true }, error: null })
    await c.bosalt()
    expect(text()).toBe('404')
    delete on.my_access
    state.session = { user: { id: 'p1' } }
    c.yenile()
    await c.bosalt()
    expect(text()).toContain('Yönetim')
    on.my_access = new Promise(() => {})
    state.session = { user: { id: 'baska' } } // yeni hesabın yanıtı gelene dek öncekinin sayfası durmaz
    c.yenile()
    expect(text()).toBe('')
    state.session = null
    c.yenile()
    expect(text()).toBe('404')
    expect(doc.title).toBe('Sayfa bulunamadı — PEMF Vet')
  })
})

describe('genel durum', () => {
  it('okunurken yazar; okunamazsa nedeni yazar, «Yenile» düzeltir', async () => {
    let done!: (r: Reply) => void
    on.admin_overview = new Promise((r) => { done = r })
    await draw()
    expect(text()).toContain(t('admin.okunuyor'))
    done(NET)
    await c.bosalt()
    expect(text()).toContain(t('hesap.hata.sunucuyaUlasilamadi'))
    expect(text()).not.toContain(t('admin.okunuyor'))
    delete on.admin_overview
    await c.tikla(button('Yenile'))
    expect(text()).not.toContain(t('hesap.hata.sunucuyaUlasilamadi'))
    expect(text()).toContain('Mavi Klinik')
  })
  it('kilidin durumu: kapalı / açık + ek süre', async () => {
    await draw()
    expect(text()).toContain(t('admin.kilitKapali'))
    server.overview.lock = true
    await c.tikla(button('Yenile'))
    expect(text()).toContain(t('admin.kilitAcik', { gun: 30 }))
  })
  it('ok tuşları, Home ve End bölümler arasında gezer, odak da gider; başka tuşa karışmaz', async () => {
    await draw()
    const key = async (id: string, k: string) => {
      const prevent = vi.fn()
      tek(c.agac, (d) => d.props.id === `bolum-${id}`, id).props.onKeyDown({ key: k, preventDefault: prevent })
      await c.bosalt()
      return prevent.mock.calls.length
    }
    const selected = () => hepsi(c.agac, (d) => d.props.role === 'tab' && d.props['aria-selected']).map((d) => d.props.id)
    expect(await key('clinics', 'ArrowLeft')).toBe(1)
    expect([selected(), doc.focused]).toEqual([['bolum-log'], 'bolum-log'])
    await key('log', 'ArrowRight')
    expect(selected()).toEqual(['bolum-clinics'])
    await key('clinics', 'End')
    expect(selected()).toEqual(['bolum-log'])
    await key('log', 'Home')
    expect(selected()).toEqual(['bolum-clinics'])
    expect(await key('clinics', 'a')).toBe(0)
    expect(hepsi(c.agac, (d) => d.props.role === 'tab').map((d) => d.props.tabIndex)).toEqual([0, -1, -1, -1, -1, -1])
  })
})

describe('değişikliğin sonucu sunucudan yazılır', () => {
  beforeEach(async () => {
    await draw()
    await openTab('roles')
  })
  const cell = () => hepsi(c.agac, (d) => d.tip === 'input')[1] // Kayıt silme × Teknisyen
  const ask = async (x = cell()) => { x.props.onChange(); await c.bosalt() }
  const flip = async () => {
    const label = cell().props.checked ? t('admin.rol.kaldir') : t('admin.rol.ver')
    await ask()
    await c.tikla(button(label))
  }

  it('yanıttan önce kutu değişmez, ikinci değişiklik gitmez; yanıttan sonra yeniden okunan değer yazar', async () => {
    let done!: (r: Reply) => void
    on.admin_set_role_permission = new Promise((r) => { done = r })
    await flip()
    expect(cell().props).toMatchObject({ checked: false, disabled: true })
    expect(notice()).toContain(t('admin.bekleyin'))
    await ask()
    expect(button(t('admin.rol.ver')).props.disabled).toBe(true)
    await c.tikla(button(t('admin.rol.ver')))
    expect(changes()).toEqual([['admin_set_role_permission', { p_role: 'technician', p_permission: 'record.delete', p_allowed: true }]])
    server.overview.role_permissions.technician = ['record.delete']
    done({ data: { ok: true, changed: true }, error: null })
    await c.bosalt()
    expect(cell().props).toMatchObject({ checked: true, disabled: false })
    expect(notice()).toContain('Kaydedildi: Teknisyen, Kayıt silme')
    await flip()
    expect(changes()[1][1].p_allowed).toBe(false)
  })
  it('zaten öyleyse «kaydedildi» demez', async () => {
    on.admin_set_role_permission = { data: { ok: true, changed: false }, error: null }
    await flip()
    expect(notice()).toContain('Değişen bir şey yok')
  })
  it('ret: nedeni yazar, kutu eski hâlinde; ileti kapatılır', async () => {
    on.admin_set_role_permission = { data: { ok: false, code: 'last_admin' }, error: null }
    await flip()
    expect(notice()).toContain(`Teknisyen, Kayıt silme: ${t('admin.ret.sonYonetici')}`)
    expect(cell().props.checked).toBe(false)
    await c.tikla(button(t('admin.iletiyiKapat')))
    expect(notice()).toBe('')
  })
  it('yanıt gelmedi ama yazılmış: ekranda sunucudaki son durum, ileti «kaydedildi» demez', async () => {
    on.admin_set_role_permission = () => { server.overview.role_permissions.technician = ['record.delete']; return NET }
    await flip()
    expect(notice()).toContain(t('admin.hata.yanitYok'))
    expect(cell().props.checked).toBe(true)
  })
  it('hiçbir yanıt yok: bilinmiyor der · yazıldı ama okunamadı: ikisini de söyler', async () => {
    on.admin_overview = NET
    on.admin_set_role_permission = NET
    await flip()
    expect(notice()).toContain(t('admin.hata.belirsiz'))
    delete on.admin_set_role_permission
    await flip()
    expect(notice()).toContain('Kaydedildi')
    expect(notice()).toContain(t('admin.hata.okunamadi'))
  })
  it('kutu önce sorar: kimi etkilediği yazar; vazgeçince çağrı gitmez, odak kutuya döner', async () => {
    const box = () => hepsi(c.agac, (d) => d.tip === 'input')[0] // Kayıt silme × Klinik yöneticisi (izni var)
    await ask(box())
    expect(changes()).toEqual([])
    expect(box().props.checked).toBe(true)
    expect(text()).toContain(t('admin.rol.kaldirSorusu', { rol: 'Klinik yöneticisi', izin: 'Kayıt silme' }))
    expect(button(t('admin.vazgec')).dom.odak).toBe(1)
    await c.tikla(button(t('admin.vazgec')))
    expect(text()).not.toContain('kaldırılsın mı?')
    expect([changes(), doc.focused]).toEqual([[], 'rol-clinic_admin-record.delete'])
    await ask(box())
    await c.tikla(button(t('admin.rol.kaldir')))
    expect(changes()).toEqual([['admin_set_role_permission', { p_role: 'clinic_admin', p_permission: 'record.delete', p_allowed: false }]])
    expect(notice()).toContain('Kaydedildi: Klinik yöneticisi, Kayıt silme')
  })
  it('izin verirken de sorar; başka kutuya basınca soru ona geçer, eski ileti sorunun üstünde kalmaz', async () => {
    await flip()
    expect(notice()).not.toBe('')
    await ask()
    expect(notice()).toBe('')
    expect(text()).toContain(t('admin.rol.verSorusu', { rol: 'Teknisyen', izin: 'Kayıt silme' }))
    await ask(hepsi(c.agac, (d) => d.tip === 'input')[0])
    expect(text()).not.toContain('verilsin mi?')
    expect(text()).toContain('Klinik yöneticisi rolünden «Kayıt silme» izni kaldırılsın mı?')
    await ask(hepsi(c.agac, (d) => d.tip === 'input')[2])
    expect(hepsi(c.agac, (d) => d.props.role === 'group').map((d) => d.props['aria-label'])).toEqual([
      t('admin.rol.kaldirSorusu', { rol: 'Klinik yöneticisi', izin: 'Ekip yönetimi' }),
    ])
  })
  it('sorarken izin başka yerden değişirse onaylanan, sorulan değişikliktir', async () => {
    await ask()
    server.overview.role_permissions.technician = ['record.delete']
    await c.tikla(button('Yenile'))
    expect(cell().props.checked).toBe(true)
    await c.tikla(button(t('admin.rol.ver')))
    expect(changes()[0][1].p_allowed).toBe(true)
  })
  it('bölüm değişince ileti kalkar', async () => {
    await flip()
    await openTab('clinics')
    expect(notice()).toBe('')
  })
  it('önce istenen okuma sonra gelirse yenisinin üstüne yazılmaz', async () => {
    let late!: (r: Reply) => void
    on.admin_overview = new Promise((r) => { late = r })
    void button('Yenile').props.onClick()
    delete on.admin_overview
    server.overview.role_permissions.technician = ['record.delete']
    await c.tikla(button('Yenile'))
    expect(cell().props.checked).toBe(true)
    late({ data: { ...server.overview, role_permissions: { clinic_admin: [], technician: [] } }, error: null })
    await c.bosalt()
    expect(cell().props.checked).toBe(true)
  })
})

describe('klinikler', () => {
  beforeEach(draw)
  const row = (id: string) => byId(`klinik-${id}`)

  it('satır: durum, yönetici, sayılar (herkese açık modül sayılmaz)', () => {
    expect(metin(row('m'))).toMatch(/Etkin.*ayse@ornek\.test.*Çalışan: 2.*Bekleyen çağrı: 1.*Açık modül: 1/)
    expect(metin(row('y'))).toContain(t('admin.klinik.yoneticisiz'))
    expect(metin(row('y'))).toContain('Kapalı')
  })
  it('arama: ad ve yönetici e-postası; büyük harf ve Türkçe harf ayrımı yok', async () => {
    const search = tek(c.agac, (d) => d.props.type === 'search', 'arama')
    const found = () => hepsi(c.agac, (d) => d.tip === 'h3').map(metin)
    await c.yaz(search, 'YESIL')
    expect(found()).toEqual(['Yeşil Klinik'])
    await c.yaz(search, ' AYSE@ ')
    expect(found()).toEqual(['Mavi Klinik'])
    expect(text()).toContain('2 klinikten 1 tanesi')
    await c.yaz(search, 'KLİNİK')
    expect(found()).toHaveLength(2)
  })
  it('klinik yokken arama kutusu yerine bilgi', async () => {
    server.overview.clinics = []
    await c.tikla(button('Yenile'))
    expect(text()).toContain(t('admin.klinik.yok'))
    expect(hepsi(c.agac, (d) => d.props.type === 'search')).toEqual([])
  })
  it('kurma: eklendi / çağrıldı ayrı yazar, kutular boşalır; reddedilince dolu kalır', async () => {
    const fill = async () => {
      const [name, email] = inputs(byId('klinik-kur'))
      await c.yaz(name, '  Deniz ')
      await c.yaz(email, ' d@ornek.test ')
      const e = await c.gonder(byId('klinik-kur'))
      expect(e.preventDefault).toHaveBeenCalled()
    }
    const values = () => inputs(byId('klinik-kur')).map((d) => d.props.value)
    on.admin_clinic_create = { data: { ok: true, admin: 'added' }, error: null }
    await fill()
    expect(changes()[0]).toEqual(['admin_clinic_create', { p_name: 'Deniz', p_admin_email: 'd@ornek.test' }])
    expect(notice()).toContain(t('admin.klinik.kuruldu', { ad: 'Deniz', eposta: 'd@ornek.test' }))
    expect(values()).toEqual(['', ''])
    on.admin_clinic_create = { data: { ok: true, admin: 'invited' }, error: null }
    await fill()
    expect(notice()).toContain('14 günlük çağrı')
    on.admin_clinic_create = { data: { ok: false, code: 'already_member' }, error: null }
    await fill()
    expect(notice()).toContain(`Deniz: ${t('admin.klinik.zatenVar')}`) // ne yapılacağını söyler; olağan cümle bunu yazmıyordu
    expect(notice()).not.toContain(t('admin.ret.zatenUye'))
    expect(values()).toEqual(['  Deniz ', ' d@ornek.test '])
    on.admin_clinic_create = { data: { ok: false, code: 'platform_admin_cannot_join' }, error: null }
    await fill()
    expect(notice()).toContain(t('admin.ret.platformYoneticisi'))
    on.admin_clinic_create = { data: null, error: null } // boş yanıt: kod yok
    await fill()
    expect(notice()).toContain(t('admin.ret.bilinmiyor', { kod: '?' }))
  })
  it('kapatma önce sorar: vazgeçince çağrı yok, odak gider ve döner; onayda kapatır; soru eski iletiyi kaldırır', async () => {
    const start = () => button(t('admin.klinik.kapat'), row('m'))
    await c.tikla(button(t('admin.klinik.ac'), row('y')))
    expect(changes()).toEqual([['admin_clinic_set_active', { p_clinic: 'y', p_active: true }]])
    expect(notice()).toContain('Yeşil Klinik')
    expect(start().dom.odak).toBe(0) // açılışta odak çalmaz
    await c.tikla(start())
    expect(notice()).toBe('')
    expect(metin(row('m'))).toContain(t('admin.klinik.kapatSorusu', { ad: 'Mavi Klinik' }))
    expect(button(t('admin.vazgec'), row('m')).dom.odak).toBe(1)
    await c.tikla(button(t('admin.vazgec'), row('m')))
    expect(start().dom.odak).toBe(1)
    expect(changes()).toHaveLength(1)
    await c.tikla(start())
    await c.tikla(button(t('admin.klinik.kapat'), row('m')))
    expect(changes()[1]).toEqual(['admin_clinic_set_active', { p_clinic: 'm', p_active: false }])
  })
  it('ad değiştirme: kaydedince kapanır, reddedilince açık kalır, vazgeçilir', async () => {
    const open = () => c.tikla(button(t('admin.klinik.adiDegistir'), row('m')))
    await open()
    expect(inputs(byId('klinik-ad'))[0].props.value).toBe('Mavi Klinik')
    await c.yaz(inputs(byId('klinik-ad'))[0], ' Lacivert ')
    on.admin_clinic_rename = { data: { ok: false, code: 'invalid_value' }, error: null }
    await c.gonder(byId('klinik-ad'))
    expect(inputs(byId('klinik-ad'))[0].props.value).toBe(' Lacivert ')
    on.admin_clinic_rename = () => { server.overview.clinics[0].name = 'Lacivert'; return { data: { ok: true, changed: true }, error: null } }
    await c.gonder(byId('klinik-ad'))
    expect(changes().at(-1)).toEqual(['admin_clinic_rename', { p_clinic: 'm', p_name: 'Lacivert' }])
    expect(metin(row('m'))).toContain('Lacivert')
    await open()
    await c.tikla(button(t('admin.vazgec'), row('m')))
    expect(hepsi(c.agac, (d) => d.props['data-testid'] === 'klinik-ad')).toEqual([])
  })
  it('satırdan o kliniğin modüllerine ve kullanıcılarına geçilir', async () => {
    await c.tikla(button(t('admin.klinik.modulleri'), row('m')))
    expect(byId('modul-on')).toBeTruthy()
    await openTab('clinics')
    await c.tikla(button(t('admin.klinik.kisileri'), row('m')))
    expect(calls.at(-1)).toEqual(['admin_team_get', { p_clinic: 'm' }])
    expect(byId('kisi-u1')).toBeTruthy()
  })
})

describe('klinik modülleri', () => {
  beforeEach(async () => {
    await draw()
    await openTab('modules')
  })
  const row = (code: string) => byId(`modul-${code}`)
  const date = (code: string) => inputs(row(code))[0]
  const last = () => changes().at(-1)![1]

  it('klinik seçilmeden modül yok; kapalı klinik seçicide belli', async () => {
    expect(text()).toContain(t('admin.secici.once'))
    expect(text()).toContain('Yeşil Klinik (kapalı)')
    await pick('m')
    expect(text()).not.toContain(t('admin.secici.once'))
  })
  it('herkese açık modülde düğme yok', async () => {
    await pick('m')
    expect(metin(row('seans'))).toContain('Herkese açık')
    expect(hepsi(within(row('seans')), (d) => d.tip === 'button')).toEqual([])
  })
  it('alınmamış: boş kutu süresiz açar, tarihli kutu o güne kadar; düğme hangisi olduğunu söyler', async () => {
    await pick('m')
    await c.tikla(button(t('admin.modul.suresizAc'), row('yara')))
    expect(last()).toEqual({ p_clinic: 'm', p_module: 'yara', p_open: true, p_until: null })
    await c.yaz(date('yara'), '2027-03-01')
    await c.tikla(button(t('admin.modul.tariheKadarAc'), row('yara')))
    expect(last().p_until).toBe('2027-03-01')
  })
  it('süresi bitmişte eski gün önerilmez ve kapatma düğmesi yok', async () => {
    await pick('m')
    expect(date('goruntu').props.value).toBe('')
    expect(metin(row('goruntu'))).toContain('Süresi bitti (1 Ocak 2026)')
    expect(metin(row('goruntu'))).not.toContain(t('admin.modul.kapat'))
  })
  it('açık modül: gün değişmeden kaydedilmez; değişince kaydeder, boşaltınca süresiz yapar', async () => {
    await pick('m')
    expect(button(t('admin.modul.gunuKaydet'), row('on')).props.disabled).toBe(true)
    await c.yaz(date('on'), '2099-12-31')
    await c.tikla(button(t('admin.modul.gunuKaydet'), row('on')))
    expect(last()).toMatchObject({ p_open: true, p_until: '2099-12-31' })
    await c.yaz(date('on'), '')
    await c.tikla(button(t('admin.modul.suresizYap'), row('on')))
    expect(last()).toMatchObject({ p_open: true, p_until: null })
  })
  it('yarım yazılan tarih «süresiz» sayılmaz: çağrı gitmez, ne eksik yazar', async () => {
    await pick('m')
    date('yara').dom.validity = { badInput: true }
    await c.tikla(button(t('admin.modul.suresizAc'), row('yara')))
    expect(changes()).toEqual([])
    expect(notice()).toContain(t('admin.modul.tarihEksik'))
  })
  it('kapatma sorar, kutudaki tarih gitmez; kapanınca kutudaki kaydedilmemiş tarih silinir', async () => {
    server.overview.clinics[0].modules[1].until = null as unknown as string
    await pick('m')
    await c.tikla(button('Yenile'))
    await c.yaz(date('on'), '2020-01-01')
    await c.tikla(button(t('admin.modul.kapat'), row('on')))
    expect(metin(row('on'))).toContain('Mavi Klinik için Ön değerlendirme kapatılsın mı?')
    on.admin_set_clinic_module = () => {
      Object.assign(server.overview.clinics[0].modules[1], { state: 'closed', until: '2026-12-31' })
      return { data: { ok: true, changed: true }, error: null }
    }
    await c.tikla(button(t('admin.modul.kapat'), row('on')))
    expect(last()).toEqual({ p_clinic: 'm', p_module: 'on', p_open: false, p_until: null })
    expect(metin(row('on'))).toContain('Kapatıldı (31 Aralık 2026)')
    expect(date('on').props.value).toBe('')
  })
})

describe('klinik analizleri', () => {
  beforeEach(async () => {
    await draw()
    await openTab('parts')
    await pick('m')
  })
  const pack = (code: string) => byId(`paket-${code}`)
  const last = () => changes().at(-1)![1]

  it('üç kayıt biçimi ayrı gider: null = hepsi, [] = hiçbiri, dolu = seçilenler', async () => {
    const save = () => button(t('admin.liste.kaydet'), pack('on'))
    expect(metin(pack('on'))).toContain(t('admin.analiz.hepsiAcik'))
    expect([save().props.disabled, button(t('admin.analiz.hepsiniAc'), pack('on')).props.disabled]).toEqual([true, true])
    await c.isaretleKutu(box(pack('on'), 'Hastalık'), false)
    expect(metin(pack('on'))).toContain(t('admin.liste.kaydedilmedi'))
    on.admin_set_clinic_parts = (a: any) => { server.overview.clinics[0].modules[1].parts = a.p_parts; return { data: { ok: true, changed: true }, error: null } }
    await c.tikla(save())
    expect(last()).toEqual({ p_clinic: 'm', p_module: 'on', p_parts: ['landmark'] })
    expect(metin(pack('on'))).toContain('Seçili: 1 / 2')
    await c.tikla(button(t('admin.analiz.hicbiri'), pack('on')))
    expect(last().p_parts).toEqual([])
    expect(metin(pack('on'))).toContain(t('admin.analiz.hicbiriAcik'))
    expect(button(t('admin.analiz.hicbiri'), pack('on')).props.disabled).toBe(true)
    expect(inputs(pack('on')).map((d) => d.props.checked)).toEqual([false, false])
    await c.tikla(button(t('admin.analiz.hepsiniAc'), pack('on')))
    expect(last().p_parts).toBeNull()
  })
  it('işaretleri tek tek kaldırıp kaydetmek «hepsi» SAYILMAZ', async () => {
    await c.isaretleKutu(box(pack('on'), 'Hastalık'), false)
    await c.isaretleKutu(box(pack('on'), 'Yüz Ağrısı'), false)
    await c.tikla(button(t('admin.liste.kaydet'), pack('on')))
    expect(last().p_parts).toEqual([])
  })
  it('ret olursa seçim ekranda kalır ama «kaydedilmedi» yazar; işaret geri alınınca kaydet kapanır', async () => {
    on.admin_set_clinic_parts = { data: { ok: false, code: 'not_found' }, error: null }
    await c.isaretleKutu(box(pack('on'), 'Hastalık'), false)
    await c.tikla(button(t('admin.liste.kaydet'), pack('on')))
    expect(box(pack('on'), 'Hastalık').props.checked).toBe(false)
    expect(metin(pack('on'))).toContain(t('admin.liste.kaydedilmedi'))
    await c.isaretleKutu(box(pack('on'), 'Hastalık'), true)
    expect(button(t('admin.liste.kaydet'), pack('on')).props.disabled).toBe(true)
  })
  it('açık olmayan pakette «açık» denmez; alınmamış pakette seçim yok; analizsiz modül listede yok', () => {
    expect(metin(pack('goruntu'))).toContain(t('admin.analiz.bekliyor'))
    expect(metin(pack('goruntu'))).toContain(`✓ ${t('admin.analiz.secili')}`)
    expect(metin(pack('goruntu'))).not.toContain(`✓ ${t('admin.analiz.acik')}`)
    expect(metin(pack('on'))).not.toContain(t('admin.analiz.bekliyor'))
    expect(metin(pack('yara'))).toContain(t('admin.analiz.alinmamis'))
    expect(inputs(pack('yara'))).toEqual([])
    expect(hepsi(c.agac, (d) => d.props['data-testid'] === 'paket-seans')).toEqual([])
  })
})

describe('kullanıcılar', () => {
  beforeEach(async () => {
    await draw()
    await openTab('users')
  })
  const card = (id = 'u2') => byId(`kisi-${id}`)
  const last = () => changes().at(-1)

  it('klinik seçilince okunur; okunurken ve okunamayınca yazar', async () => {
    expect(calls.some(([fn]) => fn === 'admin_team_get')).toBe(false)
    let done!: (r: Reply) => void
    on.admin_team_get = new Promise((r) => { done = r })
    await pick('m')
    expect(text()).toContain(t('admin.okunuyor'))
    done(NET)
    await c.bosalt()
    expect(text()).toContain(t('hesap.hata.sunucuyaUlasilamadi'))
    expect(text()).not.toContain(t('admin.okunuyor'))
    delete on.admin_team_get
    await c.tikla(button('Yenile'))
    expect(card()).toBeTruthy()
  })
  it('önce seçilen klinik geç gelirse sonra seçilenin üstüne yazılmaz', async () => {
    let late!: (r: Reply) => void
    on.admin_team_get = (a: any) => (a.p_clinic === 'm' ? new Promise((r) => { late = r }) : { data: server.teams.y, error: null })
    await pick('m')
    await pick('y')
    expect(text()).toContain(t('admin.kisi.yok'))
    late({ data: server.teams.m, error: null })
    await c.bosalt()
    expect(text()).toContain(t('admin.kisi.yok'))
    expect(text()).not.toContain('tekin@ornek.test')
  })
  it('klinik değişince eski kliniğin çalışanları yeni okunana dek ekranda KALMAZ; seçim kaldırılınca geç gelen hata yazmaz', async () => {
    await pick('m')
    expect(text()).toContain('tekin@ornek.test')
    let late!: (r: Reply) => void
    on.admin_team_get = new Promise((r) => { late = r })
    await pick('y')
    expect(text()).not.toContain('tekin@ornek.test')
    expect(text()).toContain(t('admin.okunuyor'))
    await pick('')
    late(NET)
    await c.bosalt()
    expect(text()).not.toContain(t('hesap.hata.sunucuyaUlasilamadi'))
  })
  it('üç işaret: verilmiş · klinikte var, verilmemiş · klinikte yok (seçilemez); herkese açık modül listede yok', async () => {
    server.teams.m.members[1].modules = ['on']
    await pick('m')
    const line = (name: string) => metin(tek(within(card()), (d) => d.tip === 'label' && metin(d).startsWith(name), name))
    expect(line('Ön değerlendirme')).toContain('✓ Verilmiş')
    expect(line('Hastalık')).toContain('✕ Klinikte var, verilmemiş')
    expect(line('Klinik görüntüleme')).toContain('– Klinikte yok') // süresi bitmiş
    expect(box(card(), 'Klinik görüntüleme').props).toMatchObject({ disabled: true, checked: false })
    expect(line('Scratch')).toContain('– Klinikte yok')
    expect(box(card(), 'Termal').props).toMatchObject({ disabled: true, checked: false }) // kişide yazılı, klinikte açık değil
    expect(metin(card())).not.toContain('Seans yönetimi')
    expect(metin(card())).toContain('Modül: 1')
    expect(metin(card('u1'))).toContain(`Modül: ${t('admin.kisi.tamami')}`)
  })
  it('modül verilir; klinikte süresi bitmiş ama verilmiş olan listeden SİLİNMEZ', async () => {
    await pick('m')
    expect(metin(card())).toContain(`Modül: ${t('admin.kisi.hicbiri')}`)
    await c.isaretleKutu(box(card(), 'Ön değerlendirme'), true)
    await c.tikla(button(t('admin.liste.kaydet'), card()))
    expect(last()).toEqual(['admin_team_set_modules', { p_clinic: 'm', p_user: 'u2', p_modules: ['on', 'goruntu'] }])
    expect(notice()).toContain('tekin@ornek.test, Modülleri')
  })
  it('kliniğin tamamına dön = null, hiçbirini verme = []; analizler ayrı işlevle', async () => {
    await pick('m')
    await c.tikla(button(t('admin.kisi.tamaminaDon'), card()))
    expect(last()![1].p_modules).toBeNull()
    await c.tikla(button(t('admin.kisi.hicbiriniVerme'), card()))
    expect(last()![1].p_modules).toEqual([])
    await c.isaretleKutu(box(card(), 'Hastalık'), true)
    await c.tikla(button(t('admin.liste.kaydet'), card(), 1))
    expect(last()).toEqual(['admin_team_set_parts', { p_clinic: 'm', p_user: 'u2', p_parts: ['landmark', 'disease', 'thermal'] }])
    await c.tikla(button(t('admin.kisi.tamaminaDon'), card(), 1))
    expect(last()![1].p_parts).toBeNull()
  })
  it('rol: seçince değil, kaydedince değişir', async () => {
    await pick('m')
    const select = () => tek(within(card()), (d) => d.tip === 'select', 'rol')
    const save = () => button(t('admin.kisi.roluKaydet'), card())
    expect(save().props.disabled).toBe(true)
    await c.yaz(select(), 'clinic_admin')
    expect(changes()).toEqual([])
    await c.tikla(save())
    expect(last()).toEqual(['admin_team_set_role', { p_clinic: 'm', p_user: 'u2', p_role: 'clinic_admin' }])
    expect(notice()).toContain('Klinik yöneticisi')
  })
  it('izin: rolden mi kişiye özel mi yazar; açar, kapatır, rolündekine döner', async () => {
    await pick('m')
    const row = (id: string, code: string) => tek(within(card(id)), (d) => d.props['data-testid'] === `izin-${code}`, code)
    expect(metin(row('u2', 'record.delete'))).toContain('Açık, bu kişiye özel')
    expect(metin(row('u2', 'team.manage'))).toContain('Kapalı, rolünden')
    expect(metin(row('u1', 'team.manage'))).toContain('Açık, rolünden')
    await c.tikla(button(t('admin.kisi.izinKapat'), row('u2', 'record.delete')))
    expect(last()).toEqual(['admin_set_user_permission', { p_user: 'u2', p_permission: 'record.delete', p_allowed: false }])
    await c.tikla(button(t('admin.kisi.izinRoluneDon'), row('u2', 'record.delete')))
    expect(last()![1].p_allowed).toBeNull()
    await c.tikla(button(t('admin.kisi.izinAc'), row('u2', 'team.manage')))
    expect(last()![1].p_allowed).toBe(true)
    expect(metin(row('u1', 'team.manage'))).not.toContain(t('admin.kisi.izinRoluneDon'))
  })
  it('kişiye özel izni olan çıkarılırken soru onların da silineceğini söyler', async () => {
    await pick('m')
    await c.tikla(button(t('admin.kisi.cikar'), card()))
    expect(metin(card())).toContain(`${t('admin.kisi.cikarSorusu', { kisi: 'tekin@ornek.test' })} Kişiye özel izinleri de silinir (Kayıt silme: açık)`)
  })
  it('çıkarma sorar, sonra çıkarır', async () => {
    await pick('m')
    await c.tikla(button(t('admin.kisi.cikar'), card('u1')))
    expect(changes()).toEqual([])
    expect(metin(card('u1'))).toContain(t('admin.kisi.cikarSorusu', { kisi: 'Ayşe' }))
    expect(metin(card('u1'))).not.toContain('Kişiye özel izinleri de')
    await c.tikla(button(t('admin.kisi.cikar'), card('u1')))
    expect(last()).toEqual(['admin_team_remove', { p_clinic: 'm', p_user: 'u1' }])
  })
  it('çağrı: seçilen rolle gider, kutu boşalır, reddedilince kalır; bekleyen çağrı geri alınır', async () => {
    await pick('m')
    const form = () => byId('kisi-cagir')
    await c.yaz(inputs(form())[0], ' yeni@ornek.test ')
    await c.yaz(tek(within(form()), (d) => d.tip === 'select', 'rol'), 'technician')
    on.admin_team_invite = { data: { ok: false, code: 'too_many_invites' }, error: null }
    await c.gonder(form())
    expect(notice()).toContain('50 bekleyen çağrı')
    on.admin_team_invite = { data: { ok: false, code: 'already_member' }, error: null }
    await c.gonder(form())
    expect(notice()).toContain(t('admin.ret.zatenUye'))
    expect(inputs(form())[0].props.value).toBe(' yeni@ornek.test ')
    delete on.admin_team_invite
    await c.gonder(form())
    expect(last()).toEqual(['admin_team_invite', { p_clinic: 'm', p_email: 'yeni@ornek.test', p_role: 'technician' }])
    expect(inputs(form())[0].props.value).toBe('')
    const row = (email: string) => metin(tek(c.agac, (d) => d.tip === 'li' && metin(d).startsWith(email), email))
    expect(row('gelen@ornek.test')).toContain('gelen@ornek.test · Teknisyen · son gün 14 Ocak 2027Çağıran: Ayşe')
    expect(row('bizden@ornek.test')).not.toContain('Çağıran')
    await c.tikla(button(t('admin.cagri.geriAl')))
    expect(last()).toEqual(['admin_team_invite_cancel', { p_clinic: 'm', p_invite: 'i1' }])
  })
})

describe('kayıt', () => {
  const entry = (id: number, x = {}) => ({
    id, at: '2026-12-31T16:00:00Z', actor: 'p1', actor_email: `kayit${id}@ornek.test`, action: 'clinic_active', ok: true, code: null, clinic: 'Mavi Klinik',
    user_id: null, email: null, subject: null, before: { active: true }, after: { active: false }, ...x,
  })
  const rows = () => hepsi(c.agac, (d) => d.tip === 'tr').slice(1).map((d) => metin(d))
  beforeEach(draw)

  it('boşken yazar; okunamazsa nedenini yazar, «boş» demez', async () => {
    await openTab('log')
    expect(calls.at(-1)).toEqual(['admin_log', { p_limit: 50, p_before: null }])
    expect(text()).toContain(t('admin.kayit.yok'))
    await openTab('clinics')
    on.admin_log = NET
    await openTab('log')
    expect(text()).toContain(t('hesap.hata.sunucuyaUlasilamadi'))
    expect(text()).not.toContain(t('admin.kayit.yok'))
  })
  it('önce → sonra, ret nedeni; daha eskisi alta eklenir, bitince düğme gider', async () => {
    server.log = { ok: true, items: [entry(9), entry(8, { ok: false, code: 'last_admin' })], next: 8 }
    await openTab('log')
    expect(rows()[0]).toContain('Klinik durumuMavi KlinikEtkin → Kapalı')
    expect(rows()[0]).not.toContain('Reddedildi')
    expect(rows()[1]).toContain(`Reddedildi: ${t('admin.ret.sonYonetici')}`)
    server.log = { ok: true, items: [entry(7)], next: null }
    await c.tikla(button(t('admin.kayit.dahaEski')))
    expect(calls.at(-1)![1].p_before).toBe(8)
    expect(rows().map((r) => /kayit\d/.exec(r)![0])).toEqual(['kayit9', 'kayit8', 'kayit7'])
    expect(text()).not.toContain(t('admin.kayit.dahaEski'))
  })
  it('«Yenile» kaydı da baştan okur; o sırada beklenen eski sayfa eklenmez', async () => {
    server.log = { ok: true, items: [entry(9)], next: 9 }
    await openTab('log')
    let late!: (r: Reply) => void
    on.admin_log = (a: any) => (a.p_before ? new Promise((r) => { late = r }) : { data: { ok: true, items: [entry(10)], next: 10 }, error: null })
    await c.tikla(button(t('admin.kayit.dahaEski')))
    expect(text()).toContain(t('admin.okunuyor'))
    await c.tikla(button('Yenile'))
    late({ data: { ok: true, items: [entry(1)], next: null }, error: null })
    await c.bosalt()
    expect(rows().map((r) => /kayit\d+/.exec(r)![0])).toEqual(['kayit10'])
    expect(text()).not.toContain(t('admin.okunuyor'))
  })
})

describe('düğme adları', () => {
  it('aynı yazılı düğmeler ekran okuyucuya kimin olduğunu söyler; kutuların etiketi var', async () => {
    await draw()
    await openTab('users')
    await pick('m')
    const names = hepsi(c.agac, (d) => d.tip === 'button').map(metin)
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
    for (const d of hepsi(c.agac, (x) => (x.tip === 'input' && x.props.type !== 'checkbox') || x.tip === 'select')) {
      expect(hepsi(c.agac, (l) => l.tip === 'label' && l.props.htmlFor === d.props.id)).toHaveLength(1)
    }
    expect(dugme(c.agac, `${t('admin.cagri.geriAl')}: gelen@ornek.test`)).toBeTruthy()
  })
})

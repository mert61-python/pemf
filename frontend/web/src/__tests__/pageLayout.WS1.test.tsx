/**
 * WS1 · LISTE 1, 17, 20, 24–31 — sayfa yapısı (GERÇEK bileşenler, sunucu tarafı çizim): tek h1, atlamayan başlık sırası, adlı menüler,
 * görünen yazı = okunan ad, kabin sorusu, içindekiler, SSS kümeleri.
 * Renk karşıtlığı ve yazı tipi kuralları: frontend/web/tests/test_site_appearance_WS1.py (vitest `index.css`i okuyamıyor).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import INDEX_HTML from '../../index.html?raw'
import { EN, TR } from './_sourceText'

vi.stubGlobal('document', { documentElement: { lang: '' }, title: '', querySelector: () => null })
const { createElement } = await import('react')
const { renderToString } = await import('react-dom/server')
const { MemoryRouter } = await import('react-router-dom')
const i18n = (await import('../i18n')).default
const App = (await import('../App')).default
const { ADDONS, COMPANY, FAQ, FAQ_KUMELERI, LEGAL_DOCS } = await import('../config')

const ciz = (yol: string) => renderToString(createElement(MemoryRouter, { initialEntries: [yol] }, createElement(App))).replace(/<!-- -->/g, '')
const duz = (h: string) => h.replace(/<[^>]*>/g, '').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
const YOLLAR = ['/', '/features', '/pricing', '/download', '/support', '/odeme', '/giris', '/kayit', '/sifre-sifirla', '/hesap', '/boyle-sayfa-yok', ...LEGAL_DOCS.map((d) => `/${d.slug}`)]

afterEach(async () => {
  await i18n.changeLanguage('tr')
})

describe('her sayfada', () => {
  for (const yol of YOLLAR) {
    it(`${yol}: tek h1, başlık düzeyi atlamaz, menüler adlı, içeriğe geç bağlantısı`, () => {
      const h = ciz(yol)
      const ana = h.slice(h.indexOf('<main'), h.indexOf('</main>'))
      const duzeyler = [...ana.matchAll(/<h([1-6])[ >]/g)].map((m) => +m[1])
      expect(duzeyler.filter((d) => d === 1)).toHaveLength(1)
      duzeyler.forEach((d, i) => expect(d, `${i}. başlık (${duzeyler})`).toBeLessThanOrEqual((duzeyler[i - 1] ?? 0) + 1))
      const menuler = [...h.matchAll(/<nav([^>]*)>/g)].map((m) => /aria-label="([^"]+)"/.exec(m[1])?.[1])
      expect(menuler.length).toBeGreaterThanOrEqual(3)
      expect(menuler).not.toContain(undefined)
      expect(new Set(menuler).size, String(menuler)).toBe(menuler.length)
      expect(h).toMatch(/<a class="atla" href="#icerik">İçeriğe geç<\/a>/)
      expect(h).toMatch(/<main id="icerik" tabindex="-1"/i)
    })
    it(`${yol}: yazısı olan düğme / bağlantıda ayrı okunan ad yok (WCAG 2.5.3); dil düğmesi görünen adı İÇERİR`, () => {
      for (const m of ciz(yol).matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
        const ad = /aria-label="([^"]+)"/.exec(m[2])?.[1]
        const yazi = duz(m[3]).trim()
        if (ad && yazi) expect(ad).toContain(yazi)
      }
    })
  }
})

describe('fiyat sayfası', () => {
  it('ek özellikler ızgarasında sütun sayısı = eklenti sayısı (satırda boş yer / tek kalan kutu olmaz)', () => {
    const [, izgara, sonrasi] = /<div data-testid="eklentiler" class="([^"]*)">([\s\S]*?)<\/section>/.exec(ciz('/pricing'))!
    expect(sonrasi.match(/<h3>/g)).toHaveLength(ADDONS.length)
    expect(izgara.match(/grid-cols-(\d+)/g)).toEqual([`grid-cols-${ADDONS.length}`])
  })
})

describe('kabin gerektiği baştan söylenir (LISTE 1)', () => {
  for (const yol of ['/', '/download', '/features']) {
    it(`${yol}: yedi bobinli kabin + bize yazın (sitedeki e-posta), iki dilde`, async () => {
      for (const [dil, k] of [['tr', TR], ['en', EN]] as const) {
        await i18n.changeLanguage(dil)
        const h = ciz(yol)
        expect(duz(h)).toContain(k['ortak.kabinGerekir'].replace('{{baglanti}}', k['indirme.haberBaglanti']))
        expect(h).toContain(`href="mailto:${COMPANY.email}?subject=${encodeURIComponent(k['ortak.kabinKonu'])}"`)
      }
    })
  }
  it('SSS: üç küme, ilk soru kabin; her soru sayfada tam bir kez', () => {
    const h = ciz('/support').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    expect(FAQ_KUMELERI.map((k) => FAQ.filter((f) => f.kume === k).length)).toEqual([6, 3, 6])
    expect(FAQ[0].q).toBe('Kabin gerekiyor mu?')
    expect(FAQ[0].a).toContain(COMPANY.email)
    const yerler = FAQ_KUMELERI.flatMap((k) => FAQ.filter((f) => f.kume === k)).map((f) => {
      expect(h.split(`>${f.q}<`), f.q).toHaveLength(2)
      return h.indexOf(`>${f.q}<`)
    })
    expect(yerler).toEqual([...yerler].sort((a, b) => a - b))
  })
})

describe('yasal sayfalar (LISTE 19, 20, 28) — metin aynı, görünüm yeni', () => {
  for (const d of LEGAL_DOCS) {
    it(`${d.slug}: içindekiler belgenin bütün bölümlerini AYNI sırayla ve çalışan adresle listeler`, () => {
      const h = ciz(`/${d.slug}`)
      const ana = h.slice(h.indexOf('<main'), h.indexOf('</main>'))
      const bolumler = [...ana.matchAll(/<h2 id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => [m[1], duz(m[2])])
      const liste = [...ana.matchAll(/<a href="#([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], duz(m[2])])
      expect(bolumler.length).toBeGreaterThan(3)
      expect(liste).toEqual(bolumler)
      expect(new Set(bolumler.map((b) => b[0])).size).toBe(bolumler.length)
    })
  }
  it('çerez politikasında analitik çerez cümlesi yok (Y767 madde 5); öteki çerez türleri duruyor', () => {
    const h = duz(ciz('/cerez-politikasi'))
    expect(h).not.toMatch(/[Aa]nalitik çerez/)
    expect(h).toContain('Zorunlu çerezler:')
    expect(h).toContain('İşlevsel çerezler:')
    expect(JSON.stringify(EN)).not.toMatch(/[Aa]nalytics cookies/)
  })
})

describe('yazı tipi ve dış kaynak (LISTE 31)', () => {
  it('sayfa başında dış betik / yazı tipi / stil adresi yok; lisans dosyası yazı tipinin yanında', () => {
    const govde = INDEX_HTML.replace(/<!--[\s\S]*?-->/g, '')
    expect([...govde.matchAll(/<(?:script|link)[^>]*(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1])).toEqual(['https://pemf-vet-web.vercel.app/'])
    expect(Object.keys(import.meta.glob('../assets/fonts/LICENSE-Roboto.txt', { query: '?raw' }))).toHaveLength(1)
  })
})

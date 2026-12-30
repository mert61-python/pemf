/** WS3: program görüntüsü iki boyda sunulur; tarayıcı ekranına yeteni seçer. Dosyaların gerçek eni pytest'te (`test_site_appearance_WS1.py`). */
import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('document', { documentElement: { lang: '' }, title: '', querySelector: () => null })
const { createElement } = await import('react')
const { renderToString } = await import('react-dom/server')
const { MemoryRouter } = await import('react-router-dom')
const { dilSec } = await import('../../i18n')
const { EkranGorseli } = await import('../PageParts')
const App = (await import('../../App')).default

const DOSYALAR = new Set(Object.keys(import.meta.glob('/public/app-screens/**/*')).map((y) => y.replace('/public', '')))
const ciz = (yol: string) => renderToString(createElement(MemoryRouter, { initialEntries: [yol] }, createElement(App)))
const etiketler = (h: string) => [...h.matchAll(/<img[^>]*app-screens[^>]*>/g)].map((m) => m[0])

describe('program görüntüsü · ekrana yeten boy', () => {
  it('ölçü ve `loading` adresten önce yazılır (tarayıcı tam boyu indirmeye başlamasın)', () => {
    const h = renderToString(createElement(EkranGorseli, { ad: 'cat', en: 1100, boy: 616, sizes: '50vw', alt: 'x' }))
    const sira = ['loading="lazy"', 'sizes="50vw"', 'srcSet="/app-screens/tr/cat-800.webp 800w, /app-screens/tr/cat.webp 1100w"', 'src="/app-screens/tr/cat.webp"'].map((o) => h.indexOf(o))
    expect(sira.every((k) => k > 0), h).toBe(true)
    expect(sira).toEqual([...sira].sort((a, b) => a - b))
    expect(h.match(/ src="/g)).toHaveLength(1)
  })

  it('iki dilde, iki sayfada her görüntünün iki boyu da var ve sayfadaki eni bildirilmiş', async () => {
    for (const dil of ['tr', 'en'] as const) {
      await dilSec(dil)
      const hepsi = ['/', '/features'].flatMap((y) => etiketler(ciz(y)))
      expect(hepsi).toHaveLength(13)
      for (const e of hepsi) {
        const adaylar = [...(e.match(/srcSet="([^"]+)"/)?.[1] ?? '').matchAll(/(\S+) (\d+)w/g)]
        expect(adaylar, e).toHaveLength(2)
        for (const [, yol] of adaylar) expect(DOSYALAR.has(yol) && yol.startsWith(`/app-screens/${dil}/`), yol).toBe(true)
        expect(adaylar[1][2]).toBe(e.match(/ width="(\d+)"/)?.[1])
        expect(e).toMatch(/sizes="[^"]+px/)
      }
    }
    await dilSec('tr')
  })
})

/** WS1 · LISTE 22–23 — sayfa başına başlık / açıklama taşıyan HTML üretimi (`vite.config.ts` derleme sonunda çağırır). */
import { describe, expect, it } from 'vitest'
import INDEX_HTML from '../../../index.html?raw'
import VERCEL from '../../../vercel.json?raw'
import VITE_YAPISI from '../../../vite.config.ts?raw'
import { EN, TR } from '../../__tests__/_sourceText'
import { LEGAL_DOCS } from '../../config'
import bulunamadi from '../../i18n/tr/notFound.json'
import hesap from '../../i18n/tr/account.json'
import icerik from '../../i18n/tr/content.json'
import ortak from '../../i18n/tr/common.json'
import { KATALOG_DOSYALARI, YASAL_ANAHTARLAR, katalogCevirmeni, sayfaDosyalari, sayfaHtmlUret } from '../pageHtml'
import { BILINEN_YOLLAR, type Cevir, SITE_KOKU, sayfaAciklamasi, sayfaMetasiHesapla } from '../pageMeta'

const kataloglar = { ortak, icerik, hesap, bulunamadi }
const DISKTEKI = import.meta.glob('../../i18n/tr/*.json', { eager: true, import: 'default' }) as Record<string, unknown>
const dosyalar = sayfaDosyalari(INDEX_HTML, kataloglar)
const al = (h: string, d: RegExp) => d.exec(h)?.[1]
const yasal = (s: string) => LEGAL_DOCS.find((d) => d.slug === s)?.title

describe('sayfa başına HTML', () => {
  it('bilinen her yol + her yasal belge için dosya; ana sayfa ve 404 için yok', () => {
    expect([...dosyalar.keys()].sort()).toEqual([...BILINEN_YOLLAR.slice(1).map((y) => `${y.slice(1)}/index.html`), ...LEGAL_DOCS.map((d) => `${d.slug}/index.html`)].sort())
  })
  it('yasal başlık anahtarları config ile eş (tek yerde değişirse kırmızı)', () => {
    const t = katalogCevirmeni(kataloglar)
    expect(Object.entries(YASAL_ANAHTARLAR).map(([s, k]) => [s, t(k)])).toEqual(LEGAL_DOCS.map((d) => [d.slug, d.title]))
  })
  it('üretilen etiketler çalışma anındaki meta ile AYNI; gövde ve betik değişmez', () => {
    const t = katalogCevirmeni(kataloglar)
    for (const [yol, h] of dosyalar) {
      const adres = `/${yol.replace('/index.html', '')}`
      const m = sayfaMetasiHesapla(adres, 'tr', t, yasal)
      expect(al(h, /<title>([^<]*)</), yol).toBe(m.baslik)
      expect(al(h, /name="description"\s+content="([^"]*)"/), yol).toBe(m.aciklama)
      expect(al(h, /property="og:title"\s+content="([^"]*)"/), yol).toBe(m.baslik)
      expect(al(h, /name="twitter:title"\s+content="([^"]*)"/), yol).toBe(m.baslik)
      expect(al(h, /rel="canonical" href="([^"]*)"/), yol).toBe(SITE_KOKU + adres)
      expect(al(h, /property="og:url"\s+content="([^"]*)"/), yol).toBe(SITE_KOKU + adres)
      expect(h.slice(h.indexOf('<body>'))).toBe(INDEX_HTML.slice(INDEX_HTML.indexOf('<body>')))
    }
  })
  it('özel karakter kaçışlanır; beklenen etiket yoksa ya da anahtar yoksa derleme DURUR', () => {
    const m = { ...sayfaMetasiHesapla('/features', 'tr', katalogCevirmeni(kataloglar), yasal), baslik: 'A & "B" <c>' }
    expect(al(sayfaHtmlUret(INDEX_HTML, m, 'x'), /<title>([^<]*)</)).toBe('A &amp; &quot;B&quot; &lt;c>')
    expect(() => sayfaHtmlUret(INDEX_HTML.replace('rel="canonical"', 'rel="yok"'), m, 'x')).toThrow(/beklenen etiket yok/)
    expect(() => sayfaHtmlUret('<title>a</title><title>b</title>', m, 'x')).toThrow(/beklenen etiket yok/)
    expect(() => katalogCevirmeni(kataloglar)('ortak.yok.boyle')).toThrow(/ortak\.yok\.boyle/)
  })
  it('derlemenin okuduğu katalog dosyaları diskte VAR ve aynı içeriği verir (29-12: dosyalar İngilizce ada geçince derleme düştü)', () => {
    const okunan = Object.fromEntries(Object.entries(KATALOG_DOSYALARI).map(([ad, dosya]) => [ad, DISKTEKI[`../../i18n/tr/${dosya}.json`]]))
    expect(okunan).toEqual(kataloglar)
    expect([...sayfaDosyalari(INDEX_HTML, okunan)]).toEqual([...dosyalar])
    expect(VITE_YAPISI).toContain('Object.entries(KATALOG_DOSYALARI).map(([ad, dosya]) => [ad, katalog(dosya)])')
  })
  it('derleme eklentiyi çağırır; yönlendirme kuralı kök sayfaya düşmeye devam eder', () => {
    expect(VITE_YAPISI).toMatch(/plugins: \[react\(\), tailwindcss\(\), sayfaHtmlEklentisi\]/)
    expect(VERCEL).toContain('"destination": "/index.html"')
  })
})

describe('sayfa başına açıklama', () => {
  const cevir = (k: Record<string, string>): Cevir => (a, o) => k[a].replace(/\{\{(\w+)\}\}/g, (_, n: string) => String(o?.[n]))
  it('asıl sayfaların hepsi FARKLI cümle; iki dilde de 60–200 harf', () => {
    for (const k of [TR, EN]) {
      const c = ['/', '/features', '/pricing', '/download', '/support', '/odeme', '/giris', '/kayit', '/sifre-sifirla', '/hesap', '/kvkk', '/gizlilik'].map((y) => sayfaAciklamasi(y, cevir(k), yasal))
      expect(new Set(c).size).toBe(c.length)
      for (const s of c.slice(0, 5)) expect(s.length, s).toBeGreaterThan(60)
      for (const s of c) expect(s.length, s).toBeLessThanOrEqual(200)
    }
  })
  it('bilinmeyen yol genel açıklamayı alır', () => {
    expect(sayfaAciklamasi('/boyle-sayfa-yok', cevir(TR), yasal)).toBe(TR['ortak.sayfa.aciklama'])
  })
})

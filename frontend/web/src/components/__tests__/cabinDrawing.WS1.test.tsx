/**
 * WS1 · Y767 madde 2 — kabin çizimi ve sitede ALAN HARİTASI YOK. Depo HERKESE AÇIK: çizimde yalnız ekran koordinatı durur; ölçü birimi,
 * alan değeri ya da renk skalası girerse KIRMIZI.
 */
import { describe, expect, it, vi } from 'vitest'
import KABIN_SRC from '../CabinDrawing.tsx?raw'
import { EN, TR } from '../../__tests__/_sourceText'

vi.stubGlobal('document', { documentElement: { lang: '' }, title: '', querySelector: () => null })
const { createElement } = await import('react')
const { renderToString } = await import('react-dom/server')
const { dilSec } = await import('../../i18n')
const CabinDrawing = (await import('../CabinDrawing')).default
const LauncherMock = (await import('../LauncherMock')).default
const h = renderToString(createElement(CabinDrawing))
const sade = renderToString(createElement(CabinDrawing, { sade: true }))

const SAYFA_KAYNAKLARI = import.meta.glob(['../../pages/*.tsx', '../*.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const EKRANLAR = Object.keys(import.meta.glob('/public/app-screens/**/*'))

describe('kabin çizimi', () => {
  it('yedi bobin, 1–7 numaralı, her biri bir kez', () => {
    expect([...h.matchAll(/<text[^>]*>(\d+)<\/text>/g)].map((m) => +m[1]).sort()).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
  it('erişilebilir adı var ve çizimle aynı şeyi söyler', () => {
    expect(h).toContain('role="img"')
    expect(h).toContain(`aria-label="${TR['ana.kabin.cizimAciklamasi']}"`)
    expect(TR['ana.kabin.cizimAciklamasi']).toMatch(/[Yy]edi bobin/)
    expect(EN['ana.kabin.cizimAciklamasi']).toMatch(/seven-coil/)
  })
  it('bütün koordinatlar tuvalin içinde (numara rozetleri kırpılmaz)', () => {
    const [x0, y0, en, boy] = /viewBox="([^"]+)"/.exec(h)![1].split(' ').map(Number)
    for (const m of h.matchAll(/<circle[^>]* cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)) {
      const [x, y, r] = m.slice(1).map(Number)
      expect(x - r).toBeGreaterThanOrEqual(x0)
      expect(y - r).toBeGreaterThanOrEqual(y0)
      expect(x + r).toBeLessThanOrEqual(x0 + en)
      expect(y + r).toBeLessThanOrEqual(y0 + boy)
    }
  })
  it('`sade` (başlatıcı maketi): aynı yedi bobin, numarasız ve ekran okuyucuya kapalı — sayfada ikinci bir "kabin çizimi" okunmaz', () => {
    expect(sade.match(/class="kabin-bobin"/g)).toHaveLength(7)
    expect(sade).not.toMatch(/<text|<circle|role=|aria-label=/)
    expect(sade).toMatch(/<svg[^>]* aria-hidden="true"[^>]*kabin-sade/)
    expect(h).not.toMatch(/aria-hidden|kabin-sade/)
  })
  it('ölçü birimi, alan değeri ve renk skalası YOK', () => {
    expect(KABIN_SRC).not.toMatch(/\d\s*(cm|mm|mT|µT|Hz)\b/)
    expect(KABIN_SRC).not.toMatch(/Gradient|#[0-9a-fA-F]{3,8}\b|rgba?\(|oklch\(/)
    expect(h).not.toMatch(/<(linearGradient|radialGradient|image|rect)/)
  })
})

describe('başlatıcı maketi', () => {
  it('dil düğmesinde SAYFANIN dili seçili görünür (İngilizce pencerede "Türkçe" seçili kalmaz)', async () => {
    const secili = () => [...renderToString(createElement(LauncherMock)).matchAll(/<span class="maket-secili[^"]*" lang="(\w+)">/g)].map((m) => m[1])
    expect(secili()).toEqual(['tr'])
    await dilSec('en')
    expect(secili()).toEqual(['en'])
    await dilSec('tr')
  })
})

describe('sitede alan haritası yok', () => {
  it('hiçbir sayfa metni alan değeri ya da "alan şurada güçlü" sözü taşımaz', () => {
    for (const [dil, k] of [['tr', TR], ['en', EN]] as const) {
      const alanli = Object.entries(k).filter(([a, v]) => /^(ana|ozellikler|ekranlar)\./.test(a) && /\bmT\b|alan haritası|field map|kesiti|cross-section/i.test(String(v)))
      expect(alanli, dil).toEqual([])
    }
  })
  it('program görüntüleri TANIMLI kümeden (yeni görüntü bakılmadan giremez) ve iki dilde de var', () => {
    const adlar = ['aipro', 'cards', 'cat', 'demo', 'experiment', 'history', 'manual', 'saved', 'session', 'session-phone']
    const kucuk = (a: string) => (a === 'session' ? 960 : a === 'session-phone' ? 300 : 800)
    const dosyalar = ['en', 'tr'].flatMap((d) => adlar.flatMap((a) => [`${d}/${a}.webp`, `${d}/${a}-${kucuk(a)}.webp`]))
    expect(EKRANLAR.map((y) => y.replace('/public/app-screens/', '')).sort()).toEqual(dosyalar.sort())
    const kullanilan = new Set(Object.values(SAYFA_KAYNAKLARI).flatMap((s) => [...s.matchAll(/(?:EkranGorseli\s+ad="|\{ ad: ')([\w-]+)["']/g)].map((m) => m[1])))
    expect([...kullanilan].sort()).toEqual(adlar)
  })
})

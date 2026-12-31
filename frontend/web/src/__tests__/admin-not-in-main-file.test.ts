/**
 * 2.4.5 İNC DB-7 · siteyi gezen, yönetim sayfasının kodunu ve yazılarını İNDİRMEZ. Gerçek paketleyiciyle ölçülür (bellekte; diske yazmaz):
 * kaynakta `import()` yazması yetmez, yazılar başka bir yoldan ana dosyaya girebilir (`i18n/resources.ts` iki dilini de taşıyordu).
 */
import { fileURLToPath } from 'node:url'
import { build, type Rollup } from 'vite'
import { beforeAll, describe, expect, it } from 'vitest'
import enAdmin from '../i18n/en/admin.json'
import { enKaynak, trKaynak } from '../i18n/resources'
import trAdmin from '../i18n/tr/admin.json'

const root = fileURLToPath(new URL('../..', import.meta.url))
let first = ''
let later = ''

beforeAll(async () => {
  const out = (await build({
    root, configFile: false, logLevel: 'silent',
    plugins: [{ name: 'no-css', enforce: 'pre', load: (id) => (id.endsWith('.css') ? '' : null) }],
    build: { write: false, minify: false, copyPublicDir: false, rollupOptions: { input: `${root}src/main.tsx` } },
  })) as Rollup.RollupOutput
  const chunks = new Map(out.output.filter((o) => o.type === 'chunk').map((o) => [o.fileName, o]))
  const main = new Set([...chunks.values()].filter((o) => o.isEntry).map((o) => o.fileName))
  for (const name of main) for (const next of chunks.get(name)!.imports) main.add(next)
  for (const [name, o] of chunks) {
    if (main.has(name)) first += o.code
    else later += o.code
  }
}, 60_000)

const values = (o: object): string[] => Object.values(o).flatMap((v) => (typeof v === 'string' ? [v] : values(v)))
const rest = [trKaynak, enKaynak].flatMap((k) => values(Object.fromEntries(Object.entries(k).filter(([name]) => name !== 'admin')))).join('\n')
/** Yalnız yönetim sayfasında geçen, tırnaksız ve rastlantıyla bulunmayacak uzunluktaki yazılar. */
const own = [...values(trAdmin), ...values(enAdmin)].filter((v) => v.length >= 15 && !/["'`\\]/.test(v) && !rest.includes(v))

describe('ana dosya', () => {
  it('yönetim yazılarının ve kodunun hiçbirini taşımaz; ölçüm kör değil', () => {
    expect(own.length).toBeGreaterThan(150)
    expect(first).toContain(trKaynak.bulunamadi.baslik)
    expect(own.filter((v) => first.includes(v))).toEqual([])
    expect(first).not.toMatch(/admin_overview|is_platform_admin/)
  })
  it('hepsi sayfanın kendi dosyasında iner', () => {
    expect(own.filter((v) => !later.includes(v))).toEqual([])
    expect(later).toContain('admin_overview')
  })
})

/**
 * SAYFA BAŞINA HTML (WS1 · LISTE 23) — site tek sayfa uygulamasıdır: arama motoru ve paylaşım önizlemesi, JS çalışmadan her adreste
 * ANA SAYFANIN başlığını görüyordu. Derleme bitince bilinen her yol için `dist/<yol>/index.html` üretilir: gövde ve betikler aynı,
 * yalnız başlık / açıklama / canonical / paylaşım başlığı o sayfanındır (hesap `pageMeta.ts` — çalışma anıyla TEK kaynak).
 * Barındırıcı dosyayı önce bulur, bulamazsa eskisi gibi kök `index.html`e düşer → yönlendirme düzeni değişmez.
 * Derleme betiğinden (`vite.config.ts`) çağrılır: i18n / config İÇE AKTARILMAZ, katalog dışarıdan verilir.
 */
import { BILINEN_YOLLAR, type Cevir, type PageMeta, sayfaMetasiHesapla } from './pageMeta.ts'

/** Yasal belge adresi → başlık anahtarı. `config.LEGAL_DOCS` ile eş (kapı: pageHtml.WS1.test.ts). */
export const YASAL_ANAHTARLAR: Readonly<Record<string, string>> = {
  'mesafeli-satis': 'icerik.yasal.mesafeliSatis',
  'on-bilgilendirme': 'icerik.yasal.onBilgilendirme',
  'iptal-iade': 'icerik.yasal.iptalIade',
  kvkk: 'hesap.kayit.kvkk',
  gizlilik: 'hesap.kayit.gizlilik',
  'cerez-politikasi': 'icerik.yasal.cerez',
  'kullanim-sartlari': 'hesap.kayit.kullanimSartlari',
}

/** Başlıklarda geçen ad alanı → `src/i18n/tr/<dosya>.json`. Derleme betiği yalnız bunları okur; dosya adı değişirse kapı: pageHtml.WS1.test.ts. */
export const KATALOG_DOSYALARI: Readonly<Record<string, string>> = {
  ortak: 'common',
  icerik: 'content',
  hesap: 'account',
  bulunamadi: 'notFound',
}

/** Katalog nesnesinden (`{ ortak: {...}, icerik: {...} }`) küçük çevirmen; olmayan anahtar derlemeyi DURDURUR (sessiz boş başlık yok). */
export function katalogCevirmeni(kataloglar: Record<string, unknown>): Cevir {
  return (anahtar, secenek) => {
    const deger = anahtar.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], kataloglar)
    if (typeof deger !== 'string') throw new Error(`[pageHtml] katalogda olmayan anahtar: "${anahtar}"`)
    return deger.replace(/\{\{(\w+)\}\}/g, (_, ad: string) => String(secenek?.[ad]))
  }
}

const kacis = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Şablondaki TEK eşleşmeyi değiştirir; etiket yoksa ya da çoksa hata → index.html değişince üretim sessizce bozulmaz. */
function degistir(html: string, desen: RegExp, deger: string): string {
  if ((html.match(new RegExp(desen, 'g')) ?? []).length !== 1) throw new Error(`[pageHtml] index.html'de beklenen etiket yok: ${desen}`)
  return html.replace(desen, (_, once: string, sonra: string) => once + kacis(deger) + sonra)
}

export function sayfaHtmlUret(sablon: string, m: PageMeta, parametresizAdres: string): string {
  const icerik = (ad: string) => new RegExp(`(<meta\\s+(?:name|property)="${ad}"\\s+content=")[^"]*(")`)
  let h = degistir(sablon, /(<title>)[^<]*(<\/title>)/, m.baslik)
  h = degistir(h, icerik('description'), m.aciklama)
  h = degistir(h, icerik('og:title'), m.baslik)
  h = degistir(h, icerik('twitter:title'), m.baslik)
  h = degistir(h, icerik('og:url'), parametresizAdres)
  return degistir(h, /(<link rel="canonical" href=")[^"]*(")/, parametresizAdres)
}

/** Üretilecek dosyalar: göreli yol → HTML. Ana sayfa zaten `index.html`; 404 için dosya YOK (kök şablon kalır). */
export function sayfaDosyalari(sablon: string, kataloglar: Record<string, unknown>): Map<string, string> {
  const t = katalogCevirmeni(kataloglar)
  const yasal = (slug: string) => t(YASAL_ANAHTARLAR[slug])
  const yollar = [...BILINEN_YOLLAR.slice(1), ...Object.keys(YASAL_ANAHTARLAR).map((s) => `/${s}`)]
  return new Map(
    yollar.map((yol) => {
      const m = sayfaMetasiHesapla(yol, 'tr', t, yasal)
      return [`${yol.slice(1)}/index.html`, sayfaHtmlUret(sablon, m, m.adres.split('?')[0])]
    }),
  )
}

/**
 * SİMÜLASYON SAYFASI ÇOK DİLLİLİK (I18N · Y159) — i18next YOK (tek sayfa, dil sayfa içinde değişmez).
 *  - Kendi metinlerimiz: `tr.json` / `en.json`, öteki yüzeylerle AYNI biçim (iç içe anahtar, `{{ad}}`) ve AYNI kapılar → `t('anahtar')`.
 *  - Hocanın Studio'sunun metinleri: `upstream.json` → `texts` (kaynak Türkçe metin → `en`, gerekiyorsa `tr`). Derleme betikteki dizgileri
 *    `__t("…")` çağrısına çevirir (`tools/texts.ts`), sayfadaki metinleri `page-text.ts` değiştirir → `translate`.
 *
 * Dil: sayfayı açan uygulama dili URL'de `?dil=tr|en` olarak verir (iframe / WebView başlık taşıyamaz; `apiClient.dilParametresiEkle`)
 * ve dil değişince çerçeveyi yeniden yükler. Parametre yoksa tarayıcı dili (`tr*` → tr, diğer → en). Bayrak (`I18N_EN_ACIK`) KAPALIYKEN
 * her zaman tr. Eksik anahtar: Türkçe değere, o da yoksa anahtara düşer (boş metin yok); K-1 iki dilin anahtar eşliğini denetler.
 */
import tr from './tr.json';
import en from './en.json';
import upstream from './upstream.json';
import { I18N_EN_ACIK } from './flag';

export type Dil = 'tr' | 'en';

type Yollar<T, O extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${O}${K}` : Yollar<T[K], `${O}${K}.`>;
}[keyof T & string];
export type Anahtar = Yollar<typeof tr>;

export function dileIndirge(yerel: string | null | undefined): Dil {
  const s = String(yerel ?? '').trim().toLowerCase().replace(/_/g, '-');
  if (!s) return 'tr';
  return s === 'tr' || s.startsWith('tr-') ? 'tr' : 'en';
}

export function etkinDil(parametre: string | null, yerel: string | null | undefined, enAcik: boolean = I18N_EN_ACIK): Dil {
  if (!enAcik) return 'tr';
  return parametre === 'tr' || parametre === 'en' ? parametre : dileIndirge(yerel);
}

function bul(kok: unknown, anahtar: string): string | undefined {
  let x: unknown = kok;
  for (const parca of anahtar.split('.')) {
    if (x && typeof x === 'object' && parca in (x as Record<string, unknown>)) x = (x as Record<string, unknown>)[parca];
    else return undefined;
  }
  return typeof x === 'string' ? x : undefined;
}

function sayfaDili(): Dil {
  try {
    return etkinDil(new URLSearchParams(globalThis.location?.search ?? '').get('dil'), globalThis.navigator?.language);
  } catch {
    return 'tr';
  }
}

export const DIL: Dil = sayfaDili();

/** Anahtar → metin (sayfa dilinde). `{{ad}}` yer tutucular `p`'den. */
export function t(anahtar: Anahtar, p?: Record<string, string | number>, dil: Dil = DIL): string {
  const m = bul(dil === 'en' ? en : tr, anahtar) ?? bul(tr, anahtar) ?? anahtar;
  return p ? m.replace(/\{\{\s*(\w+)\s*\}\}/g, (_x, ad: string) => (p[ad] === undefined ? '' : String(p[ad]))) : m;
}

const TEXTS = upstream.texts as Record<string, { en: string; tr?: string }>;

/** Hocanın metni → sayfa dili; `{0}`, `{1}` … değerlerle dolar. Sözlükte olmayan metin olduğu gibi kalır (derleme kapısı eksik metni yakalar). */
export function translate(source: string, values: unknown[] = [], dil: Dil = DIL): string {
  const entry = Object.hasOwn(TEXTS, source) ? TEXTS[source] : undefined;
  const text = entry ? (dil === 'en' ? entry.en : (entry.tr ?? source)) : source;
  return values.length ? text.replace(/\{(\d+)\}/g, (whole, no: string) => (Number(no) < values.length ? String(values[Number(no)]) : whole)) : text;
}

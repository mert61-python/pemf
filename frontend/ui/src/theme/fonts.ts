// Author: mertaygn, cglrgrkn
/**
 * YAZI TİPİ SİSTEMİNKİDİR (Y871, sahip: «telefon ve pc de ne seçilmişse o olmalı»).
 *  - Telefon (Android, iOS): `fontFamily` HİÇ verilmez; telefonda seçilen yazı tipi ancak böyle gelir. Ad vermek ("Roboto", "sans-serif") onu ezer.
 *  - Tarayıcı ve masaüstü penceresi: `system-ui` başta olan yığın (Windows'ta Segoe UI).
 * Ağırlık ve italik stilde yazıldığı gibi kalır. Uygulama yazı tipi dosyası taşımaz ve yüklemez: hiçbir ekran yazı tipini beklemez.
 */
import { Platform, StyleSheet, Text, TextInput } from "react-native";
import { MAX_FONT_SCALE } from "@/theme/tokens";

/** Tarayıcının yazı tipi yığını; tuvale (canvas) yazan kod da bunu kullanır. Simülasyon ve başlatıcı sayfası aynı yığını kendi stilinde yazar. */
export const WEB_FONT_STACK = 'system-ui, "Segoe UI", -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';

const web = Platform.OS === "web";

/**
 * Ham SVG yazısı (`<SvgText {...SVG_TEXT}>`): yazı tipi aşağıdaki sarmalayıcıdan geçmez, rakam genişliği de Text'teki `fontVariant` ile verilmez.
 * Rakamlar eşit genişlikte: değişen sayı ve eksen yazısı oynamaz.
 */
export const SVG_TEXT = web ? { fontFamily: WEB_FONT_STACK, style: { fontVariant: ["tabular-nums" as const] } } : { fontFeatureSettings: "'tnum'" };

/**
 * Satır yüksekliği yazı tipinden bağımsız: kutuların ve ACİL DURDUR düğmelerinin boyu, hangi yazı tipi seçili olursa olsun aynı kalır
 * (oran, arayüzün tasarlandığı yazı tipininkidir: 0,969 üst + 0,241 alt).
 */
export const lineHeightFor = (fontSize: number): number => Math.round(fontSize * 0.969) + Math.round(fontSize * 0.241);

/** Harf enleri, yazı boyunun katı (Verdana Bold: bilinen en geniş sistem yazı tiplerinden). Listede olmayan küçük harf ve rakam 0,71. */
const WIDTHS: [RegExp, number][] = [[/[fijlıt.,:;'’·\s-]/, 0.46], [/[rIİ()]/, 0.56], [/[mwMW&…]/, 1.07], [/%/, 1.27], [/\p{Lu}/u, 0.83]];

/**
 * Yazının eni, yazı boyunun katı olarak; kalın ve geniş bir yazı tipinde de yetecek üst tahmin. Yer ayıran yerleşim bunu kullanır: yazı tipini
 * kişi seçtiği için ölçü tek bir yazı tipine göre sabitlenemez.
 */
export const widthInEm = (text: string): number =>
  [...text].reduce((sum, c) => sum + (WIDTHS.find(([letters]) => letters.test(c))?.[1] ?? 0.71), 0);

/** En uzun sözcüğün eni (px), telefondaki yazı boyu ayarıyla birlikte: bu kadar yer varsa hiçbir sözcük ortadan bölünmez. */
export const longestWordWidth = (text: string, fontSize: number, fontScale: number): number =>
  Math.ceil(Math.max(...text.split(/\s+/).map(widthInEm)) * fontSize * Math.min(fontScale, MAX_FONT_SCALE));

/** Eşit genişlikte rakam: saniyede değişen sayı ve tablo sütunu oynamaz. */
const NUMERALS = { fontVariant: ["tabular-nums" as const] };

/**
 * Her Text / TextInput'un varsayılanları: yazı boyu tavanı, eşit genişlikte rakam ve (yalnız tarayıcıda) sistemin yazı tipi + satır yüksekliği.
 * Stilde yazılı değer her zaman önceliklidir.
 */
export function withTextDefaults(type: any, props: any): any {
  if (!props) return props;
  // TextInput'u referansla VE 'placeholder' prop'uyla yakala (sarmalanmış olsa bile).
  const isInput = type === TextInput || "placeholder" in props;
  if (type !== Text && !isInput) return props;

  // ── SİSTEM YAZI ÖLÇEĞİ TAVANI  [S6, 2026-09-04 · sahip kararı: 1,2] ──────────────────────
  // ÖLÇÜLEN DURUM: uygulamada hiçbir Text/TextInput'ta maxFontSizeMultiplier YOKTU (grep 0).
  // Android "Yazı boyutu" 1,3'te alt bar etiketleri, seans süresi ve tablo hücreleri taşıyordu.
  // ⚠️ `allowFontScaling={false}` KULLANILMAZ: görme zorluğu olan operatörün tercihi tamamen
  // kapatılmaz, yalnız TAVANLANIR. Yerel bir tavan verilmişse ona dokunulmaz (?? semantiği).
  // ⚠️ Bu blok `flat.fontFamily` erken-dönüşünden ÖNCE olmalı — ikon fontlu Text'ler de kapsansın.
  let out: any = props;
  if (props.allowFontScaling !== false && props.maxFontSizeMultiplier == null) {
    out = { ...props, maxFontSizeMultiplier: MAX_FONT_SCALE };
  }
  const flat: any = StyleSheet.flatten(out.style) || {};
  if (flat.fontFamily) return out; // kendi yazı tipi var (ikon, eş aralıklı) — yalnız tavan uygulandı
  if (!web) return { ...out, style: [NUMERALS, out.style] }; // telefonda yazı tipi verilmez: seçili olan gelir
  const line = flat.fontSize && flat.lineHeight == null ? { lineHeight: lineHeightFor(flat.fontSize) } : null;
  return { ...out, style: { ...NUMERALS, ...line, ...flat, fontFamily: WEB_FONT_STACK } };
}

let _applied = false;

/**
 * `withTextDefaults`'u bütün Text/TextInput'lara uygular. RN 0.85'ten beri Text bir FUNCTION component (forwardRef `.render` yok),
 * bu yüzden otomatik JSX runtime'ı (`react/jsx-runtime` jsx/jsxs) sararız — her JSX çağrısını yakalar.
 * Ayrıca forwardRef bileşenleri için `.render` patch'i de dener (varsa). DEFANSİF: hata → bileşen kendi varsayılanıyla çizilir.
 */
export function applyTextDefaults(): void {
  if (_applied) return;
  _applied = true;

  // 1) Asıl mekanizma: otomatik JSX runtime'ı sar (function-component Text için).
  const wrap = (mod: any) => {
    if (!mod || mod.__textDefaultsPatched) return;
    try {
      const oj = mod.jsx;
      const ojs = mod.jsxs;
      if (typeof oj === "function") mod.jsx = (t: any, p: any, k?: any) => oj(t, withTextDefaults(t, p), k);
      if (typeof ojs === "function") mod.jsxs = (t: any, p: any, k?: any) => ojs(t, withTextDefaults(t, p), k);
      mod.__textDefaultsPatched = true;
    } catch {
      /* yok say */
    }
  };
  try { wrap(require("react/jsx-runtime")); } catch { /* yok */ }
  try { wrap(require("react/jsx-dev-runtime")); } catch { /* yok */ }

  // 2) Yedek: forwardRef bileşenleri için render-patch (bu RN'de Text function olabilir → guard atlar).
  const patchRender = (Comp: any) => {
    const old = Comp && Comp.render;
    if (typeof old !== "function") return;
    Comp.render = function (...args: any[]) {
      const el = old.apply(this, args);
      if (!el || !el.props) return el;
      try {
        return { ...el, props: withTextDefaults(el.type, el.props) };
      } catch {
        /* istanbul ignore next -- SAVUNMA: saf nesne kopyası + StyleSheet.flatten geçerli stilde fırlatmaz */
        return el;
      }
    };
  };
  patchRender(Text);
  patchRender(TextInput);
}

// Author: mertaygn, cglrgrkn
/**
 * Metnin başındaki emoji ("⚠️ Süre doldu…"): sunucu ileti ve bildirimlerin başına koyuyor, ekranda ise simgeyi satırın kendisi çizer —
 * ikisi birden görünmesin, emoji her cihazda başka renkte çıkmasın. Yalnız BAŞTAKİ simge kalkar; cümlenin içi olduğu gibi kalır.
 */
const LEADING_SYMBOL = /^(?:[\p{Extended_Pictographic}\u2713\u2717][\uFE0E\uFE0F]?\s*)+/u;

export function withoutLeadingSymbol(text: string): string {
  return text.replace(LEADING_SYMBOL, "");
}

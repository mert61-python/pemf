// Author: mertaygn, cglrgrkn
/** Hasta kaydındaki yaş (YIL, ondalık) ve kilonun (kg) ekranda okunuşu; sayı değilse (eski kayıt) aynen, boşsa "". */
import i18n from "i18next";

const parse = (raw: string): number => Number(raw.replace(",", "."));
/** TR ondalık virgül; basamak eklenmez ("5" → "5"). */
const decimal = (n: number): string => String(n).replace(".", String(i18n.language).startsWith("tr") ? "," : ".");

/** "5,1 kg". */
export function weightText(weight: string | undefined): string {
  if (!weight) return "";
  const n = parse(weight);
  return `${Number.isFinite(n) ? decimal(n) : weight} kg`;
}

/** UX-012: 1 yaşından küçükse ay ("4 ay"), değilse "2,5 yaş" (Y806). */
export function ageText(age: string | undefined): string {
  if (!age) return "";
  const n = parse(age);
  if (!Number.isFinite(n) || n < 0) return age;
  if (n > 0 && n < 1) return i18n.t("hasta.kart.yasAy", { count: Math.max(1, Math.round(n * 12)) });
  return i18n.t("hasta.kart.yasYil", { count: n, n: decimal(n) });
}

// Author: mertaygn, cglrgrkn
/** Hasta kaydındaki yaş (YIL, ondalık) ve kilonun (kg) ekranda okunuşu; sayı değilse (eski kayıt) aynen, boşsa "". */
import i18n from "i18next";
import { ageLabel } from "@/utils/ageRecord";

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
  return ageLabel(i18n.t, age, decimal);
}

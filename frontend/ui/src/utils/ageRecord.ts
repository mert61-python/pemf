// Author: mertaygn, cglrgrkn
import type { TFunction } from "i18next";

const NUMBER = "(\\d+(?:[.,]\\d+)?)";
/** Eski kayıtta yaş birimiyle yazılmış olabilir: "2 yıl", "6 ay", "1 yıl 3 ay", "3 years old". */
const WITH_UNIT = new RegExp(`^(?:${NUMBER}\\s*(?:yıl|yil|yaş|yas|yaşında|yasinda|yıllık|yillik|sene|years?|yrs?)(?:\\s+old)?)?[\\s,]*(?:${NUMBER}\\s*(?:ay|aylık|aylik|months?|mos?)(?:\\s+old)?)?$`);
const num = (raw: string | undefined): number => (raw ? Number(raw.replace(",", ".")) : 0);

/** Sunucu metin yollar; eski önbellekte sayı da olabilir. */
type Recorded = string | number | null | undefined;
const text = (recorded: Recorded): string => String(recorded ?? "").trim();

/** Kayıttaki yaş, yıl olarak (ondalık). Kayıt DEĞİŞMEZ, yalnız okunur; okunamayan ("yavru") ya da eksi değer → `null`. */
export function ageYears(recorded: Recorded): number | null {
  const raw = text(recorded).toLowerCase();
  const plain = Number(raw.replace(",", "."));
  if (raw && Number.isFinite(plain)) return plain >= 0 ? plain : null;
  const m = raw ? WITH_UNIT.exec(raw) : null;
  return m && (m[1] || m[2]) ? Math.round((num(m[1]) + num(m[2]) / 12) * 100) / 100 : null;
}

/** "Ay" ile yazılan yaşın kayıttaki yıl karşılığı (4 → 0.33). */
export const yearsFromMonths = (months: number): number => Math.round((months / 12) * 100) / 100;

/** Ekranda yaş (Y806): bir yaşından küçük "4 ay", değilse "2,5 yaş". Okunamayan kayıt yazıldığı gibi; içindeki "2 yıl" yine "2 yaş" okunur. */
export function ageLabel(t: TFunction, recorded: Recorded, decimal: (n: number) => string): string {
  const years = ageYears(recorded);
  if (years === null) return text(recorded).replace(/(\d\s*)y[ıi]l(?!\p{L})/giu, "$1yaş");
  if (years > 0 && years < 1) return t("hasta.kart.yasAy", { count: Math.max(1, Math.round(years * 12)) });
  return t("hasta.kart.yasYil", { count: years, n: decimal(years) });
}

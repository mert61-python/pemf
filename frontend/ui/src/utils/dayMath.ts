// Author: mertaygn, cglrgrkn
/** Saatsiz gün hesabı ("2027-06-30"): bitiş günü saat dilimine göre bir gün kaymasın diye gün metni olarak taşınır ve karşılaştırılır. */
const pad = (n: number): string => String(n).padStart(2, "0");
const dayText = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Bu bilgisayarın saatiyle bugün. */
export const today = (): string => dayText(new Date());

/** `day` gününden `days` gün sonrası. */
export function dayAfter(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return dayText(new Date(year, month - 1, date + days));
}

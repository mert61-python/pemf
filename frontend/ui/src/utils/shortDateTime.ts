// Author: mertaygn, cglrgrkn
import { gunAyMetni, saatMetni, tarihMetni, tarihSaatMetni, type TarihGirdisi } from "@/utils/tarihBicimi";

/** Son kayıtlar listesinin dar tarihi: "26.12 · 11:00" (EN "26/12 · 11:00"). Başka yılın kaydında yıl da yazar; çözülemeyen değer ham kalır. */
export function shortDateTime(value: TarihGirdisi, now: Date = new Date()): string {
  const day = gunAyMetni(value);
  if (day === null) return tarihSaatMetni(value);
  const full = tarihMetni(value);
  const time = saatMetni(value);
  return [full.includes(String(now.getFullYear())) ? day : full, time].filter(Boolean).join(" · ");
}

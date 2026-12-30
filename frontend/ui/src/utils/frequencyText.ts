// Author: mertaygn, cglrgrkn
import { measureText } from "@/utils/measureText";

/**
 * KT1 (istem 89 · Y395): seansın frekansı, SAYI olarak (birim çağıranda) — seans kartı ve Ana Ekran'ın ölçü kartı. Sahip bobinlere farklı
 * frekans verebiliyor; tek "100 Hz" yazmak, kart 76 / 107 / 147 Hz sürerken uygulanmayan değeri göstermek olurdu. Kart bobin frekansı
 * bildirdiyse ONDAN (hepsi aynıysa tek değer, değilse "en küçük–en büyük"), bildirmediyse seans değeri; "0" = bilinmiyor (satır çizilmez).
 */
export function frekansDegeri(frequencyHz: number, bobinFrekanslari?: number[] | null): string {
  const f = (bobinFrekanslari ?? []).filter((x) => Number.isFinite(x) && x > 0);
  if (f.length === 0) return measureText(frequencyHz);
  const enAz = Math.min(...f);
  const enCok = Math.max(...f);
  return enAz === enCok ? measureText(enAz) : `${measureText(enAz)}–${measureText(enCok)}`;
}

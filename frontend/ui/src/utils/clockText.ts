// Author: mertaygn, cglrgrkn
/** Seans süresi HER ZAMAN "dd:ss" (en çok "120:00"): saatli yazım ("1:05:30") dar ekranda kesiliyordu [S6 adım 4 / ekranB-8]. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

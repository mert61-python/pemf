// Author: mertaygn, cglrgrkn
import { ondalikMetni } from "@/i18n/lang";

/** Ölçüyü dilin ondalık işaretiyle yazar; sondaki sıfırlar atılır (12,83 · 0,75 · 8). Kutulara yazılan ve cümlede geçen ölçü aynı görünür. */
export function measureText(value: number, maxDecimals = 2): string {
  return ondalikMetni(value, maxDecimals).replace(/([.,]\d*?)0+$/, "$1").replace(/[.,]$/, "");
}

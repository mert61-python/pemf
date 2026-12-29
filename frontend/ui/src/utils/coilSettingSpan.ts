// Author: mertaygn, cglrgrkn
/**
 * KT1b (istem 89 · Y402): geçmiş detayındaki "Bobin başına ayar" satırı. Sunucu (`/history/{id}/details` →
 * `session.bobin_ayar_araligi`) alan başına [en küçük, en büyük] verir — PDF aynı sayılarla aynı satırı basar
 * (`backend/server/src/pemf_backend/session/coil_settings.py`). Eski / Otomatik / AI Pro kaydında alan yoktur; satır çizilmez.
 */
import type { TFunction } from "i18next";
import { ondalikMetni } from "@/i18n/lang";

export type AralikCifti = [number, number];

export interface BobinAyarAraligi {
  frequency: AralikCifti;
  duty: AralikCifti;
  phase: AralikCifti;
  duration_minutes: AralikCifti;
}

/** Tam sayıysa ondalıksız, değilse 1 ondalık (sunucunun PDF kuralıyla aynı). */
function sayi(v: number): string {
  return Number.isInteger(v) ? String(v) : ondalikMetni(v, 1);
}

/** [76, 147] → "76–147" · [50, 50] → "50". */
export function aralikMetni([enAz, enCok]: AralikCifti): string {
  return enAz === enCok ? sayi(enAz) : `${sayi(enAz)}–${sayi(enCok)}`;
}

/** "63–147 Hz · %20–50 · 0–300° · 1–5 dk" (birim ve yüzde yeri dil kataloğundan). */
export function bobinAyarOzeti(t: TFunction, a: BobinAyarAraligi): string {
  return t("seans.detay.bobinAyarAraligi", {
    frekans: aralikMetni(a.frequency),
    duty: aralikMetni(a.duty),
    faz: aralikMetni(a.phase),
    sure: aralikMetni(a.duration_minutes),
  });
}

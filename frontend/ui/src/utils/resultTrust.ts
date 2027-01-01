// Author: mertaygn, cglrgrkn
/**
 * Sonucun güveni düşük mü (2.4.5 göz T3-5, T3-13): sonuç sayfası, "son analiz" kartı ve Geçmiş aynı ölçüye bakar. Sayfa "güven düşük" derken
 * özet satırı "10 organ", "Derece 3" yazıyor, sonradan bakan sonucu kesin sanıyordu. Ölçüler sayfanınkiler; model ve olasılık değişmez.
 */
import { guvenBandi } from "@/utils/confBand";

/** UX-017 (B6, G5b-4a): retikülosit oranı için en az sayılan hücre (eritrosit + retikülosit) — altında oran / yorum verilmez.
 *  100 = önerilen değer ([SAHİBE] raporda; klinik pratikte retikülosit sayımı 1000 eritrosit üzerinden yapılır). */
export const RETIKULOSIT_ASGARI_HUCRE = 100;
type Counts = Record<string, number> | null | undefined;
export const cellCount = (counts: Counts): number =>
  ["erythrocyte", "punctate reticulocyte", "aggregate reticulocyte"].reduce((sum, k) => sum + Number(counts?.[k] || 0), 0);

/** UX-018: en düşük organ güveni (gösterilen yüzdeyle) %60'ın altındaysa konumlama güvenilir değildir. */
export const organsUncertain = (organs: readonly { reliability?: number }[]): boolean =>
  organs.some((o) => Math.round(Math.max(0, Math.min(1, o.reliability || 0)) * 100) < 60);

export const gradeUncertain = (probability: number | undefined): boolean => probability !== undefined && guvenBandi(probability) === "dusuk";

/** Geçmişe yazılmış sonuç için aynı karar; ölçüsü yazılmamış kayıtta ve öteki modüllerde söylenmez. */
export function recordUncertain(moduleId: string | null | undefined, detail: unknown): boolean {
  const d = (detail ?? {}) as { counts?: Counts; organs?: { reliability?: number }[]; top_1_prob?: number };
  if (moduleId === "reticulocytes") return !!d.counts && cellCount(d.counts) < RETIKULOSIT_ASGARI_HUCRE;
  if (moduleId === "cat_organ") return Array.isArray(d.organs) && organsUncertain(d.organs);
  return moduleId === "histopath" && typeof d.top_1_prob === "number" && gradeUncertain(d.top_1_prob);
}

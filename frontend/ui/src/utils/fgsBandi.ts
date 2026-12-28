// Author: mertaygn, cglrgrkn
/**
 * B6 sonuç kartı tek kalıp — TEL-5 · UX-054 · UX-068 (istem 136B G5b-4a): kedi yüz ağrı ölçeği (FGS) puanının TEK bant tablosu.
 * ====================================================================================================================
 * ÖLÇÜLEN KUSUR (TEL-5, gerçek telefon 22-12): aynı FGS 1 / 10 sonucu üç ayrı bant tablosuyla üç cümle söylüyordu — ev sahibi ekranı
 * puanı yeşil ("ağrı yok") boyuyor ama altındaki kutu "hafif rahatsızlık / yorgunluk, veterinere danışın" diyordu; hekim ekranı
 * 1–3'ü "hafif" sayıyordu; geçmiş / PDF sunucunun `pain_level`'ından "Ağrı yok" yazıyordu.
 * KURAL: bant SUNUCUNUN `backend/ai/src/pemf_ai/cat_landmark/inference_cat_landmark.compute_fgs` bantlarıyla AYNI (0–1 ağrı yok · 2–3 hafif · 4–6 orta ·
 * 7–10 şiddetli; `pain = fgs >= 4`) — geçmiş / PDF zaten o bandı yazar, ekranlar artık aynısını söyler. Yüz bulunamadıysa (detected
 * false · puan yok · < 0) "ağrı yok" güvencesi VERİLMEZ (`tespitYok`). Veteriner çağrısı sunucunun `pain` eşiğinden (≥ 4).
 */
export type FgsBant = "tespitYok" | "agriYok" | "hafif" | "orta" | "siddetli";
export type FgsTon = "positive" | "info" | "alert" | "critical";

export interface FgsSonucu {
  fgs_total?: number | null;
  detected?: boolean;
}

export function fgsBandi(r: FgsSonucu | null | undefined): FgsBant {
  const s = r?.fgs_total;
  if (!r || r.detected === false || typeof s !== "number" || !Number.isFinite(s) || s < 0) return "tespitYok";
  if (s <= 1) return "agriYok";
  if (s <= 3) return "hafif";
  if (s <= 6) return "orta";
  return "siddetli";
}

/** Sunucunun `pain` eşiği (fgs ≥ 4): ev sahibine "veterinerinizi arayın" + [Kliniği Ara]. */
export const fgsVeterinerGerekir = (b: FgsBant): boolean => b === "orta" || b === "siddetli";

/** Ekran tonu (renk) ve simge — ev sahibi başlığı ile hekim yorum bandı aynı tablodan. */
export const FGS_TON: Record<FgsBant, { ton: FgsTon; emoji: string }> = {
  tespitYok: { ton: "alert", emoji: "⚠️" },
  agriYok: { ton: "positive", emoji: "🙂" },
  hafif: { ton: "info", emoji: "⚠️" },
  orta: { ton: "alert", emoji: "🚨" },
  siddetli: { ton: "critical", emoji: "🚨" },
};

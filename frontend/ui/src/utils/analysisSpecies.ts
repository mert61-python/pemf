// Author: mertaygn, cglrgrkn
/**
 * Tek türün görüntüsü / sesiyle çalışan analizde seçili kaydın türü başkaysa söylenecek cümle (2.4.5 göz R2-40, R2-44). Yalnız söyler: analiz,
 * onay ve sürüş bundan ENGELLENMEZ. Türü yazılmamış kayıtta ve araştırmanın serbest türlerinde ("Hücre") susar.
 */
import type { TFunction } from "i18next";
import { speciesKey, speciesLabel } from "@/utils/species";

/** Analiz kimliği (`ai_analyses.module_id` ile aynı adlar; `ai_pro` = veterinerin AI Pro'su) → çalıştığı tür. */
const MADE_FOR: Record<string, "cat" | "petri" | "phantom" | undefined> = {
  landmark: "cat", cat_sound: "cat", cat_organ: "cat", segmentation: "cat", ai_pro: "cat", em_petri: "petri", em_fantom: "phantom",
};

export function otherSpeciesWarning(t: TFunction, module: string, ad: string, species?: string | null): string {
  const expected = MADE_FOR[module];
  const key = speciesKey(species);
  if (!expected || !species?.trim() || key === expected || (expected !== "cat" && !key)) return "";
  const values = { ad, tur: speciesLabel(t, species) };
  if (expected === "cat") return t("ai.hub.baskaTur.kedi", values);
  return expected === "petri" ? t("ai.hub.baskaTur.petri", values) : t("ai.hub.baskaTur.fantom", values);
}

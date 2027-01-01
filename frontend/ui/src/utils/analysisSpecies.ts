// Author: mertaygn, cglrgrkn
/**
 * Tek türün görüntüsü / sesiyle çalışan analizde seçili kaydın türü başkaysa söylenecek cümle (2.4.5 göz R2-40, R2-44). Yalnız söyler: analiz,
 * onay ve sürüş bundan ENGELLENMEZ. Hayvan sahibine sonuca güvenmemesi açıkça söylenir. Türü yazılmamış kayıtta ve araştırmanın serbest türlerinde ("Hücre") susar.
 */
import type { TFunction } from "i18next";
import { speciesKey, speciesLabel } from "@/utils/species";

/** Analiz kimliği (`ai_analyses.module_id` ile aynı adlar; `ai_pro` = veterinerin AI Pro'su) → çalıştığı tür. */
const MADE_FOR: Record<string, "cat" | "petri" | "phantom" | undefined> = {
  landmark: "cat", cat_sound: "cat", cat_organ: "cat", segmentation: "cat", disease: "cat", thermal: "cat", reticulocytes: "cat", ai_pro: "cat", em_petri: "petri", em_fantom: "phantom",
};

export function otherSpeciesWarning(t: TFunction, module: string, ad: string, species?: string | null, petOwner = false): string {
  const expected = MADE_FOR[module];
  const key = speciesKey(species);
  if (!expected || !species?.trim() || key === expected || (expected !== "cat" && !key)) return "";
  const values = { ad, tur: speciesLabel(t, species) };
  if (expected === "cat") return petOwner ? t("ai.hub.baskaTur.kediSahip", values) : t("ai.hub.baskaTur.kedi", values);
  return expected === "petri" ? t("ai.hub.baskaTur.petri", values) : t("ai.hub.baskaTur.fantom", values);
}

/** Aynı uyarının Geçmiş'teki hâli: sonradan bakan, köpeğin kaydındaki "Hafif rahatsızlık olabilir"i geçerli sanmasın. Satırda kısa, `ad` verilince
 *  (ayrıntı) tam cümle. Yalnız kedi analizleri. */
export function otherSpeciesNote(t: TFunction, module: string, species: string | null | undefined, petOwner: boolean, ad?: string): string {
  if (MADE_FOR[module] !== "cat" || !otherSpeciesWarning(t, module, "", species)) return "";
  const values = { ad, tur: speciesLabel(t, species) };
  if (ad !== undefined) return petOwner ? t("ai.hub.baskaTur.kediSahip", values) : t("ai.gecmis.baskaTurAyrinti", values);
  return petOwner ? t("ai.gecmis.baskaTurSahip", values) : t("ai.gecmis.baskaTur", values);
}

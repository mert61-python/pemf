// Author: mertaygn, cglrgrkn
/**
 * MODÜL SÖZLÜĞÜ (2.4.5 · Y821–Y823) — klinik bazında açılıp kapanabilen sekiz modül. Kısa adlar veri tabanı (`infra/supabase/module_rights.sql`
 * → `modules.code`) ve sunucu kapısıyla (`security/module_gate.py` → `MODULLER`) aynıdır; eşlik `backend/server/tests/test_module_gate.py`.
 * Hangi modülün açık olduğunu bu dosya BİLMEZ (`useModule`).
 */
import type { TFunction } from "i18next";
import type { HedefModeli } from "@/components/domain/aiProProfiles";

export const MODULE_IDS = ["seans", "ai-pro-kedi", "on-degerlendirme", "klinik-goruntu", "petri-fantom", "bobrek", "yara", "simulasyon"] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

/** Modülün ekrandaki adı. */
export function moduleName(t: TFunction, id: ModuleId): string {
  const names: Record<ModuleId, string> = {
    seans: t("module.name.session"),
    "ai-pro-kedi": t("module.name.aiProCat"),
    "on-degerlendirme": t("module.name.assessment"),
    "klinik-goruntu": t("module.name.clinicalImaging"),
    "petri-fantom": t("module.name.petriPhantom"),
    bobrek: t("module.name.kidney"),
    yara: t("module.name.wound"),
    simulasyon: t("module.name.simulation"),
  };
  return names[id];
}

/** Yapay Zekâ sayfasındaki analiz (`AiHubScreen` → `AiModule`) → modül. */
export const MODULE_OF_ANALYSIS: Readonly<Record<string, ModuleId>> = {
  landmark: "on-degerlendirme",
  disease: "on-degerlendirme",
  cat_sound: "on-degerlendirme",
  thermal: "klinik-goruntu",
  reticulocytes: "klinik-goruntu",
  cat_organ: "klinik-goruntu",
  segmentation: "klinik-goruntu",
  em_petri: "petri-fantom",
  em_fantom: "petri-fantom",
  kidney_ct: "bobrek",
  histopath: "bobrek",
  kidney_rna: "bobrek",
  kidney_disease: "bobrek",
  cell_scratch: "yara",
};

/** AI Pro hedef modeli → modül. */
export const MODULE_OF_AI_PRO: Readonly<Record<HedefModeli, ModuleId>> = { kedi: "ai-pro-kedi", petri: "petri-fantom", fantom: "petri-fantom" };

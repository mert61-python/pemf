// Author: mertaygn, cglrgrkn
/**
 * ERİŞİM SÖZLÜĞÜ (2.4.5 · Y821–Y823, Y839) — klinik bazında açılıp kapanabilen sekiz modül, modüllerin parçaları (tek tek analizler), işlem
 * izinleri ve roller. Kısa adlar veri tabanı (`infra/supabase`), sunucu kataloğu ve kapısıyla aynıdır; eşlik iki yandan sınanır:
 * `backend/server/tests` ve `__tests__/accessCatalogMatch.test.ts`. Neyin açık olduğunu bu dosya BİLMEZ (`AccessContext`).
 */
import type { TFunction } from "i18next";
import type { HedefModeli } from "@/components/domain/aiProProfiles";
import type { RouteKey } from "@/types/domain";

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

/** Bütünü tek modül olan ekran → modülü. Öteki ekranların içinde ayrı ayrı kilitlenen öğeler vardır, kendileri hep açılır. */
export const MODULE_OF_ROUTE: Readonly<Partial<Record<RouteKey, ModuleId>>> = { simulator: "simulasyon" };

/** AI Pro hedef modeli → modül. */
export const MODULE_OF_AI_PRO: Readonly<Record<HedefModeli, ModuleId>> = { kedi: "ai-pro-kedi", petri: "petri-fantom", fantom: "petri-fantom" };

/** AI Pro hedef modeli → parça; kedide parça yok, modülün kendisi sorulur. */
export const PART_OF_AI_PRO = { kedi: null, petri: "aipro_petri", fantom: "aipro_fantom" } as const satisfies Record<HedefModeli, string | null>;

/** Parça → modülü: analizler + AI Pro'nun iki parçası. Parça kodu bütün modüllerde tektir. */
export const MODULE_OF_PART: Readonly<Record<string, ModuleId>> = {
  ...MODULE_OF_ANALYSIS,
  [PART_OF_AI_PRO.petri]: "petri-fantom",
  [PART_OF_AI_PRO.fantom]: "petri-fantom",
};

/** İşlem izinleri. Okumanın (liste, geçmiş, PDF, yedek) izni yoktur: hiçbir rolde kilitlenmez. */
export const PERMISSION_IDS = ["patient.write", "record.delete", "session.start", "aipro.start", "analysis.run", "simulation.run", "team.manage"] as const;
export type PermissionId = (typeof PERMISSION_IDS)[number];

export const ROLE_IDS = ["clinic_admin", "veterinarian", "technician", "researcher"] as const;
export type RoleId = (typeof ROLE_IDS)[number];

/** Parçanın ekrandaki adı: Yapay Zekâ sayfasındaki kartın adıyla aynı. Tanınmayan parça → `null`. */
export function partName(t: TFunction, id: string): string | null {
  const names: Record<string, string> = {
    landmark: t("ai.modul.yuzAgrisi.ad"),
    disease: t("ai.modul.hastalik.ad"),
    cat_sound: t("ai.modul.kediSesi.ad"),
    thermal: t("ai.modul.termal.ad"),
    reticulocytes: t("ai.modul.retikulosit.ad"),
    cat_organ: t("ai.modul.kediOrgan.ad"),
    segmentation: t("ai.modul.segmentasyon.ad"),
    em_petri: t("ai.modul.petriKuyu.ad"),
    em_fantom: t("ai.modul.fantomTumor.ad"),
    kidney_ct: t("ai.modul.bobrekCt.ad"),
    histopath: t("ai.modul.bobrekPatoloji.ad"),
    kidney_rna: t("ai.modul.bobrekRna.ad"),
    kidney_disease: t("ai.modul.bobrekHastaligi.ad"),
    cell_scratch: t("ai.modul.yaraKapanma.ad"),
    [PART_OF_AI_PRO.petri]: t("module.part.aiProPetri"),
    [PART_OF_AI_PRO.fantom]: t("module.part.aiProPhantom"),
  };
  return Object.hasOwn(names, id) ? names[id] : null;
}

/** Rolün ekrandaki adı; tanınmayan (sonradan eklenen) rol kendi koduyla görünür. */
export function roleName(t: TFunction, code: string): string {
  const names: Record<RoleId, string> = {
    clinic_admin: t("module.role.clinicAdmin"),
    veterinarian: t("module.role.veterinarian"),
    technician: t("module.role.technician"),
    researcher: t("module.role.researcher"),
  };
  return Object.hasOwn(names, code) ? names[code as RoleId] : code;
}

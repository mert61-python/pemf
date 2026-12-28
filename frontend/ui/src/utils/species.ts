// Author: mertaygn, cglrgrkn
/**
 * Hayvan / örnek türü. Tür kayıtta serbest metindir ve seçildiği dilde saklanır ("Kedi" ya da "Cat"); ekranda etkin dilde yazılır.
 * Bilinmeyen tür ("Tavşan") olduğu gibi kalır. Kayıt DEĞİŞTİRİLMEZ, yalnız gösterim çevrilir.
 */
import i18n from "i18next";

const LABELS = {
  cat: "hasta.form.turKedi",
  dog: "hasta.form.turKopek",
  phantom: "hasta.form.turFantom",
  petri: "hasta.form.turPetri",
  tissue: "hasta.form.turDoku",
} as const;
export type SpeciesKey = keyof typeof LABELS;

/** Türün iki dildeki adı (çip etiketleri de bunlardır). */
export const speciesNames = (key: SpeciesKey): [string, string] => [i18n.t(LABELS[key], { lng: "tr" }), i18n.t(LABELS[key], { lng: "en" })];

export function speciesKey(species: string | null | undefined): SpeciesKey | null {
  const name = String(species ?? "").trim().toLocaleLowerCase("tr-TR");
  if (!name) return null;
  return (Object.keys(LABELS) as SpeciesKey[]).find((k) => speciesNames(k).some((n) => n.toLocaleLowerCase("tr-TR") === name)) ?? null;
}

export function speciesLabel(species: string | null | undefined): string {
  const key = speciesKey(species);
  return key ? i18n.t(LABELS[key]) : String(species ?? "").trim();
}

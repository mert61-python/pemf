// Author: mertaygn, cglrgrkn
/**
 * Hayvan / örnek türü. Tür kayıtta serbest metindir ve seçildiği dilde saklanır ("Kedi" ya da "Cat"); ekranda etkin dilde yazılır.
 * Bilinmeyen tür ("Tavşan") olduğu gibi kalır. Kayıt DEĞİŞTİRİLMEZ, yalnız gösterim çevrilir.
 */
import i18n, { type TFunction } from "i18next";

type Options = { lng?: string };
const NAMES = {
  cat: (t: TFunction, o?: Options) => t("hasta.form.turKedi", o),
  dog: (t: TFunction, o?: Options) => t("hasta.form.turKopek", o),
  phantom: (t: TFunction, o?: Options) => t("hasta.form.turFantom", o),
  petri: (t: TFunction, o?: Options) => t("hasta.form.turPetri", o),
  tissue: (t: TFunction, o?: Options) => t("hasta.form.turDoku", o),
} as const;
export type SpeciesKey = keyof typeof NAMES;

/** Türün iki dildeki adı (çip etiketleri de bunlardır). */
export const speciesNames = (key: SpeciesKey): [string, string] => [NAMES[key](i18n.t, { lng: "tr" }), NAMES[key](i18n.t, { lng: "en" })];

export function speciesKey(species: string | null | undefined): SpeciesKey | null {
  const name = String(species ?? "").trim().toLocaleLowerCase("tr-TR");
  if (!name) return null;
  return (Object.keys(NAMES) as SpeciesKey[]).find((k) => speciesNames(k).some((n) => n.toLocaleLowerCase("tr-TR") === name)) ?? null;
}

/** Kabin çiziminde ve hayvan simgesinde ayrı resmi olan türler; ötekiler için null. */
export function speciesKind(species: string | null | undefined): "cat" | "dog" | null {
  const key = speciesKey(species);
  return key === "cat" || key === "dog" ? key : null;
}

export function speciesLabel(t: TFunction, species: string | null | undefined): string {
  const key = speciesKey(species);
  return key ? NAMES[key](t) : String(species ?? "").trim();
}

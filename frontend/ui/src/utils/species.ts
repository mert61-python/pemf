// Author: mertaygn, cglrgrkn
import type { TFunction } from "i18next";
import { aramaNormalize } from "@/utils/aramaNormalize";

export type SpeciesKind = "cat" | "dog";

/** Kayıttaki tür serbest metindir ("Kedi", "Cat", "kedi "); hangi dilde yazıldıysa yazılsın tanınır. Başka türde null. */
export function speciesKind(t: TFunction, species: string | null | undefined): SpeciesKind | null {
  const s = aramaNormalize(species).trim();
  if (!s) return null;
  const is = (tr: string, en: string) => s === aramaNormalize(tr) || s === en.toLowerCase();
  if (is(t("hasta.form.turKedi", { lng: "tr" }), t("hasta.form.turKedi", { lng: "en" }))) return "cat";
  if (is(t("hasta.form.turKopek", { lng: "tr" }), t("hasta.form.turKopek", { lng: "en" }))) return "dog";
  return null;
}

/** Türün ekrandaki adı: kedi ve köpek arayüz dilinde ("Kedi" kaydı İngilizcede "Cat"), öteki türler yazıldığı gibi. */
export function speciesLabel(t: TFunction, species: string | null | undefined): string {
  switch (speciesKind(t, species)) {
    case "cat": return t("hasta.form.turKedi");
    case "dog": return t("hasta.form.turKopek");
    default: return (species ?? "").trim();
  }
}

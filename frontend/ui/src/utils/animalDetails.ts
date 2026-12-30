// Author: mertaygn, cglrgrkn
import type { TFunction } from "i18next";
import { etkinBicimYereli } from "@/i18n/lang";
import { speciesLabel } from "@/utils/species";

const decimal = (n: number) => n.toLocaleString(etkinBicimYereli(), { maximumFractionDigits: 2 });
const parse = (raw: string) => Number(raw.replace(",", "."));

/** Kayıttaki yaş YIL'dır (ondalık): bir yaşından küçükse ay ("4 ay"), değilse "2,5 yaş" (Y806); sayı değilse yazıldığı gibi. */
export function ageText(t: TFunction, age: string | null | undefined): string {
  const raw = (age ?? "").trim();
  const years = parse(raw);
  if (!raw || !Number.isFinite(years) || years < 0) return raw;
  if (years > 0 && years < 1) return t("hasta.kart.yasAy", { count: Math.max(1, Math.round(years * 12)) });
  return t("hasta.kart.yasYil", { count: years, n: decimal(years) });
}

function weightText(t: TFunction, weight: string | null | undefined): string {
  const raw = (weight ?? "").trim();
  if (!raw) return "";
  const kg = parse(raw);
  return t("hasta.kart.agirlikKg", { kg: Number.isFinite(kg) ? decimal(kg) : raw });
}

/** Seçili hayvanın adının yanındaki satır: "Kedi · Tekir · 5,1 kg · 9 yaş" (tasarım s. 22). Yazılmamış alan atlanır. */
export function animalDetails(t: TFunction, animal: { species?: string | null; breed?: string | null; weight?: string | null; age?: string | null }): string {
  return [speciesLabel(t, animal.species), (animal.breed ?? "").trim(), weightText(t, animal.weight), ageText(t, animal.age)].filter(Boolean).join(" · ");
}

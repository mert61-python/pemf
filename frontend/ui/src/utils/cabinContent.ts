// Author: mertaygn, cglrgrkn
import type { TFunction } from "i18next";
import type { CabinContent } from "@/components/ui/CabinDrawing";
import { speciesKind } from "@/utils/species";

/**
 * Kabin çiziminin içi: klinikte hayvanın türü (hasta seçilmediyse kedi), araştırmada fantom ya da kuyu plakası. Kedi ve köpek dışındaki
 * türde içi boştur: tavşan seansında kedi çizilmez.
 */
export function cabinContent(t: TFunction, research: boolean, species?: string | null, mode?: string | null): CabinContent | undefined {
  if (research) return /fantom|phantom/i.test(`${species ?? ""} ${mode ?? ""}`) ? "phantom" : "plate";
  if (!species?.trim()) return "cat";
  return speciesKind(t, species) ?? undefined;
}

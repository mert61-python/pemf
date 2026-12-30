// Author: mertaygn, cglrgrkn
import type { TFunction } from "i18next";

/**
 * 2.4.5 #18 — modelin kararını etkileyenler: "Öksürük, Süre · Karşı yönde: Ateş". Yön okla yazılınca ("Ateş ↓") 39,5 °C ölçülen hayvanda
 * "ateşi düştü" diye okunuyordu; ok ölçümün değil, etkenin karara katkısının yönüydü. Sıra korunur (etkisi büyük olan başta).
 */
export function attributionText(t: TFunction, items: { name: string; attribution: number }[]): string {
  const names = (list: typeof items): string => list.map((x) => x.name).join(", ");
  const against = names(items.filter((x) => x.attribution < 0));
  return [names(items.filter((x) => !(x.attribution < 0))), against && t("ai.xai.karsiYonde", { metin: against })].filter(Boolean).join(" · ");
}

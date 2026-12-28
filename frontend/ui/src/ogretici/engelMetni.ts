// Author: mertaygn, cglrgrkn
/** Tanıtım neden açılamıyor — "?" düğmesi, "Tanıtımlar" satırı ve ilk açılış önerisi AYNI metni gösterir (SHP-23 §1 şart 2). */
import type { TFunction } from "i18next";
import type { TanitimEngeli } from "@/ogretici/tanitimKarti";

export function engelMetni(t: TFunction, engel: Exclude<TanitimEngeli, null>): string {
  switch (engel) {
    case "mandal":
      return t("ogretici.engel.mandal");
    case "pcClosed":
      return t("ogretici.engel.pcKapali");
    case "teyitsiz":
      return t("ogretici.engel.teyitsiz");
    default:
      return t("ogretici.engel.gercekSuruyor");
  }
}

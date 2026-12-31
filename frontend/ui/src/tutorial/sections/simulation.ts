// Author: mertaygn, cglrgrkn
/**
 * SİMÜLASYON BÖLÜMÜ (Y812, 2.4.5) — veteriner ve araştırma profilinde, bilgisayarda ve telefonda aynı ders; yalnız VERİ.
 *
 * - Sayfa (PEMF / DEMA Studio) yalıtılmış çerçevededir: içindeki düğmeler öğretici ölçüsüne görünmez → adımlar vurgusuzdur, ekran karartılmaz
 *   ve okunurken sayfa kullanılabilir. Metinlerin andığı düğme adı sayfanın kendi metnidir (kapı: `simulation.Y812.section.test.ts`).
 * - Metinler `dema.ogretici` altında: iki profil aynı cümleyi görür.
 */
import i18n from "@/i18n";
import type { Bolum } from "@/tutorial/engine";
import { bolumKaydet } from "@/tutorial/registry";

export const SIMULATION: Bolum = {
  id: "sim",
  baslik: () => i18n.t("dema.ogretici.baslik"),
  ekranlar: ["simulator"],
  adimlar: [
    {
      id: "sim.a1", ekran: null, hedef: "menu-daha-fazla", beklenen: "ileri",
      metin: () => i18n.t("dema.ogretici.yer", { dugme: i18n.t("kabuk.menu.dahaFazla"), ad: i18n.t("kabuk.menu.simulasyon") }),
    },
    { id: "sim.a2", ekran: "simulator", hedef: null, metin: () => i18n.t("dema.ogretici.sahne"), beklenen: "ileri" },
    { id: "sim.a3", ekran: "simulator", hedef: null, metin: () => i18n.t("dema.ogretici.ayar"), beklenen: "ileri" },
    { id: "sim.a6", ekran: "simulator", hedef: null, metin: () => i18n.t("dema.ogretici.olcu"), beklenen: "ileri" }, // Y848
    { id: "sim.a4", ekran: "simulator", hedef: null, metin: () => i18n.t("dema.ogretici.canli"), beklenen: "ileri" },
    { id: "sim.a5", ekran: "simulator", hedef: null, metin: () => i18n.t("dema.ogretici.deger"), beklenen: "ileri" },
  ],
};

export function registerSimulation(): void {
  for (const profile of ["veterinarian", "researcher"] as const) {
    for (const device of ["masaustu", "telefon"] as const) bolumKaydet(profile, device, SIMULATION);
  }
}

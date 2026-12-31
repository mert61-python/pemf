// Author: mertaygn, cglrgrkn
/**
 * GÖSTERİM KİPİNİN ADIMLARI (senaryo §9, E:G8.3) — yalnız VERİ; motor ve düğme `tutorial/demo.ts` + `DemoButton`.
 * Ad alanı `ogreticiEvSahibi.gosterim` (ayrı ad alanı açılmadı).
 *
 * - Kurulu olmayan profilin adımları atlanır → her adım TEK BAŞINA anlaşılır, metinler profil SAYISI söylemez.
 * - Örnek seans baştan sürer: Ana Ekran'daki seans kartı ve ACİL DURDUR yalnız seans varken çizilir. ACİL DURDUR yalnız gösterilir.
 * - İki cihazda aynı; yalnız araştırma adımının hedefi ayrı: seans sürerken telefonda AI Pro sekmesi alt menünün arkasında kalır → menü öğesi.
 */
import i18n from "@/i18n";
import { gosterimKaydet, type Gosterim } from "@/tutorial/demo";
import type { Cihaz, Hedef } from "@/tutorial/engine";
import { HOME_STOP } from "@/tutorial/sections/stopTargets";

const gosterim = (arastirmaHedefi: Hedef): Gosterim => ({
  id: "gosterim",
  baslik: () => i18n.t("ogreticiEvSahibi.gosterim.baslik"),
  ekranlar: [],
  hazirla: (a) => a.seansBaslat(),
  adimlar: [
    { id: "gosterim.a1", profil: "veterinarian", ekran: "dashboard", hedef: null, metin: () => i18n.t("ogreticiEvSahibi.gosterim.a1"), beklenen: "ileri" },
    {
      id: "gosterim.a2", profil: "veterinarian", ekran: "dashboard", hedef: "ana-seans-karti", metin: () => i18n.t("ogreticiEvSahibi.gosterim.a2"),
      beklenen: "ileri",
    },
    {
      id: "gosterim.a3", profil: "veterinarian", ekran: "dashboard", hedef: HOME_STOP, metin: () => i18n.t("ogreticiEvSahibi.gosterim.a3"),
      beklenen: "anladim",
    },
    {
      id: "gosterim.a4", profil: "researcher", ekran: "control", hedef: arastirmaHedefi, metin: () => i18n.t("ogreticiEvSahibi.gosterim.a4"),
      beklenen: "ileri",
    },
    { id: "gosterim.a5", profil: "pet_owner", ekran: "ai", hedef: "pet-secim", metin: () => i18n.t("ogreticiEvSahibi.gosterim.a5"), beklenen: "ileri" },
    { id: "gosterim.a6", profil: "pet_owner", ekran: "ai", hedef: "menu-gecmis", metin: () => i18n.t("ogreticiEvSahibi.gosterim.a6"), beklenen: "ileri" },
  ],
});

export const GOSTERIM: Record<Cihaz, Gosterim> = { masaustu: gosterim("kontrol-sekme-aipro"), telefon: gosterim("menu-control") };

export function kaydetGosterim(): void {
  gosterimKaydet("masaustu", GOSTERIM.masaustu);
  gosterimKaydet("telefon", GOSTERIM.telefon);
}

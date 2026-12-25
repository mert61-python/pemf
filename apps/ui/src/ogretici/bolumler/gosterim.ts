// Author: mertaygn, cglrgrkn
/**
 * GÖSTERİM KİPİNİN ADIMLARI (senaryo §9, E:G8.3) — yalnız VERİ; motor ve düğme `ogretici/gosterim.ts` + `GosterimDugmesi`. İki cihazda aynı.
 * Ad alanı `ogreticiEvSahibi.gosterim` (ayrı ad alanı açılmadı).
 *
 * - Kurulu olmayan profilin adımları atlanır → her adım TEK BAŞINA anlaşılır, metinler profil SAYISI söylemez.
 * - Örnek seans baştan sürer: Ana Ekran'daki seans kartı ve ACİL DURDUR yalnız seans varken çizilir. ACİL DURDUR yalnız gösterilir.
 */
import i18n from "@/i18n";
import { gosterimKaydet, type Gosterim } from "@/ogretici/gosterim";

export const GOSTERIM: Gosterim = {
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
      id: "gosterim.a3", profil: "veterinarian", ekran: "dashboard", hedef: "ana-acil-durdur", metin: () => i18n.t("ogreticiEvSahibi.gosterim.a3"),
      beklenen: "anladim",
    },
    {
      id: "gosterim.a4", profil: "researcher", ekran: "control", hedef: "kontrol-sekme-aipro", metin: () => i18n.t("ogreticiEvSahibi.gosterim.a4"),
      beklenen: "ileri",
    },
    { id: "gosterim.a5", profil: "pet_owner", ekran: "ai", hedef: "pet-kamera", metin: () => i18n.t("ogreticiEvSahibi.gosterim.a5"), beklenen: "ileri" },
    { id: "gosterim.a6", profil: "pet_owner", ekran: "ai", hedef: "menu-gecmis", metin: () => i18n.t("ogreticiEvSahibi.gosterim.a6"), beklenen: "ileri" },
  ],
};

export function kaydetGosterim(): void {
  gosterimKaydet("masaustu", GOSTERIM);
  gosterimKaydet("telefon", GOSTERIM);
}

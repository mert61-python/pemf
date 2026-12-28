// Author: mertaygn, cglrgrkn
/**
 * Kedi yüzü ağrı sonucunun sözü, tek yerden: sonuç kartı, "son analiz" paneli, geçmiş satırı ile ayrıntısı, hasta sayfası (H4-D.1, H4-D.3).
 *
 * Örtülü bir kulak ya da göz puanı DÜŞÜRÜR (D1.E09). Bu yüzden yüz noktalarının göründüğü doğrulanmadıysa, ya da kayıtta bu bilgi hiç yoksa (eski
 * kayıt), "ağrı yok" kesin söylenmez. PDF'teki eşi: `reports/ai_report_items.py:_painless_unverified_score`.
 */
import i18n from "i18next";
import { fgsBandi, type FgsBant } from "@/utils/fgsBand";

/** Yanıt yüz noktalarının göründüğünü açıkça söylüyor mu? Bilgi yoksa hayır. */
export const faceVerified = (result: unknown): boolean =>
  (result as { nokta_gorunurlugu_dogrulanmadi?: unknown } | null | undefined)?.nokta_gorunurlugu_dogrulanmadi === false;

/** Puan "ağrı yok" bandında ama yüz doğrulanmadı: kesin söz söylenmez. */
export const painFreeUnverified = (result: unknown): boolean =>
  fgsBandi(result as Parameters<typeof fgsBandi>[0]) === "agriYok" && !faceVerified(result);

/** Hayvan sahibine tek cümle. */
export function ownerPainText(band: FgsBant, verified: boolean): string {
  switch (band) {
    case "tespitYok": return i18n.t("ai.hayvanSahibi.ozet.tespitYok");
    case "agriYok": return verified ? i18n.t("ai.hayvanSahibi.ozet.agriYok") : i18n.t("ai.fgs.agriYokDogrulanmadi");
    case "hafif": return i18n.t("ai.hayvanSahibi.ozet.hafif");
    default: return i18n.t("ai.hayvanSahibi.ozet.agri");
  }
}

/** Hekimin sonuç başlığı. */
export function clinicianPainText(band: Exclude<FgsBant, "tespitYok">, verified: boolean): string {
  switch (band) {
    case "agriYok": return verified ? i18n.t("ai.fgs.agriYok.baslik") : i18n.t("ai.fgs.agriYokDogrulanmadi");
    case "hafif": return i18n.t("ai.fgs.hafif.baslik");
    case "orta": return i18n.t("ai.fgs.orta.baslik");
    case "siddetli": return i18n.t("ai.fgs.siddetli.baslik");
  }
}

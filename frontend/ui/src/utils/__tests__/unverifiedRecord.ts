// Author: mertaygn, cglrgrkn
/** H4-D.3 — yüzü doğrulanmamış, ağrı işareti görülmeyen tek kayıt: sevk edilen modelin yazdığı biçim. Sunucu eşi: `test_ai_report_pdf_unverified_face.py`. */
import i18n from "i18next";
import type { AnalysisRecord } from "@/utils/analysisRecord";

export const UNVERIFIED: AnalysisRecord = {
  id: 7, created_at: "2026-12-26T17:10:00", mode: "pet_owner", module_id: "landmark", module_label: "Yüz Ağrısı", patient_name: "Boncuk", patient_uuid: "h1",
  operator_email: "a@x.com", input_type: "image", result_summary: "FGS 1/10 (Ağrı yok)", confidence: null, review_status: "",
  result_detail: { fgs_total: 1, detected: true, pain: false, pain_level: "No Pain", nokta_gorunurlugu_dogrulanmadi: true },
};
export const VERIFIED: AnalysisRecord = { ...UNVERIFIED, result_detail: { ...(UNVERIFIED.result_detail as object), nokta_gorunurlugu_dogrulanmadi: false } };
/** Bu bilgi yazılmadan önceki kayıtlar: ayrıntıda alan yok; ayrıntı hiç yok. */
export const OLDER: AnalysisRecord[] = [{ ...UNVERIFIED, result_detail: { fgs_total: 1, pain_level: "No Pain" } }, { ...UNVERIFIED, result_detail: null }];

/** Metinde geçen kesin "ağrı yok" sözleri. */
export const certainClaims = (text: string): string[] =>
  [i18n.t("ai.hayvanSahibi.ozet.agriYok"), i18n.t("ai.fgs.agriYok.baslik"), "Ağrı yok", "rahat görünüyor"].filter((claim) =>
    text.toLocaleLowerCase("tr").includes(claim.toLocaleLowerCase("tr")));

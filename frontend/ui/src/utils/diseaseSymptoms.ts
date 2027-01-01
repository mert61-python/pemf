// Author: mertaygn, cglrgrkn
/**
 * Belirti formunun alanları ↔ hastalık modelinin girdi adları: TEK eşleme (modeldeki eşi `inference_cat_disease.py`).
 * GK6 YENİ-A8: model bir belirtinin YOKLUĞUNU da etken sayar; ekran seçilmeyen belirtiyi "En çok etkileyen" diye yazıyordu.
 */
import i18n from "i18next";

/** Ölçüm kutusu → modelin girdi adı. */
export const OLCUM_OZELLIGI = { age: "Age", weight: "Weight", hr: "Heart_Rate", temp: "Body_Temperature", duration: "Duration_days" } as const;

/** Belirti düğmeleri, modelin belirti sırasıyla (sunucuya sıra numarası gider). BG47: ev sahibinde uzman terimi iki belirti günlük dilde. */
export const belirtiDugmeleri = (evSahibi: boolean) => [
  { ozellik: "Appetite_Loss_bin", ad: i18n.t("ai.hastalik.semptom.istahKaybi") },
  { ozellik: "Vomiting_bin", ad: i18n.t("ai.hastalik.semptom.kusma") },
  { ozellik: "Diarrhea_bin", ad: i18n.t("ai.hastalik.semptom.ishal") },
  { ozellik: "Coughing_bin", ad: i18n.t("ai.hastalik.semptom.oksuruk") },
  { ozellik: "Labored_Breathing_bin", ad: i18n.t("ai.hastalik.semptom.solunumGuclugu") },
  { ozellik: "Lameness_bin", ad: i18n.t("ai.hastalik.semptom.topallik") },
  { ozellik: "Skin_Lesions_bin", ad: evSahibi ? i18n.t("ai.hastalik.semptom.sahip.deriLezyonlari") : i18n.t("ai.hastalik.semptom.deriLezyonlari") },
  { ozellik: "Nasal_Discharge_bin", ad: i18n.t("ai.hastalik.semptom.burunAkintisi") },
  { ozellik: "Eye_Discharge_bin", ad: i18n.t("ai.hastalik.semptom.gozAkintisi") },
  { ozellik: "has_Lethargy", ad: i18n.t("ai.hastalik.semptom.halsizlik") },
  { ozellik: "has_Weight_Loss", ad: i18n.t("ai.hastalik.semptom.kiloKaybi") },
  { ozellik: "has_Sneezing", ad: i18n.t("ai.hastalik.semptom.hapsirma") },
  { ozellik: "has_Dehydration", ad: evSahibi ? i18n.t("ai.hastalik.semptom.sahip.dehidrasyon") : i18n.t("ai.hastalik.semptom.dehidrasyon") },
  { ozellik: "has_Fever", ad: i18n.t("ai.hastalik.semptom.ates") },
] as const;

/** Y858: solunum güçlüğü seçildi mi? Hayvan sahibine beklemeden veterinere gitmesi söylenir. */
export const solunumGucluguVar = (secili: readonly number[]): boolean => belirtiDugmeleri(true).some((b, i) => b.ozellik === "Labored_Breathing_bin" && secili.includes(i));

export type HastalikOzelligi = (typeof OLCUM_OZELLIGI)[keyof typeof OLCUM_OZELLIGI] | ReturnType<typeof belirtiDugmeleri>[number]["ozellik"];

type Aciklama = { top_features?: { feature: string; attribution: number }[] };

/** Etken listesinde yalnız kullanıcının GİRDİĞİ değerler kalır; ekran, kayıt ve rapor bu listeyi okur. Açıklama gelmediyse null. */
export const girilenEtkenler = <T extends Aciklama>(xai: T | null | undefined, girilen: readonly string[]): T | null =>
  xai ? { ...xai, top_features: (xai.top_features ?? []).filter((oz) => girilen.includes(oz.feature)) } : null;

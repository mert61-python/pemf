// Author: mertaygn, cglrgrkn
/**
 * Hayvan sahibinin raporu (UX-051, DA-16 / BG40): düğmenin adı ve bilgisayardaki Raporlar klasörü — sonuç kartı, Geçmiş ve tanıtım
 * aynı kaynaktan. Bilgisayarda düğme göndermez, dosya kaydeder; adı bunu söyler. Telefonda paylaşma penceresi açılır.
 */
import { Platform } from "react-native";
import i18n from "i18next";

import { apiPost } from "@/services/apiClient";
import { emitToast } from "@/services/toastBridge";

export const raporDugmesiEtiketi = (): string =>
  Platform.OS === "web" ? i18n.t("ai.hayvanSahibi.veterinerRaporu") : i18n.t("ai.hayvanSahibi.veterinereGonder");

/** Uzun dosya adı satır sonunda tarihin ortasından değil alt çizgiden bölünür: görünmez işaretler yalnız ekrandaki yazıya eklenir. */
export const dosyaAdiYazisi = (ad: string): string => ad.replace(/-/g, "-\u2060").replace(/_/g, "_\u200B");

/** Klasörü BU bilgisayarda açma isteği. Açılamazsa `neden` sunucunun cümlesidir: klasörün yerini ve ne yapılacağını söyler. */
export async function klasorAcIstegi(uc: string): Promise<{ status?: string; yol: string; neden: string }> {
  let neden = "";
  const r = await apiPost<{ status: string; yol?: string } | null>(uc, {}, null, { gerekceyiCagiranGosterir: true, onHttpError: (_durum, detay) => { neden = detay || ""; } });
  return { status: r?.status, yol: r?.yol ?? "", neden };
}

/** Raporlar klasörünü BU bilgisayarda aç (sunucu açar); sonucu bildirir. */
export async function raporKlasorunuAc(): Promise<void> {
  const r = await klasorAcIstegi("/history/raporlar_klasoru/ac");
  if (r.status === "success") emitToast(i18n.t("seans.gecmis.raporKlasoruAcildi", { yol: r.yol }), "success");
  else if (r.status === "uzak") emitToast(i18n.t("seans.gecmis.raporKlasoruUzak", { yol: r.yol }), "info");
  else emitToast(r.neden || i18n.t("seans.gecmis.raporKlasoruAcilamadi"), "error");
}

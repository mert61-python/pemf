// Author: mertaygn, cglrgrkn
import i18n from "i18next";
import { ondalikMetni } from "@/i18n/lang";

/**
 * SHP-14 e (istem 136B G5b-4a): AI Geçmişi kaydında "FGS null/10 (Kedi yüzü tespit edilemedi)" yazıyordu — kayıt özeti
 * (`AiHubScreen.summarizeVision`) yüz bulunamayan sonucun boş puanını metne basıyordu. Yeni kayıtlar "Kedi yüzü bulunamadı" yazar;
 * ESKİ kayıtlar (veritabanında) ve yeni TR veri özeti GÖSTERİMDE etkin dile çevrilir. Öteki özetler AYNEN (veri; S-I18N-P1.2 deseni);
 * YENİ-A7: yalnız noktalı yüzde ("Kapanma %43.21") gösterirken dilin ondalığıyla yazılır.
 */
const YUZ_YOK = /^(FGS (null|undefined|-1)\/10\b.*|Kedi yüzü bulunamadı)$/;

export function aiOzetGosterimi(ozet: string | null | undefined): string {
  const s = String(ozet ?? "").trim();
  return YUZ_YOK.test(s) ? i18n.t("ai.sonucOzeti.yuzBulunamadi")
    : s.replace(/%(\d+\.(\d+))/g, (_, sayi: string, kesir: string) => `%${ondalikMetni(Number(sayi), kesir.length)}`);
}

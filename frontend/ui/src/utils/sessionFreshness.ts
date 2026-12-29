// Author: mertaygn, cglrgrkn
import type { DashboardSnapshot } from "@/types/domain";

/** Başlatınca kartın ilk ölçümü birkaç saniye sonra gelir; bu süre içinde "VERİ DOĞRULANMADI" yanlış alarmdı (tasarım s. 91). */
export const STARTING_SECONDS = 3;

/**
 * BG96 — süren seans kaydı bobinlerin çalıştığını göstermez: kablo çekilince ya da cihaz kilitlenince kayıt bir süre daha açık kalır ve
 * ekranda yeşil "… için seans sürüyor" duruyordu. Kart bağlı değilken ya da kilitliyken "sürüyor" DENMEZ ("durum doğrulanamadı").
 * Canlı durum hiç gelmediyse (`haveRealData` false) başlangıç değeri kanıt sayılmaz.
 */
export function sessionUnverified(snapshot: Pick<DashboardSnapshot, "stm" | "estopMandali">, haveRealData?: boolean): boolean {
  if (haveRealData === false) return false;
  return (typeof snapshot.stm === "string" && snapshot.stm !== "online") || snapshot.estopMandali?.aktif === true;
}

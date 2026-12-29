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

/**
 * GK6 YENİ-A17 — ACİL DURDUR'dan sonra bobinlerin durduğu KANITLI mı? Kanıtlıysa ekran "bağlantı bayat" yerine durduğunu yazar; seans yine
 * `sessionUnverified` kalır (sayaç işlemez, "sürüyor" denmez). `running:false` tek başına kanıt değildir: sunucu onu teyitten bağımsız yayınlar
 * → bu kilitten sonra gelmiş olumlu `estopTeyit` şarttır. Eksik ya da eski her bilgi "kanıt yok"tur.
 */
export function stoppedByLatch(
  { snapshot, wsConnected, telemetryStale, haveRealData }: {
    snapshot: Pick<DashboardSnapshot, "stm" | "coils" | "estopMandali" | "estopTeyit">;
    wsConnected: boolean;
    telemetryStale: boolean;
    haveRealData: boolean;
  },
  /** `useYerelTeyitsiz()`: bu ekrandaki basış doğrulanamadı. */
  localUnconfirmed: boolean,
): boolean {
  const { stm, coils, estopMandali: latch, estopTeyit: proof } = snapshot;
  if (localUnconfirmed || !wsConnected || telemetryStale || !haveRealData || stm !== "online") return false;
  if (!coils?.length || coils.some((c) => c.running)) return false;
  return latch?.aktif === true && proof?.teyitli === true && (proof.zaman ?? 0) >= (latch.zaman ?? Infinity);
}

// Author: mertaygn, cglrgrkn
/**
 * `/session/active`in son yanıtı: süren seansın geçen ve KALAN süresi. Canlı yayının (`activeTreatment.durationSec`) toplamı seans ortasında
 * süre değişince eski kalır (D1.70); doğru kalan süreyi yalnız bu yanıt bilir. İzleyen varken 2 sn'de bir okunur; aynı ucu zaten okuyan
 * ekran (`useSessionControl`) sorduğunu bildirir ve yanıtı buraya yazar, ikinci istek gitmez.
 */
import { apiGet } from "@/services/apiClient";

export interface SessionActiveResponse {
  is_active?: boolean;
  mode?: string;
  frequency?: number;
  intensity?: number;
  duration_minutes?: number;
  elapsed_sec?: number;
  remaining_sec?: number;
  /** BG60 · Y776: süre şu an işliyor mu — AI Pro'da bobinler sürülmüyorken false (eski sunucuda yok → işliyor). */
  sure_isliyor?: boolean;
  /** D1.66: seansın DB satır kimliği (gözlem notu O satıra yazılsın). */
  db_session_id?: number | null;
  /** KT1b (Y402): Kontrol'ün hangi Başlat'ıyla başladı ("toplu" / "bobin"; yoksa boş). */
  baslatma_turu?: string;
  /** BG20: seansın hedefi (Hazır ayar); elle seansta boş, AI Pro'da yok. */
  target_condition?: string;
}

export interface SessionReading {
  elapsedSec: number;
  /** Süresiz seansta (ya da eski sunucuda) `null`. */
  remainingSec: number | null;
  ticking: boolean;
  /** İstemci saatiyle geliş anı (sn). */
  at: number;
}

export const READ_EVERY_MS = 2000;

let last: SessionReading | null = null;
let screenAskedAt = 0;
let timer: ReturnType<typeof setInterval> | null = null;
const watchers = new Set<() => void>();

/** Son yanıt; izleyen yokken ya da seans bitince `null`. */
export const sessionReading = (): SessionReading | null => last;

/** Ekran `/session/active`i kendisi soruyor (yanıtını `recordSession`a verecek). */
export function screenAsksSession(): void {
  screenAskedAt = Date.now();
}

/** Yanıtı kaydeder (yanıt yoksa — bağlantı — son okunan kalır, yaşı `at`ten bellidir). */
export function recordSession(response: SessionActiveResponse | null | undefined): void {
  if (typeof response?.is_active !== "boolean" || !watchers.size) return;
  last =
    response.is_active && typeof response.elapsed_sec === "number"
      ? {
          elapsedSec: response.elapsed_sec,
          remainingSec: response.remaining_sec ? response.remaining_sec : null,
          ticking: response.sure_isliyor !== false,
          at: Date.now() / 1000,
        }
      : null;
  watchers.forEach((changed) => changed());
}

async function read(): Promise<void> {
  if (Date.now() - screenAskedAt < READ_EVERY_MS + 250) return; // ekran soruyor; bırakırsa buradan okunur
  recordSession(await apiGet<SessionActiveResponse | null>("/session/active", null, { silent: true }).catch(() => null));
}

/** Süren seansı izler; ilk izleyenle okuma başlar, son izleyenle durur. */
export function watchSession(changed: () => void): () => void {
  watchers.add(changed);
  if (!timer) {
    timer = setInterval(() => void read(), READ_EVERY_MS);
    void read();
  }
  return () => {
    watchers.delete(changed);
    if (watchers.size || !timer) return;
    clearInterval(timer);
    timer = null;
    last = null;
  };
}

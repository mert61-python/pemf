// Author: mertaygn, cglrgrkn
import { gecenSn } from "@/services/ikizKoprusu";
import type { SessionReading } from "@/services/sessionReading";
import type { ActiveTreatment } from "@/types/domain";

export interface SessionClock {
  elapsedSec: number;
  /** Süresiz seansta `null`. */
  remainingSec: number | null;
  /** AI Pro duraklarken `false`: süre ilerlemez. */
  ticking: boolean;
}

/** Bu kadar eski okuma kullanılmaz (sn): seansın süresi canlı yayından sayılır. */
const READING_MAX_AGE_SEC = 10;

/**
 * Süren seansın saati. Üst çubuk, seans kartı ve AI Pro paneli aynı anda aynı sayıyı yazsın diye TEK hesap; yazımı da ortaktır: `clockText`.
 * Önce sunucunun son `/session/active` yanıtı (seans ortasında değişen süreyi yalnız o bilir) + gelişinden bu yana geçen; o yoksa canlı
 * yayının kendi geçen süresi (`gecenSn`). Canlı yayın "duraklıyor" diyorsa süre o an durur, yanıt beklenmez.
 */
export function sessionClock(session: ActiveTreatment | null | undefined, reading: SessionReading | null, nowSec: number): SessionClock | null {
  if (!session?.isActive) return null;
  const paused = session.sureIsliyor === false;
  const age = reading ? Math.max(0, nowSec - reading.at) : Infinity;
  if (reading && age <= READING_MAX_AGE_SEC && (reading.ticking !== paused)) {
    const gone = reading.ticking ? Math.floor(age) : 0;
    return {
      elapsedSec: reading.elapsedSec + gone,
      remainingSec: reading.remainingSec === null ? null : Math.max(0, reading.remainingSec - gone),
      ticking: reading.ticking,
    };
  }
  const elapsedSec = gecenSn(session, nowSec);
  if (elapsedSec === null) return null;
  const total = reading && reading.remainingSec !== null ? reading.elapsedSec + reading.remainingSec : session.durationSec;
  return { elapsedSec, remainingSec: total > 0 ? Math.max(0, total - elapsedSec) : null, ticking: !paused };
}

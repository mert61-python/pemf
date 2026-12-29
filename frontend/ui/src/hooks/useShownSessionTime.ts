// Author: mertaygn, cglrgrkn
import { useEffect, useRef } from "react";
import { useSessionClock } from "@/hooks/useSessionClock";
import { STARTING_SECONDS } from "@/utils/sessionFreshness";

interface Time {
  elapsedSec: number;
  /** Süresiz seansta 0. */
  remainingSec: number;
}

export interface SessionTimeInput extends Time {
  /** Ekranın izlediği seans sürüyor. `elapsedSec` / `remainingSec` kancanın (`useSessionControl`) sayacıdır. */
  active: boolean;
  /** Seansın durumu doğrulanamıyor (bağlantı, canlı veri ya da kart). */
  stale: boolean;
  /** Bağlantı ve kart yerinde: yalnız ilk bilgi bekleniyor olabilir. */
  awaitingFirstData: boolean;
}

export interface ShownSessionTime extends Time {
  /** AI Pro duraklıyor. */
  paused: boolean;
  /** Süre son doğrulanan değerde duruyor. */
  frozen: boolean;
  /** Durmayan değer: biten seansın satırı ve kaydı bundan yazılır. */
  current: Time;
}

/** Aynı seansta kancanın sayacı ile sunucunun saati en çok bu kadar (sn) ayrı olur; sayaç bundan geride ise seans yenidir. */
const SAME_SESSION_SLACK = 5;

/** Son doğrulanan süre. Ekran değişince de kalır: Ana Ekran ile Seans aynı sayıyı yazar. */
const lastVerified: { time: Time | null } = { time: null };

/**
 * Süren seansın ekranda yazan süresi (BG79). Durum doğrulanamıyorken süre uydurulmaz: son doğrulanan değerde durur, bilgi dönünce sunucunun
 * süresinden sürer. Yeni başlayan seansın ilk bilgisi beklenirken ("BAŞLIYOR") durmaz. Yalnız gösterimdir: seansı kapatan sayaç işler.
 */
export function useShownSessionTime({ active, stale, awaitingFirstData, elapsedSec, remainingSec }: SessionTimeInput): ShownSessionTime {
  const clock = useSessionClock();
  const wasActive = useRef(false);
  const current: Time = clock ? { elapsedSec: clock.elapsedSec, remainingSec: clock.remainingSec ?? 0 } : { elapsedSec, remainingSec };
  // Ekran yeni açılırken seansın bilgisi henüz gelmemiştir (`active` false, sayaç 0): son doğrulanan süre silinmez.
  const newSession = active && lastVerified.time !== null && lastVerified.time.elapsedSec > current.elapsedSec + SAME_SESSION_SLACK;
  const kept = newSession ? null : lastVerified.time;
  const starting = kept === null && awaitingFirstData && elapsedSec <= STARTING_SECONDS;
  const frozen = active && stale && !starting;
  const shown = frozen ? (kept ?? current) : current;
  const verified = frozen || (active && !stale);
  useEffect(() => {
    const ended = wasActive.current && !active;
    wasActive.current = active;
    if (verified) lastVerified.time = shown;
    else if (ended || newSession) lastVerified.time = null;
  });
  return { ...shown, paused: clock?.ticking === false, frozen, current };
}

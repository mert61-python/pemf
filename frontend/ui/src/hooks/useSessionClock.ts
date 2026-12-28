// Author: mertaygn, cglrgrkn
import { useEffect, useState } from "react";
import { useLiveData } from "@/context/LiveDataContext";
import { sessionReading, watchSession } from "@/services/sessionReading";
import { sessionClock, type SessionClock } from "@/utils/sessionClock";
import { sessionUnverified } from "@/utils/sessionFreshness";

/**
 * Süren seansın saati (`sessionClock`). Seans yoksa ya da durumu doğrulanamıyorsa (bağlantı koptu, veri eskidi, cihaz kilitli) `null`:
 * süre uydurulmaz. Bütün sayaçlar duvar saatinin saniye başında birlikte ilerler.
 */
export function useSessionClock(): SessionClock | null {
  const { snapshot, wsConnected, telemetryStale, haveRealData } = useLiveData();
  const session = snapshot?.activeTreatment;
  const verified = session?.isActive === true && wsConnected && !telemetryStale && !sessionUnverified(snapshot, haveRealData);
  const [, redraw] = useState(0);
  const clock = verified ? sessionClock(session, sessionReading(), Date.now() / 1000) : null;
  const ticking = clock?.ticking === true;
  useEffect(() => (verified ? watchSession(() => redraw((n) => n + 1)) : undefined), [verified]);
  useEffect(() => {
    if (!ticking) return undefined;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(() => {
        redraw((n) => n + 1);
        next();
      }, 1000 - (Date.now() % 1000));
    };
    next();
    return () => clearTimeout(timer);
  }, [ticking]);
  return clock;
}

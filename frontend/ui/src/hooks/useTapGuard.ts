// Author: mertaygn, cglrgrkn
/**
 * BG92 — ekran, basılan düğme yüzünden yer değiştirince (form kapanır, kart yukarı kayar) çift basışın İKİNCİSİ parmağın altına yeni gelen
 * öğeye gidiyordu ("Kaydet"e iki kez basan hastayı silme penceresini açıyordu). `hold()` sonrası `TAP_GUARD_MS` boyunca `held` true olur;
 * çağıran o bölgeye `pointerEvents="none"` verir. ⚠️ ACİL DURDUR / DURDUR içeren bir bölgeye VERİLMEZ.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const TAP_GUARD_MS = 500;

export function useTapGuard(): { held: boolean; hold: () => void } {
  const [held, setHeld] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hold = useCallback(() => {
    clearTimeout(timer.current);
    setHeld(true);
    timer.current = setTimeout(() => setHeld(false), TAP_GUARD_MS);
  }, []);
  return { held, hold };
}

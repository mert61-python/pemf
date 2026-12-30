// Author: mertaygn, cglrgrkn
/**
 * BG92 — ekran, basılan düğme yüzünden yer değiştirince (form kapanır, kart yukarı kayar) çift basışın İKİNCİSİ parmağın altına yeni gelen
 * öğeye gidiyordu ("Kaydet"e iki kez basan hastayı silme penceresini açıyordu). `hold()` sonrası `TAP_GUARD_MS` boyunca `held` true olur;
 * çağıran o bölgeye `pointerEvents="none"` verir. ⚠️ ACİL DURDUR / DURDUR içeren bir bölgeye VERİLMEZ.
 * Kendini kapatan pencere alttaki bölgeyi bilmez → `closeAfterTapGuard`: basıştan `TAP_GUARD_MS` sonra kapanır, ikinci basış pencerede kalır.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const TAP_GUARD_MS = 500;

let navigatedAt = -Infinity;
/** Ekran değiştiren basış: menü, sekme, hasta sayfasındaki «Seans Başlat». */
export const markNavigation = (): void => { navigatedAt = Date.now(); };
/** Ekran az önce bir basışla mı açıldı — ikinci basış yeni ekranın düğmesine gidebilir. Saat geri alındıysa hayır (düğme kapalı kalmaz). */
export const justNavigated = (): boolean => { const since = Date.now() - navigatedAt; return since >= 0 && since < TAP_GUARD_MS; };

/** `pressedAt` (`Date.now()`) anındaki basıştan `TAP_GUARD_MS` geçince kapatır; süre dolduysa hemen (sunucu yanıtı zaten o kadar sürdü). */
export function closeAfterTapGuard(pressedAt: number, close: () => void): void {
  const left = Math.min(TAP_GUARD_MS, pressedAt + TAP_GUARD_MS - Date.now()); // saat geri alınırsa en çok TAP_GUARD_MS
  if (left <= 0) close();
  else setTimeout(close, left);
}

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

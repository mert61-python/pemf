// Author: mertaygn, cglrgrkn
/**
 * BG92 — ekran, basılan düğme yüzünden yer değiştirince (form kapanır, kart yukarı kayar) çift basışın İKİNCİSİ parmağın altına yeni gelen
 * öğeye gidiyordu ("Kaydet"e iki kez basan hastayı silme penceresini açıyordu). `hold()` sonrası `TAP_GUARD_MS` boyunca `held` true olur;
 * çağıran o bölgeye `pointerEvents="none"` verir. ⚠️ ACİL DURDUR / DURDUR içeren bir bölgeye VERİLMEZ.
 * Kendini kapatan pencere alttaki bölgeyi bilmez → `closeAfterTapGuard`: basıştan `TAP_GUARD_MS` sonra kapanır, ikinci basış pencerede kalır.
 * Ortak pencereler bunu kendileri yapar (`useHeldAfterPress` + `TapGuardLayer`); çağıran bir şey eklemez.
 * BOBİN BAŞLATAN basış (Kontrol'ün Başlat'ları, bobin kartının Başlat'ı) `screenJustChanged()` iken İŞLENMEZ; durdurma hiçbir zaman beklemez.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export const TAP_GUARD_MS = 500;

/** `at` (`Date.now()`) anından bu yana `TAP_GUARD_MS` geçmedi mi. Saat geri alındıysa hayır (düğme kapalı kalmaz). */
export const withinTapGuard = (at: number): boolean => { const since = Date.now() - at; return since >= 0 && since < TAP_GUARD_MS; };

let changedAt = -Infinity;
/** Parmağın altındaki içerik değişti: başka ekran, kapanan pencere / liste, seçilen hasta, değişen sekme. */
export const markScreenChange = (): void => { changedAt = Date.now(); };
/** İçerik az önce mi değişti — çift basışın ikincisi, yerine gelen düğmeye gidebilir. */
export const screenJustChanged = (): boolean => withinTapGuard(changedAt);
let closedAt = -Infinity;
const markClosed = (): void => { markScreenChange(); closedAt = Date.now(); };
/** Bir pencere ya da açılır liste az önce mi kapandı: ekranın öteki değişmelerini (sekme, bobin kartı) saymaz. */
export const windowJustClosed = (): boolean => withinTapGuard(closedAt);
/** Pencere ya da açılır liste kapanınca (sökülünce de) altındaki ekran parmağın altına gelir. */
export function useMarkOnClose(open: boolean): void {
  useLayoutEffect(() => (open ? markClosed : undefined), [open]);
}

/** `pressedAt` (`Date.now()`) anındaki basıştan `TAP_GUARD_MS` geçince kapatır; süre dolduysa hemen (sunucu yanıtı zaten o kadar sürdü).
 *  Dönen işlev bekleyen kapanışı iptal eder. */
export function closeAfterTapGuard(pressedAt: number, close: () => void): () => void {
  const left = Math.min(TAP_GUARD_MS, pressedAt + TAP_GUARD_MS - Date.now()); // saat geri alınırsa en çok TAP_GUARD_MS
  const timer = left > 0 ? setTimeout(close, left) : undefined;
  if (left <= 0) close();
  return () => clearTimeout(timer);
}

let windowPressedAt = -Infinity;
/** Açık bir pencerenin içine basıldı (`TapGuardLayer`). Pencerenin ACİL DURDUR'u katmanın dışındadır, buraya yazılmaz. */
export const markWindowPress = (): void => { windowPressedAt = Date.now(); };

/**
 * Penceredeki basış yüzünden `null` olan değerin yerine, basıştan `TAP_GUARD_MS` geçene dek sonuncusunu döner: pencere o arada yerinde kalır.
 * Basışsız kapanış (sürüş başladı, kimlik değişti) beklemez. Yalnız açıkken takılan pencereyi (`x ? <Pencere/> : null`) çağıran bununla tutar.
 */
export function useHeldAfterPress<T>(value: T | null): T | null {
  const last = useRef<T | null>(null);
  const [, redraw] = useState(0);
  if (value !== null) last.current = value;
  else if (!withinTapGuard(windowPressedAt)) last.current = null;
  const held = value === null && last.current !== null;
  useEffect(() => (held ? closeAfterTapGuard(windowPressedAt, () => { last.current = null; redraw((n) => n + 1); }) : undefined), [held]);
  return last.current;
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

// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ: durdurma düğmesine yapılan basış, tarayıcı `click` üretmese de durdurur.
 * Tarayıcı savrulan sayfaya (iç liste, pencere, DEMA çerçevesi) yapılan ilk dokunuşu "kaymayı durdur" sayar ve `click` üretmez;
 * react-native-web'in `onPress`'i yalnız `click`ten geldiği için o basış durdurmuyordu. Kural: kıpırdamadan basıp kalkan parmağın `click`i
 * `CLICK_WAIT_MS` içinde gelmediyse eylem bir kez çağrılır. Kayma aranmaz: çerçevenin kayması dışarıdan görülmez, duran sayfada `click` hep gelir.
 *  · `touchend`de hemen çağrılmaz: düğme «Başlat»a dönerse ardından gelen `click` ona düşerdi. Çağrılan, basıldığı andaki eylemdir.
 *  · Parmak oynadıysa yeni savurmadır, durdurmaz (yapışkan düğme savuran parmağın altına sık düşer).
 *  · Eylem çağrıldıktan sonra o basışın geç gelen `click`i yutulur; yeni bir dokunuş yutmayı kaldırır, ikinci basış kaybolmaz.
 *  · Yavaş telefonda sayfa basış sürerken kayar, `click` parmağın altına gelen öteki düğmeye düşebilir (Y793). O tıklama ACİL DURDUR'u gerçekten
 *    gönderdiyse basış yerine ulaşmıştır, eylem ayrıca çağrılmaz; başka her durumda (daha zayıf düğme, soru, başka yer) çağrılır.
 * Telefon uygulamasında düğme kaydolur: Android'de kayan sayfadaki ilk dokunuş (C15, `coastingStopTap`) ve başka parmak ekrandayken ikinci parmak
 * (`secondFingerStop`) düğmeye varmaz, onu kaydından bulup basarlar. Parmak ACİL DURDUR'un üstündeyken düğme ekrandan kalkarsa (penceresi kapanır)
 * React Native kalkışı bildirmez: basış o anda tamamlanır (YT-27).
 */
import { useEffect, useRef, type RefObject } from "react";
import { Platform, type GestureResponderEvent, type View } from "react-native";
import { registerStopTarget } from "@/components/ui/coastingStopTap";
import { emergencyStopsSent } from "@/services/emergencyStopCount";

const STILL_PX = 10;
const CLICK_WAIT_MS = 300;
const LATE_CLICK_MS = 1500;
/** Dokunuş bundan uzun sürmez; daha eski inişin kalkışı hiç bildirilmemiş olabilir (YT-27). */
const TAP_MS = 500;
export const justPressed = (at: number): boolean => Math.abs(Date.now() - at) < TAP_MS;

export interface Spot { x: number; y: number }
export const moved = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y) > STILL_PX;
export const spotOf = ({ clientX: x, clientY: y }: { clientX: number; clientY: number }): Spot => ({ x, y });
const fingerSpot = (e: GestureResponderEvent) => spotOf((e.nativeEvent as unknown as TouchEvent).changedTouches[0]);

/** Belge düzeyinde: o sırada düğmenin yerine «Başlat» gelmiş olabilir. */
export function swallowLateClick(at: Spot): void {
  const onClick = (e: MouseEvent) => {
    if (moved(at, spotOf(e))) return;
    e.preventDefault();
    e.stopPropagation();
    off();
  };
  const off = () => {
    clearTimeout(timer);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("touchstart", off, true);
  };
  const timer = setTimeout(off, LATE_CLICK_MS);
  document.addEventListener("click", onClick, true);
  document.addEventListener("touchstart", off, true);
}

/** Parmak kalktı: bu dokunuşun `click`i beklenir, ACİL DURDUR'u göndermediyse `run` bir kez çağrılır. Yeni dokunuştan sonraki tıklama bu basışın
 * değildir. `ended`: bekleme bitti. Dönen: vazgeç. */
export function awaitClick(at: Spot, run: () => void, ended: () => void): () => void {
  let before: number | null = null;
  const reached = () => before !== null && emergencyStopsSent() !== before;
  const onClick = (e: MouseEvent) => {
    if (!moved(at, spotOf(e))) before ??= emergencyStopsSent();
  };
  const unwatch = () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("touchstart", onNewTouch, true);
  };
  const cancel = () => {
    clearTimeout(timer);
    unwatch();
    ended();
  };
  const onNewTouch = () => {
    if (reached()) {
      cancel();
      return;
    }
    before = null;
    unwatch();
  };
  const timer = setTimeout(() => {
    const done = reached();
    cancel();
    if (!done) run();
  }, CLICK_WAIT_MS);
  document.addEventListener("click", onClick, true);
  document.addEventListener("touchstart", onNewTouch, true);
  return cancel;
}

/** `own`: düğmenin çağıranda zaten bir ref'i varsa o; yoksa telefonda dönen `ref` düğmeye takılır (yayılan özelliklerin içinde).
 * `emergency`: düğme ACİL DURDUR (açık pencerenin arkasında görünürken de basılır: `stopBehindWindow`). */
export function useStopPress<A extends unknown[]>(onPress: (...args: A) => unknown, enabled = true, own?: RefObject<View | null>, emergency = false) {
  const spare = useRef<View>(null);
  const node = own ?? spare;
  const latest = useRef(onPress);
  latest.current = onPress;
  const presses = useRef(0);
  const native = Platform.OS !== "web";
  const rescue = native && enabled;
  useEffect(() => (rescue ? registerStopTarget({ node, press: () => void (latest.current as () => unknown)(), presses: () => presses.current, emergency }) : undefined), [rescue, node, emergency]);
  const heldSince = useRef(-Infinity);
  useEffect(() => () => { if (justPressed(heldSince.current)) void (latest.current as () => unknown)(); }, []);
  const finger = useRef<{ at: Spot; stop: () => void } | null>(null);
  const waiting = useRef<(() => void) | undefined>(undefined);
  if (rescue) {
    const counted = (...args: A) => {
      presses.current += 1;
      heldSince.current = -Infinity;
      return onPress(...args);
    };
    const hold = emergency ? { onPressIn: () => { heldSince.current = Date.now(); }, onPressOut: () => { heldSince.current = -Infinity; } } : null;
    return own ? { onPress: counted, ...hold } : { onPress: counted, ref: spare, ...hold };
  }
  if (native || !enabled) return { onPress };

  const dropIfMoved = (e: GestureResponderEvent) => {
    if (finger.current && moved(finger.current.at, fingerSpot(e))) finger.current = null;
  };
  return {
    onPress: (...args: A) => {
      waiting.current?.();
      return onPress(...args);
    },
    onTouchStart: (e: GestureResponderEvent) => {
      const alone = e.nativeEvent.touches.length === 1;
      finger.current = alone ? { at: fingerSpot(e), stop: () => void (onPress as () => unknown)() } : null;
    },
    onTouchMove: dropIfMoved,
    onTouchEnd: (e: GestureResponderEvent) => {
      dropIfMoved(e);
      const f = finger.current;
      finger.current = null;
      if (!f) return;
      // Bekleyen varken ikinci basış süreyi uzatmaz. Düğme ekrandan kalksa da zamanlayıcı silinmez: basış yapılmıştı.
      waiting.current ??= awaitClick(f.at, () => {
        swallowLateClick(f.at);
        f.stop();
      }, () => { waiting.current = undefined; });
    },
    onTouchCancel: () => { finger.current = null; },
  };
}

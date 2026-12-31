// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ: durdurma düğmesine yapılan basış, tarayıcı `click` üretmese de durdurur.
 * Tarayıcı savrulan sayfaya (iç liste, pencere, DEMA çerçevesi) yapılan ilk dokunuşu "kaymayı durdur" sayar ve `click` üretmez;
 * react-native-web'in `onPress`'i yalnız `click`ten geldiği için o basış durdurmuyordu. Kural: kıpırdamadan basıp kalkan parmağın `click`i
 * `CLICK_WAIT_MS` içinde gelmediyse eylem bir kez çağrılır. Kayma aranmaz: çerçevenin kayması dışarıdan görülmez, duran sayfada `click` hep gelir.
 *  · `touchend`de hemen çağrılmaz: düğme «Başlat»a dönerse ardından gelen `click` ona düşerdi. Çağrılan, basıldığı andaki eylemdir.
 *  · Parmak oynadıysa yeni savurmadır, durdurmaz (yapışkan düğme savuran parmağın altına sık düşer).
 *  · Eylem çağrıldıktan sonra o basışın geç gelen `click`i yutulur; yeni bir dokunuş yutmayı kaldırır, ikinci basış kaybolmaz.
 * Telefon uygulamasında düğme kaydolur: Android'de kayan sayfadaki ilk dokunuş (C15, `coastingStopTap`) ve başka parmak ekrandayken ikinci parmak
 * (`secondFingerStop`) düğmeye varmaz, onu kaydından bulup basarlar.
 */
import { useEffect, useRef, type RefObject } from "react";
import { Platform, type GestureResponderEvent, type View } from "react-native";
import { registerStopTarget } from "@/components/ui/coastingStopTap";

const STILL_PX = 10;
const CLICK_WAIT_MS = 300;
const LATE_CLICK_MS = 1500;

interface Spot { x: number; y: number }
const moved = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y) > STILL_PX;
const spotOf = ({ clientX: x, clientY: y }: { clientX: number; clientY: number }): Spot => ({ x, y });
const fingerSpot = (e: GestureResponderEvent) => spotOf((e.nativeEvent as unknown as TouchEvent).changedTouches[0]);

/** Belge düzeyinde: o sırada düğmenin yerine «Başlat» gelmiş olabilir. */
function swallowLateClick(at: Spot): void {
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

/** `own`: düğmenin çağıranda zaten bir ref'i varsa o; yoksa telefonda dönen `ref` düğmeye takılır (yayılan özelliklerin içinde). */
export function useStopPress<A extends unknown[]>(onPress: (...args: A) => unknown, enabled = true, own?: RefObject<View | null>) {
  const spare = useRef<View>(null);
  const node = own ?? spare;
  const latest = useRef(onPress);
  latest.current = onPress;
  const presses = useRef(0);
  const native = Platform.OS !== "web";
  const rescue = native && enabled;
  useEffect(() => (rescue ? registerStopTarget({ node, press: () => void (latest.current as () => unknown)(), presses: () => presses.current }) : undefined), [rescue, node]);
  const finger = useRef<{ at: Spot; stop: () => void } | null>(null);
  const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  if (rescue) {
    const counted = (...args: A) => {
      presses.current += 1;
      return onPress(...args);
    };
    return own ? { onPress: counted } : { onPress: counted, ref: spare };
  }
  if (native || !enabled) return { onPress };

  const settle = () => {
    clearTimeout(waiting.current);
    waiting.current = undefined;
  };
  const dropIfMoved = (e: GestureResponderEvent) => {
    if (finger.current && moved(finger.current.at, fingerSpot(e))) finger.current = null;
  };
  return {
    onPress: (...args: A) => {
      settle();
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
      waiting.current ??= setTimeout(() => {
        waiting.current = undefined;
        swallowLateClick(f.at);
        f.stop();
      }, CLICK_WAIT_MS);
    },
    onTouchCancel: () => { finger.current = null; },
  };
}

// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ: durdurma düğmesinin basışı, sayfa kendi kendine kayarken de yutulmaz.
 * Tarayıcı savrulan sayfaya yapılan ilk dokunuşu "kaymayı durdur" sayar ve `click` üretmez; react-native-web'in `onPress`'i yalnız `click`ten
 * geldiği için o basış durdurmuyordu. Yalnız EKLENEN yol: kıpırdamadan basıp kalkan parmağın `click`i `CLICK_WAIT_MS` içinde gelmediyse ve
 * sayfa o sırada kayıyorduysa eylem bir kez çağrılır. `onPress`'in kendisi değişmez.
 *  · `touchend`de hemen çağrılmaz: düğme «Başlat»a dönerse ardından gelen `click` ona düşerdi. Çağrılan, basıldığı andaki eylemdir.
 *  · Parmak oynadıysa yeni savurmadır, durdurmaz (yapışkan düğme savuran parmağın altına sık düşer).
 *  · `touchstart.cancelable` işaret DEĞİL: React'ın dinleyicileri edilgen, duran sayfada da `false` (Chromium'da ölçüldü). Kaymayı `scroll` söyler.
 */
import { useEffect, useRef } from "react";
import { Platform, type GestureResponderEvent } from "react-native";

const SCROLLING_MS = 150;
const STILL_PX = 10;
const CLICK_WAIT_MS = 100;

let lastScroll = -Infinity;
const noteScroll = () => { lastScroll = performance.now(); };

const point = (e: GestureResponderEvent) => (e.nativeEvent as unknown as TouchEvent).changedTouches[0];

export function useStopPress<A extends unknown[]>(onPress: (...args: A) => unknown, enabled = true) {
  const finger = useRef<{ x: number; y: number; at: number; stop: () => void } | null>(null);
  const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    // Aynı işlev ikinci kez eklenmez: sayfada tek dinleyici. Yakalama evresi: iç kaydırma alanlarının olayı kabarcıklanmaz.
    if (Platform.OS === "web") globalThis.document?.addEventListener("scroll", noteScroll, { capture: true, passive: true });
  }, []);

  if (Platform.OS !== "web" || !enabled) return { onPress };

  const settle = () => {
    clearTimeout(waiting.current);
    waiting.current = undefined;
  };
  const dropIfMoved = (e: GestureResponderEvent) => {
    const f = finger.current;
    if (f && Math.hypot(point(e).clientX - f.x, point(e).clientY - f.y) > STILL_PX) finger.current = null;
  };
  return {
    onPress: (...args: A) => {
      settle();
      return onPress(...args);
    },
    onTouchStart: (e: GestureResponderEvent) => {
      const { clientX: x, clientY: y } = point(e);
      const alone = e.nativeEvent.touches.length === 1;
      finger.current = alone ? { x, y, at: performance.now(), stop: () => void (onPress as () => unknown)() } : null;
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
        if (lastScroll >= f.at - SCROLLING_MS) f.stop(); // yüklü sayfada kaydırma olayı dokunuştan sonra da işlenebilir
      }, CLICK_WAIT_MS);
    },
    onTouchCancel: () => { finger.current = null; },
  };
}

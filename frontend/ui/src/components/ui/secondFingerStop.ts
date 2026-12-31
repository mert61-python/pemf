// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ (2.4.5), telefon uygulaması: ekranda başka bir parmak ya da avuç dururken durdurma düğmesine İKİNCİ parmakla basmak da durdurur.
 *  · Android bütün parmakların olayını ilk parmağın öğesine yollar (`JSTouchDispatcher`, tek hedef): düğme ikinci parmağı hiç görmez.
 *  · İki sistemde de basış ilk parmağın öğesindeyse ikinci parmak kalkınca O öğe basılmış sayılır: parmak «Başlat»ta dururken «Dur»a basmak BAŞLATIYORDU.
 * Parmağın kendi yeri iki sistemde de doğru gelir (kök koordinatı). Kökteki bu dinleyici, ikinci parmak durdurma düğmesine inince hareketi üstlenir (ilk
 * parmağın basışı iptal olur) ve parmak aynı düğmenin üstünde kalkınca o düğmenin kendi eylemini bir kez çağırır. Düğmenin üstü örtülüyse, pencere
 * açıksa ya da basış zaten olağan yoldan geldiyse çağırmaz. Listede yalnız durdurma düğmeleri vardır (`registerStopTarget`): hiçbir şey BAŞLATMAZ.
 * Sayfayı o sırada KAYDIRAN bir parmak varsa Android öteki parmağın olayını JavaScript'e hiç vermez; o hâl burada çözülemez.
 */
import type { GestureResponderEvent } from "react-native";
import { stopAt, type StopTarget } from "@/components/ui/coastingStopTap";

/** React'in çizim ağacındaki düğüm; belgelenmiş arayüz değildir → okunamazsa dinleyici hiçbir şey yapmaz, basış bugünkü gibi kalır. */
interface Fiber { type: unknown; return: Fiber | null; alternate: Fiber | null; stateNode: { node?: unknown } | null }
interface HitTest { findNodeAtPoint: (node: unknown, x: number, y: number, cb: (hit: Fiber | null) => void) => void }
const fiberOf = (o: unknown) => (o as { __internalInstanceHandle: Fiber }).__internalInstanceHandle;
const chain = (f: Fiber | null): Fiber[] => {
  const up: Fiber[] = [];
  for (let u = f; u; u = u.return) up.push(u);
  return up;
};

/** Noktada görünen, üstü örtülmemiş durdurma düğmesi. */
function visibleStop(touch: GestureResponderEvent, x: number, y: number): StopTarget | null {
  const stop = stopAt(x, y);
  if (!stop) return null;
  try {
    const hosts = chain(fiberOf(touch.target)).filter((u) => typeof u.type === "string"); // sonuncusu ekranın kökü
    if (hosts.some((u) => u.type === "RCTModalHostView")) return null;
    const button = fiberOf(stop.node.current);
    let seen = false;
    (globalThis as unknown as { nativeFabricUIManager: HitTest }).nativeFabricUIManager.findNodeAtPoint(
      hosts[hosts.length - 1].stateNode?.node, x, y, (hit) => { seen = chain(hit).some((u) => u === button || u.alternate === button); });
    return seen ? stop : null;
  } catch (e) {
    console.warn("[secondFingerStop] noktadaki öğe okunamadı; ikinci parmakla durdurma çalışmaz:", e);
    return null;
  }
}

/** Uygulamanın kökündeki görünüme bağlanan dinleyiciler. */
export function createSecondFingerStop() {
  const held = new Map<number, { stop: StopTarget; presses: number; extra: boolean }>();
  return {
    /** Hareketi üstlenme sorusu. Kök zaten üstlenmişse React sormaz → iz burada değil `onTouchStart`ta tutulur (bu sorudan SONRA gelir). */
    onStartShouldSetResponderCapture: (e: GestureResponderEvent): boolean => {
      const { touches, changedTouches: [{ pageX, pageY }] } = e.nativeEvent;
      const stop = touches.length > 1 ? visibleStop(e, pageX, pageY) : null;
      return stop !== null && !Array.from(held.values()).some((h) => h.stop === stop); // ilk parmak da aynı düğmedeyse olağan basış sürer
    },
    onTouchStart: (e: GestureResponderEvent): void => {
      const { touches, changedTouches: [{ identifier, pageX, pageY }] } = e.nativeEvent;
      const extra = touches.length > 1;
      if (!extra) held.clear();
      const stop = visibleStop(e, pageX, pageY);
      if (stop) held.set(+identifier, { stop, presses: stop.presses(), extra });
    },
    onTouchEnd: (e: GestureResponderEvent): void => {
      for (const { identifier, pageX, pageY } of e.nativeEvent.changedTouches) {
        const h = held.get(+identifier);
        held.delete(+identifier);
        if (h?.extra && h.presses === h.stop.presses() && visibleStop(e, pageX, pageY) === h.stop) h.stop.press();
      }
    },
    /** iPhone yalnız avucu da iptal edebilir: öteki parmağın basışı sürer. */
    onTouchCancel: (e: GestureResponderEvent): void => {
      for (const { identifier } of e.nativeEvent.changedTouches) held.delete(+identifier);
    },
  };
}

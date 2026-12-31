// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ (2.4.5), telefon uygulaması: ekranda başka bir parmak ya da avuç dururken durdurma düğmesine İKİNCİ parmakla basmak da durdurur.
 *  · Android bütün parmakların olayını ilk parmağın öğesine yollar (`JSTouchDispatcher`, tek hedef): düğme ikinci parmağı hiç görmez.
 *  · İki sistemde de basış ilk parmağın öğesindeyse ikinci parmak kalkınca O öğe basılmış sayılır: parmak «Başlat»ta dururken «Dur»a basmak BAŞLATIYORDU.
 * Parmağın kendi yeri iki sistemde de doğru gelir (kök koordinatı). Kökteki bu dinleyici, ikinci parmak durdurma düğmesine inince hareketi üstlenir (ilk
 * parmağın basışı iptal olur) ve parmak aynı düğmenin üstünde kalkınca o düğmenin kendi eylemini bir kez çağırır. Düğmenin üstü örtülüyse, pencere
 * açıksa ya da basış zaten olağan yoldan geldiyse çağırmaz. Listede yalnız durdurma düğmeleri vardır (`registerStopTarget`): hiçbir şey BAŞLATMAZ.
 *  · Android'de sayfa kayarken ya da ilk parmağın öğesi ekrandan kalkınca React Native öteki parmağı HİÇ bildirmez. Etkinlik (`MainActivity.dispatchTouchEvent`)
 *    öteki parmakların inişini ve kalkışını ayrıca söyler (`otherFinger`); React Native'in bildirdiği parmakta bu haber sayılmaz, basış bir kez olur.
 *    iPhone'da gerekmez: dokunuşları kök görünümün kendi tanıyıcısı okur, kaydırma onu durdurmaz (`RCTSurfaceTouchHandler`).
 */
import { DeviceEventEmitter, type GestureResponderEvent } from "react-native";
import { stopsAt, type StopTarget } from "@/components/ui/coastingStopTap";

/** React'in çizim ağacındaki düğüm; belgelenmiş arayüz değildir → okunamazsa dinleyici hiçbir şey yapmaz, basış bugünkü gibi kalır. */
interface Fiber { type: unknown; return: Fiber | null; alternate: Fiber | null; stateNode: { node?: unknown } | null }
interface HitTest { findNodeAtPoint: (node: unknown, x: number, y: number, cb: (hit: Fiber | null) => void) => void }
/** Yer kök koordinatı (dp); `gesture`: ilk parmağın inişinden son parmağın kalkışına dek aynı sayı. */
interface OtherFinger { gesture: number; id: number; x: number; y: number; down: boolean }
const fiberOf = (o: unknown) => (o as { __internalInstanceHandle: Fiber }).__internalInstanceHandle;
const chain = (f: Fiber | null): Fiber[] => {
  const up: Fiber[] = [];
  for (let u = f; u; u = u.return) up.push(u);
  return up;
};

/** Noktada görünen, üstü örtülmemiş durdurma düğmesi. `from`: aynı ekrandaki herhangi bir öğe (dokunulan ya da kök). */
function visibleStop(from: unknown, x: number, y: number): StopTarget | null {
  const stops = stopsAt(x, y);
  if (!stops.length) return null;
  try {
    const hosts = chain(fiberOf(from)).filter((u) => typeof u.type === "string"); // sonuncusu ekranın kökü
    if (hosts.some((u) => u.type === "RCTModalHostView")) return null;
    let seen: Fiber[] = [];
    (globalThis as unknown as { nativeFabricUIManager: HitTest }).nativeFabricUIManager.findNodeAtPoint(
      hosts[hosts.length - 1].stateNode?.node, x, y, (hit) => { seen = chain(hit); });
    return stops.find((stop) => {
      const button = fiberOf(stop.node.current);
      return seen.some((u) => u === button || u.alternate === button);
    }) ?? null;
  } catch (e) {
    console.warn("[secondFingerStop] noktadaki öğe okunamadı; ikinci parmakla durdurma çalışmaz:", e);
    return null;
  }
}

/** Uygulamanın kökündeki görünüme bağlanan dinleyiciler. */
export function createSecondFingerStop() {
  const held = new Map<number, { stop: StopTarget; presses: number; extra: boolean }>();
  const told = new Set<number>(); // React Native'in bu harekette bildirdiği parmaklar
  const untold = new Map<number, { stop: StopTarget; gesture: number }>();
  let root: unknown = null; // ilk parmağın öğesi değil: o, hareket sürerken ekrandan kalkabilir
  DeviceEventEmitter.addListener("otherFinger", ({ gesture, id, x, y, down }: OtherFinger) => {
    const before = untold.get(id);
    untold.delete(id);
    if (down) {
      const stop = visibleStop(root, x, y);
      if (stop) untold.set(id, { stop, gesture });
    } else if (!told.delete(id) && before?.gesture === gesture && visibleStop(root, x, y) === before.stop) before.stop.press();
  });
  return {
    /** Hareketi üstlenme sorusu. Kök zaten üstlenmişse React sormaz → iz burada değil `onTouchStart`ta tutulur (bu sorudan SONRA gelir). */
    onStartShouldSetResponderCapture: (e: GestureResponderEvent): boolean => {
      const { touches, changedTouches: [{ pageX, pageY }] } = e.nativeEvent;
      const stop = touches.length > 1 ? visibleStop(e.target, pageX, pageY) : null;
      return stop !== null && !Array.from(held.values()).some((h) => h.stop === stop); // ilk parmak da aynı düğmedeyse olağan basış sürer
    },
    onTouchStart: (e: GestureResponderEvent): void => {
      const { touches, changedTouches: [{ identifier, pageX, pageY }] } = e.nativeEvent;
      const extra = touches.length > 1;
      if (!extra) {
        held.clear();
        told.clear();
        root = e.currentTarget;
      }
      told.add(+identifier);
      const stop = visibleStop(e.target, pageX, pageY);
      if (stop) held.set(+identifier, { stop, presses: stop.presses(), extra });
    },
    onTouchEnd: (e: GestureResponderEvent): void => {
      for (const { identifier, pageX, pageY } of e.nativeEvent.changedTouches) {
        const h = held.get(+identifier);
        held.delete(+identifier);
        if (h?.extra && h.presses === h.stop.presses() && visibleStop(e.target, pageX, pageY) === h.stop) h.stop.press();
      }
    },
    /** Android sayfa kaymaya başlayınca bütün parmakları iptal eder. iPhone yalnız avucu da iptal edebilir: öteki parmağın basışı sürer. */
    onTouchCancel: (e: GestureResponderEvent): void => {
      for (const { identifier } of e.nativeEvent.changedTouches) {
        held.delete(+identifier);
        told.delete(+identifier);
      }
    },
  };
}

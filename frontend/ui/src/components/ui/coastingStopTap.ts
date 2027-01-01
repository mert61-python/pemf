// Author: mertaygn, cglrgrkn
/**
 * C15 (Y792) · HASTA GÜVENLİĞİ, yalnız Android: sayfa savrulup kendi kendine kayarken durdurma düğmesine yapılan İLK dokunuş durdurur.
 * React Native 0.85.3'ten 0.88.2'ye dek (kaynakta aynı mantık) o dokunuş düğmeye varmıyor, iki yoldan biriyle alanda kalıyor:
 *  · Android: `ReactScrollView.onInterceptTouchEvent` parmak iner inmez dokunuşu keser. Düğmeye `touchStart`, aynı anda `touchCancel` gelir; parmağın
 *    kalktığını yalnız alanın `onScrollEndDrag`'ı bildirir.
 *  · JS: `ScrollView` kendini hâlâ kayıyor sanır (bitiş bildirimi geç gelir) ve dokunuşu kendine alır (`onResponderGrant`).
 * Kabuğun kaydırma alanı iki yolu da görür: kıpırdamadan kalkan parmağın altında kayıtlı bir durdurma düğmesi varsa onun eylemi bir kez çağrılır.
 * Duran sayfada başlayan sürüklemenin iptali parmak indikten SONRA gelir → sayılmaz. Listede yalnız durdurma düğmeleri vardır: hiçbir şey BAŞLATMAZ.
 */
import type { GestureResponderEvent, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

/** Parmak bu kadar oynadıysa yeni savurmadır. */
const STILL_PX = 8;
/** Bırakış hızı (dp/ms). Kenara dayanmış sayfada konum değişmez, savurmayı hız ele verir. */
const STILL_SPEED = 0.2;

interface Measurable { measure?: (cb: (x: number, y: number, w: number, h: number, pageX: number, pageY: number) => void) => void }
/** `presses`: düğmeye olağan yoldan kaç kez basıldı (aynı basış ikinci kez sayılmasın). `emergency`: ACİL DURDUR. */
export interface StopTarget { node: { readonly current: unknown }; press: () => void; presses: () => number; emergency?: boolean }

const targets = new Set<StopTarget>();

export function registerStopTarget(target: StopTarget): () => void {
  targets.add(target);
  return () => { targets.delete(target); };
}

export const isStopTarget = (target: StopTarget): boolean => targets.has(target);

/** Düğmenin bulunduğu penceredeki yeri (dp). Okunamazsa `null`: çizici yanıt vermez ya da hepsi sıfır döner. */
export function placeOf(target: StopTarget): { x: number; y: number; w: number; h: number } | null {
  let place: ReturnType<typeof placeOf> = null;
  (target.node.current as Measurable | null)?.measure?.((_x, _y, w, h, x, y) => { if (w > 0 && h > 0) place = { x, y, w, h }; });
  return place;
}

/** Yeri noktayı (kök koordinatı) kaplayan bütün durdurma düğmeleri. Ölçü kırpılmaz: sabit düğmenin altına kaymış, görünmeyen sayfa düğmesi de gelir. */
export function stopsAt(x: number, y: number): StopTarget[] {
  return Array.from(targets).filter((target) => {
    const p = placeOf(target);
    return p !== null && x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
  });
}

/** Noktanın altındaki durdurma düğmesine bir kez basar. */
export function pressStopAt(x: number, y: number): void {
  stopsAt(x, y)[0]?.press();
}

type TouchHandler = (e: GestureResponderEvent) => void;
type ScrollHandler = (e: NativeSyntheticEvent<NativeScrollEvent>) => void;

/** Kabuğun `ScrollView`'ına bağlanan dinleyiciler. */
export function createCoastingStopTap(press: (x: number, y: number) => void = pressStopAt) {
  let tap: { x: number; y: number; at: number; caught: boolean; from: number | null } | null = null;
  let grantedAt: number | null = null;
  const onTouchStart: TouchHandler = ({ nativeEvent: n }) => {
    tap = n.touches.length === 1 ? { x: n.pageX, y: n.pageY, at: n.timestamp, caught: false, from: null } : null;
  };
  const onResponderGrant: TouchHandler = ({ nativeEvent: n }) => { grantedAt = n.timestamp; };
  const onTouchCancel: TouchHandler = ({ nativeEvent: n }) => {
    if (tap && n.timestamp === tap.at) tap.caught = true;
    else tap = null;
  };
  const onTouchEnd: TouchHandler = ({ nativeEvent: n }) => {
    const t = tap;
    tap = null;
    if (t && grantedAt === t.at && Math.hypot(n.pageX - t.x, n.pageY - t.y) < STILL_PX) press(t.x, t.y);
  };
  const onScrollBeginDrag: ScrollHandler = ({ nativeEvent: n }) => { if (tap) tap.from = n.contentOffset.y; };
  const onScrollEndDrag: ScrollHandler = ({ nativeEvent: n }) => {
    const t = tap;
    tap = null;
    if (!t?.caught || t.from === null || Math.abs(n.contentOffset.y - t.from) >= STILL_PX) return;
    if (Math.hypot(n.velocity?.x ?? 0, n.velocity?.y ?? 0) < STILL_SPEED) press(t.x, t.y);
  };
  return { onTouchStart, onResponderGrant, onTouchCancel, onTouchEnd, onScrollBeginDrag, onScrollEndDrag };
}

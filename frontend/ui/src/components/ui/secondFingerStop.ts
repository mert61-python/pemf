// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ (2.4.5), telefon uygulaması: ekranda başka bir parmak ya da avuç dururken durdurma düğmesine İKİNCİ parmakla basmak da durdurur.
 *  · Android bütün parmakların olayını ilk parmağın öğesine yollar (`JSTouchDispatcher`, tek hedef): düğme ikinci parmağı hiç görmez.
 *  · İki sistemde de basış ilk parmağın öğesindeyse ikinci parmak kalkınca O öğe basılmış sayılır: parmak «Başlat»ta dururken «Dur»a basmak BAŞLATIYORDU.
 * Parmağın kendi yeri iki sistemde de doğru gelir (kök koordinatı). Kökteki bu dinleyici, ikinci parmak durdurma düğmesine inince hareketi üstlenir (ilk
 * parmağın basışı iptal olur) ve parmak aynı düğmenin üstünde kalkınca o düğmenin kendi eylemini bir kez çağırır. Düğmenin üstü örtülüyse ya da basış
 * zaten olağan yoldan geldiyse çağırmaz. Listede yalnız durdurma düğmeleri vardır (`registerStopTarget`): hiçbir şey BAŞLATMAZ.
 *  · Kaydırma basış değildir: parmakla birlikte düğmenin KENDİSİ de yer değiştirdiyse sayfa kaydırılmıştır. Yalnız parmağın oynaması yetmez (titreyen
 *    parmak durdurur), sabit düğme hiç etkilenmez, yeri okunamayan düğme durdurur.
 *  · Açık pencere (`Modal`) ayrı sistem penceresidir: yerler onun kabına göre sayılır ve yalnız kendi parmaklarını bildirir. Düğme, parmağın
 *    bulunduğu pencerede aranır; arkada kalan düğmeye basılmaz (perdeye basışta arkadaki ACİL DURDUR: `emergencyStopBehind`).
 *  · Android'de sayfa kayarken ya da ilk parmağın öğesi ekrandan kalkınca React Native öteki parmağı HİÇ bildirmez. Etkinlik (`OtherFingers.kt`)
 *    öteki parmakların inişini ve kalkışını ayrıca söyler (`otherFinger`). İki haber ayrı yoldan gelir, sıraları kesin değildir: aynı dokunuş iniş
 *    anıyla tanınır (iki yolda da aynı `MotionEvent`in saati), basış bir kez olur. React Native dokunuşu iptal ettiyse etkinliğin haberi geçerlidir.
 *    iPhone'da gerekmez: dokunuşları kök görünümün kendi tanıyıcısı okur, kaydırma onu durdurmaz (`RCTSurfaceTouchHandler`).
 */
import { DeviceEventEmitter, StyleSheet, type GestureResponderEvent, type ViewStyle } from "react-native";
import { isStopTarget, placeOf, stopsAt, type StopTarget } from "@/components/ui/coastingStopTap";

/** Parmak da düğme de bundan çok yer değiştirdiyse (dp) sayfa kaydırılmıştır. */
const SCROLLED = 24;

/** React'in çizim ağacındaki düğüm; belgelenmiş arayüz değildir → okunamazsa dinleyici hiçbir şey yapmaz, basış bugünkü gibi kalır. */
interface Fiber { type: unknown; return: Fiber | null; alternate: Fiber | null; stateNode: { node?: unknown } | null; memoizedProps?: { style?: ViewStyle } | null }
interface HitTest {
  /** Nokta düğümün EBEVEYNİNE göredir. Sondaki çocuktan başlar; açık pencere de sayfanın ağacındadır ve ekranı kaplar. */
  findNodeAtPoint: (node: unknown, x: number, y: number, cb: (hit: Fiber | null) => void) => void;
  /** `x`, `y` ebeveynine, `pageX`, `pageY` ekrana göre (kaydırma içinde). */
  measure: (node: unknown, cb: (x: number, y: number, w: number, h: number, pageX: number, pageY: number) => void) => void;
}
const renderer = () => (globalThis as unknown as { nativeFabricUIManager: HitTest }).nativeFabricUIManager;
interface Spot { x: number; y: number }
/** Yer kök koordinatı (dp); `gesture`: ilk parmağın inişinden son parmağın kalkışına dek aynı sayı; `at`: olayın saati. */
interface OtherFinger extends Spot { gesture: number; id: number; at: number; down: boolean }
/** Bir parmağın durdurma düğmesine inişi: parmağın ve düğmenin o andaki yeri. */
interface Landing { stop: StopTarget; at: number; finger: Spot; button: Spot | null }

const fiberOf = (o: unknown) => (o as { __internalInstanceHandle: Fiber }).__internalInstanceHandle;
const chain = (f: Fiber | null): Fiber[] => {
  const up: Fiber[] = [];
  for (let u = f; u; u = u.return) up.push(u);
  return up;
};
const hosts = (f: Fiber | null) => chain(f).filter((u) => typeof u.type === "string");
/** Pencerenin yerel öğesi; React Native 0.88'de adı «RCT»siz. */
const isWindow = (u: Fiber) => /ModalHostView$/.test(u.type as string);
const same = (a: Fiber | undefined, b: Fiber | undefined) => a === b || a?.alternate === b;
const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y) > SCROLLED;

/** Öğenin penceresini dolduran görünüm: açık pencerede onun kabı, değilse ekranın kökü. */
function windowOf(from: unknown): Fiber | undefined {
  const up = hosts(fiberOf(from));
  const modal = up.findIndex(isWindow);
  return up[(modal < 0 ? up.length : modal) - 1];
}

/** Noktada görünen, üstü örtülmemiş durdurma düğmesi; yalnız verilen pencerede aranır. */
function visibleStop(window: Fiber | undefined, x: number, y: number): StopTarget | null {
  const stops = stopsAt(x, y);
  if (!stops.length) return null;
  try {
    let seen: Fiber[] = [];
    renderer().findNodeAtPoint(
      window!.stateNode!.node, x, y, (hit) => { seen = chain(hit); });
    return stops.find((stop) => {
      const button = fiberOf(stop.node.current);
      return seen.some((u) => same(u, button));
    }) ?? null;
  } catch (e) {
    console.warn("[secondFingerStop] noktadaki öğe okunamadı; ikinci parmakla durdurma çalışmaz:", e);
    return null;
  }
}

const seeThrough = (color: unknown) => typeof color !== "string" || color === "transparent" || /^rgba\(.*,\s*0?\.\d+\)$/.test(color);

/** Dokunulan öğe pencerenin dolu zemininin içinde mi (kart), yoksa saydam perde mi. Okunamazsa kart sayılır: arkadaki düğmeye basılmaz. */
export function onWindowContent(target: unknown): boolean {
  try {
    const up = hosts(fiberOf(target));
    const modal = up.findIndex(isWindow);
    if (modal < 0) {
      console.warn("[secondFingerStop] pencerenin yerel öğesi bulunamadı (adı değişmiş olabilir); arkada görünen ACİL DURDUR'a ikinci basış gerekir");
      return true;
    }
    return up.slice(0, modal).some((u) => !seeThrough(StyleSheet.flatten(u.memoizedProps?.style)?.backgroundColor));
  } catch (e) {
    console.warn("[secondFingerStop] penceredeki öğe okunamadı; arkada görünen ACİL DURDUR'a ikinci basış gerekir:", e);
    return true;
  }
}

/** Ekran noktasındaki en üst öğe, yalnız `from`un içinde. */
function hitIn(from: Fiber, x: number, y: number): Fiber | null {
  let found: Fiber | null = null;
  renderer().measure(from.stateNode!.node, (fx, fy, _w, _h, pageX, pageY) =>
    renderer().findNodeAtPoint(from.stateNode!.node, x - pageX + fx, y - pageY + fy, (hit) => { found = hit; }));
  return found;
}

/**
 * Düğme, üstündeki pencereler sayılmazsa noktada görünüyor mu. İsabet pencereden gelirse arama, pencereyle düğmenin ortak atasının düğme tarafındaki
 * çocuğundan yinelenir. Pencere olmayan bir öğe çıkarsa ya da nokta kırpılmışsa düğme örtülüdür. Her tur düğmeye yaklaşır: isabet düğmenin KENDİ
 * penceresinden geliyorsa (orada örtülü) arama aynı yere dönerdi, uygulama donardı → biter (GB-15).
 */
function visibleUnderWindows(button: Fiber, x: number, y: number): boolean {
  const path = hosts(button);
  let from = path.length;
  for (let next = from - 1; next >= 0 && next < from; ) {
    from = next;
    const seen = hosts(hitIn(path[from], x, y));
    if (seen.some((u) => same(u, button))) return true;
    const cover = seen.slice(seen.findIndex(isWindow));
    next = seen.some(isWindow) ? path.findIndex((u) => cover.some((c) => same(c, u))) - 1 : -1;
  }
  return false;
}

/** Açık pencerenin arkasındaki sayfada o noktada görünen ACİL DURDUR (`stopBehindWindow`). */
export function emergencyStopBehind(x: number, y: number): StopTarget | null {
  try {
    return stopsAt(x, y).find((stop) => stop.emergency && visibleUnderWindows(fiberOf(stop.node.current), x, y)) ?? null;
  } catch (e) {
    console.warn("[secondFingerStop] pencerenin arkasındaki öğe okunamadı; arkada görünen ACİL DURDUR'a ikinci basış gerekir:", e);
    return null;
  }
}

function land(window: Fiber | undefined, x: number, y: number, at: number): Landing | null {
  const stop = visibleStop(window, x, y);
  return stop && { stop, at, finger: { x, y }, button: placeOf(stop) };
}

/** Parmak indiği düğmede mi kalktı; kaydırma basış değildir. */
function pressedOn({ stop, finger, button }: Landing, window: Fiber | undefined, x: number, y: number): boolean {
  const now = placeOf(stop);
  if (!now) return isStopTarget(stop);
  return visibleStop(window, x, y) === stop && !(button && far(button, now) && far(finger, { x, y }));
}

/** Uygulamanın kökündeki görünüme bağlanan dinleyiciler. */
export function createSecondFingerStop() {
  const held = new Map<number, Landing & { presses: number; extra: boolean }>();
  const untold = new Map<number, Landing & { gesture: number }>();
  const lifted = new Map<number, Landing>(); // etkinliğe göre düğmede kalktı, React Native'in sonucu bekleniyor
  const told = new Map<number, number>(); // React Native'in bildirdiği dokunuş: parmak → iniş anı
  const pressed = new Map<number, number>(); // etkinliğin haberiyle basılmış dokunuş
  const onScreen = new Set<number>(); // React Native'e göre ekrandaki parmaklar, bütün pencerelerde
  let window: Fiber | undefined; // ilk parmağın penceresi; öğesi değil: o, hareket sürerken ekrandan kalkabilir

  /** Komut gidince aynı düğmede bekleyen öteki parmakların kalkışı ikinci bir komut göndermez. */
  const press = (stop: StopTarget) => {
    for (const landings of [held, untold]) landings.forEach((l, id) => { if (l.stop === stop) landings.delete(id); });
    stop.press();
  };
  /** Pencere yalnız kendi parmaklarını bildirir: avuç, pencere açılmadan önce arkadaki sayfaya konmuş olabilir. */
  const isExtra = (e: GestureResponderEvent) => e.nativeEvent.touches.length > 1 || (onScreen.size > 0 && !same(windowOf(e.target), window));

  DeviceEventEmitter.addListener("otherFinger", ({ gesture, id, at, x, y, down }: OtherFinger) => {
    const before = untold.get(id);
    untold.delete(id);
    if (down) {
      const landing = land(window, x, y, at);
      if (landing) untold.set(id, { ...landing, gesture });
      return;
    }
    if (before?.gesture !== gesture || !pressedOn(before, window, x, y)) return;
    if (told.get(id) === before.at) {
      lifted.set(id, before);
      return;
    }
    pressed.set(id, before.at);
    press(before.stop);
  });
  return {
    /** Hareketi üstlenme sorusu. Kök zaten üstlenmişse React sormaz → iz burada değil `onTouchStart`ta tutulur (bu sorudan SONRA gelir). */
    onStartShouldSetResponderCapture: (e: GestureResponderEvent): boolean => {
      const [{ pageX, pageY }] = e.nativeEvent.changedTouches;
      const stop = isExtra(e) ? visibleStop(windowOf(e.target), pageX, pageY) : null;
      return stop !== null && !Array.from(held.values()).some((h) => h.stop === stop); // ilk parmak da aynı düğmedeyse olağan basış sürer
    },
    onTouchStart: (e: GestureResponderEvent): void => {
      const { touches, changedTouches: [{ identifier, pageX, pageY, timestamp }] } = e.nativeEvent;
      const id = +identifier;
      const extra = isExtra(e);
      if (!extra) {
        held.clear();
        onScreen.clear();
      }
      if (touches.length === 1) window = windowOf(e.target);
      told.set(id, timestamp);
      lifted.delete(id); // yeni dokunuş: eskisinin sonucu belli olmuştur
      onScreen.add(id);
      const landing = pressed.get(id) === timestamp ? null : land(windowOf(e.target), pageX, pageY, timestamp);
      if (landing) held.set(id, { ...landing, presses: landing.stop.presses(), extra });
    },
    onTouchEnd: (e: GestureResponderEvent): void => {
      for (const { identifier, pageX, pageY } of e.nativeEvent.changedTouches) {
        const id = +identifier;
        const h = held.get(id);
        held.delete(id);
        onScreen.delete(id);
        if (h?.extra && h.presses === h.stop.presses() && pressedOn(h, windowOf(e.target), pageX, pageY)) press(h.stop);
      }
    },
    /** Android sayfa kaymaya başlayınca bütün parmakları iptal eder. iPhone yalnız avucu da iptal edebilir: öteki parmağın basışı sürer. */
    onTouchCancel: (e: GestureResponderEvent): void => {
      for (const { identifier } of e.nativeEvent.changedTouches) {
        const id = +identifier;
        const l = lifted.get(id);
        held.delete(id);
        lifted.delete(id);
        told.delete(id);
        onScreen.delete(id);
        if (l) press(l.stop);
      }
    },
  };
}

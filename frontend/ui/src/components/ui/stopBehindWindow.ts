// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ (YT-20): hangi pencere açık olursa olsun, ekranda GÖRÜNEN ACİL DURDUR'a ilk basış durdurur. Menünün, bildirim panelinin ya da
 * sorunun bütün ekranı kaplayan görünmez katmanı basışı alıyor, yalnız pencere kapanıyor, bobin ikinci basışta duruyordu (karttan ölçüldü).
 *  · Basılan noktada düğmenin üstünde yalnız saydam katman varsa aynı basış düğmenin KENDİSİNE de gider; pencere kendi işini (kapanma) yapar.
 *  · Düğmeyi pencerenin dolu zemini ya da başka bir düğme örtüyorsa karışmaz. Aranan yalnız ACİL DURDUR'dur: altta kalan başka düğmeye basılmaz.
 *  · Pencere kapanırken içeriği kısa süre yerinde durur (`TapGuardLayer`): o sırada da durdurur. Pencereyi kapatan çift basışın ikincisi sayılmaz.
 *  · Tarayıcıda belge dinlenir, katmanın türü fark etmez. Telefon uygulamasında her pencerenin içeriği `TapGuardLayer`ın içindedir, dokunuşu o verir.
 */
import type { GestureResponderEvent } from "react-native";
import { emergencyStopBehind, onWindowContent } from "@/components/ui/secondFingerStop";
import { STOP_LABEL_ID } from "@/components/ui/StopLabel";
import { awaitClick, moved, spotOf, swallowLateClick, type Spot } from "@/hooks/useStopPress";

const PICTURES = "img,canvas,video,iframe";

/** Zemini tam dolu mu; karartma (`colors.scrim`) yarı saydamdır. */
function hides(el: Element): boolean {
  const color = getComputedStyle(el).backgroundColor;
  return el.matches(PICTURES) || color.startsWith("rgb(") || /, 1\)$/.test(color);
}

/** Kapanmakta olan pencere basış almaz, `elementsFromPoint` içindekileri saymaz; ama ikinci basışın altında hâlâ o görünür. */
function behindContent(x: number, y: number): boolean {
  return [...document.querySelectorAll('[aria-modal="true"] *')].some((el) => {
    const r = el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && hides(el);
  });
}

function visibleStop({ x, y }: Spot): HTMLElement | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const button = el.closest<HTMLElement>('[role="button"],button');
    if (button) return button.querySelector(`[data-testid="${STOP_LABEL_ID}"]`) && !behindContent(x, y) ? button : null;
    if (hides(el)) return null;
  }
  return null;
}

/** Tarayıcı: uygulamanın kökü bir kez çağırır; dönen işlev dinlemeyi bitirir. */
export function watchStopsBehindWindows(): () => void {
  let sending = false;
  let finger: { at: Spot; stop: HTMLElement } | null = null;
  const press = (stop: HTMLElement) => {
    sending = true;
    stop.click();
    sending = false;
  };
  /** Basış düğmenin kendisine düştüyse olağan yol işler. */
  const missed = (target: EventTarget | null, at: Spot) => {
    const stop = visibleStop(at);
    return stop && !stop.contains(target as Node) ? stop : null;
  };
  // `body`de: `awaitClick` belgeyi daha önce dinler, tıklamadan önceki sayıyı o an alır.
  const onClick = (e: MouseEvent) => {
    const stop = sending ? null : missed(e.target, spotOf(e));
    if (stop) press(stop);
  };
  // Savrulan liste varken ilk dokunuş `click` üretmez (`useStopPress`): kıpırdamadan kalkan parmağın `click`i beklenir, gelmezse basılır.
  const onTouchStart = (e: TouchEvent) => {
    const at = spotOf(e.touches[0]);
    const stop = e.touches.length === 1 ? missed(e.target, at) : null;
    finger = stop && { at, stop };
  };
  const onTouchEnd = (e: TouchEvent) => {
    const f = finger;
    finger = null;
    if (!f || moved(f.at, spotOf(e.changedTouches[0]))) return;
    awaitClick(f.at, () => {
      swallowLateClick(f.at);
      press(f.stop);
    }, () => {});
  };
  const onTouchCancel = () => { finger = null; };
  const { body } = document;
  body.addEventListener("click", onClick, true);
  body.addEventListener("touchstart", onTouchStart, true);
  body.addEventListener("touchend", onTouchEnd, true);
  body.addEventListener("touchcancel", onTouchCancel, true);
  return () => {
    body.removeEventListener("click", onClick, true);
    body.removeEventListener("touchstart", onTouchStart, true);
    body.removeEventListener("touchend", onTouchEnd, true);
    body.removeEventListener("touchcancel", onTouchCancel, true);
  };
}

/** Çift basışın ikincisi ilkinden en çok bu kadar uzağa düşer (dp). */
const DOUBLE_TAP = 32;

/** Telefon uygulaması: bir pencerenin dokunuşları (`TapGuardLayer`). */
export function createWindowTap() {
  let tap: Spot | null = null;
  let closedBy: Spot | null = null;
  const spot = ({ nativeEvent: { pageX: x, pageY: y } }: GestureResponderEvent): Spot => ({ x, y });
  return {
    start: (e: GestureResponderEvent, closing: boolean): void => {
      tap = e.nativeEvent.touches.length === 1 ? spot(e) : null;
      if (!closing) closedBy = tap;
    },
    end: (e: GestureResponderEvent, closing: boolean): void => {
      const from = tap;
      const at = spot(e);
      tap = null;
      if (!from || moved(from, at)) return;
      const again = closedBy !== null && Math.hypot(closedBy.x - at.x, closedBy.y - at.y) < DOUBLE_TAP;
      if (closing ? again : onWindowContent(e.target)) return;
      emergencyStopBehind(at.x, at.y)?.press();
    },
  };
}

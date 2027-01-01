// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ (YT-20): hangi pencere açık olursa olsun, ekranda GÖRÜNEN ACİL DURDUR'a ilk basış durdurur. Menünün, bildirim panelinin ya da
 * sorunun bütün ekranı kaplayan görünmez katmanı basışı alıyor, yalnız pencere kapanıyor, bobin ikinci basışta duruyordu (karttan ölçüldü).
 *  · Basılan noktada düğmenin üstünde yalnız saydam katman varsa aynı basış düğmenin KENDİSİNE de gider; pencere kendi işini (kapanma) yapar.
 *  · Düğmeyi pencerenin dolu zemini ya da başka bir düğme örtüyorsa, basış bir kartın içinde başladıysa (yazı seçmek) karışmaz. Aranan yalnız ACİL DURDUR'dur: altta kalan başka düğmeye basılmaz.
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

/**
 * Kapanmakta olan pencere basış almaz, `elementsFromPoint` içindekileri saymaz; ama ikinci basışın altında hâlâ o görünür. Yalnız en dıştaki dolu
 * kutuya bakılır: içindeki uzun listenin kırpılmış, görünmeyen satırları örtmez. Açık pencereyi `elementsFromPoint` zaten bilir.
 */
function closingCovers(el: Element, at: Spot): boolean {
  if (!hides(el)) return [...el.children].some((child) => closingCovers(child, at));
  const r = el.getBoundingClientRect();
  return getComputedStyle(el).pointerEvents === "none" && at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;
}

/** Saydam katmanın altında görünen ACİL DURDUR; düğmenin üstünde katman yoksa `null` (olağan yol işler). */
function stopBehind(at: Spot): HTMLElement | null {
  const [top, ...below] = document.elementsFromPoint(at.x, at.y);
  for (const el of [top, ...below]) {
    const button = el.closest<HTMLElement>('[role="button"],button');
    if (button) {
      const emergency = button.querySelector(`[data-testid="${STOP_LABEL_ID}"]`) !== null && !button.contains(top);
      return emergency && ![...document.querySelectorAll('[aria-modal="true"]')].some((w) => closingCovers(w, at)) ? button : null;
    }
    if (hides(el)) return null;
  }
  return null;
}

/** Basış dolu bir kutunun (kartın) içinde mi başladı: yazı seçerken fare düğmenin üstünde bırakılabilir, o bir basış değildir. */
function startedOnCard(from: Element | null, stop: Element): boolean {
  for (let el = from; el && !el.contains(stop); el = el.parentElement) if (hides(el)) return true;
  return false;
}

/** Tarayıcı: uygulamanın kökü bir kez çağırır; dönen işlev dinlemeyi bitirir. */
export function watchStopsBehindWindows(): () => void {
  let sending = false;
  let from: Element | null = null;
  let finger: { at: Spot; stop: HTMLElement } | null = null;
  const press = (stop: HTMLElement) => {
    sending = true;
    stop.click();
    sending = false;
  };
  const onPointerDown = (e: PointerEvent) => { from = e.target as Element; };
  // `body`de: `awaitClick` belgeyi daha önce dinler, tıklamadan önceki sayıyı o an alır.
  const onClick = (e: MouseEvent) => {
    if (sending) return;
    const start = from;
    from = null; // başlangıcı bilinmeyen tıklama durdurma yönünde sayılır
    const stop = stopBehind(spotOf(e));
    if (stop && !startedOnCard(start, stop)) press(stop);
  };
  // Savrulan liste varken ilk dokunuş `click` üretmez (`useStopPress`): kıpırdamadan kalkan parmağın `click`i beklenir, gelmezse basılır.
  const onTouchStart = (e: TouchEvent) => {
    const at = spotOf(e.touches[0]);
    const stop = e.touches.length === 1 ? stopBehind(at) : null;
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
  body.addEventListener("pointerdown", onPointerDown, true);
  body.addEventListener("click", onClick, true);
  body.addEventListener("touchstart", onTouchStart, true);
  body.addEventListener("touchend", onTouchEnd, true);
  body.addEventListener("touchcancel", onTouchCancel, true);
  return () => {
    body.removeEventListener("pointerdown", onPointerDown, true);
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

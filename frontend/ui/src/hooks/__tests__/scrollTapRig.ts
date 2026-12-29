// Author: mertaygn, cglrgrkn
/**
 * `click`i yutulan dokunuş düzeneği (jsdom + react-native-web, `useStopPress`). Tarayıcının ölçülen davranışı olay olay kurulur: sayfa ya da iç
 * çerçeve savrulurken basınca `touchstart` / `touchend` gelir, `click` GELMEZ; duran sayfada `click` `touchend`in hemen ardından gelir. Sahte
 * zamanlayıcı gerekir.
 */
import { act } from "react";

export const CLICK_WAIT_MS = 300;
export const SETTLE_MS = 2000;

export function touch(el: Element, type: "touchstart" | "touchmove" | "touchend" | "touchcancel", x = 100, y = 100, fingers = 1): void {
  const e = new Event(type, { bubbles: true });
  const point = { identifier: 1, target: el, clientX: x, clientY: y, pageX: x, pageY: y, force: 1 };
  const held = type === "touchend" || type === "touchcancel" ? 0 : fingers;
  Object.assign(e, { changedTouches: [point], touches: Array(held).fill(point), targetTouches: Array(held).fill(point) });
  el.dispatchEvent(e);
}

export async function pass(ms: number): Promise<void> {
  await act(async () => { jest.advanceTimersByTime(ms); });
}

/** Basıp kalkan parmak. */
export async function tap(el: Element, x = 100, y = 100): Promise<void> {
  await act(async () => touch(el, "touchstart", x, y));
  await pass(60);
  await act(async () => touch(el, "touchend", x, y));
}

/** Tarayıcının o dokunuş için ürettiği `click` (dokunulan noktada). */
export async function click(el: Element, x = 100, y = 100): Promise<void> {
  await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y })); });
}

/** Sayfa kendi kendine kayarken basış: `click` gelmez. */
export async function tapWhileScrolling(el: Element): Promise<void> {
  await tap(el);
  await pass(SETTLE_MS);
}

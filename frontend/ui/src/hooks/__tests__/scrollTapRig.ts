// Author: mertaygn, cglrgrkn
/**
 * Kayan sayfada dokunuş düzeneği (jsdom + react-native-web, `useStopPress`). Tarayıcının ölçülen davranışı olay olay kurulur: savurma sürerken
 * basınca `touchstart` / `touchend` gelir, `click` GELMEZ; duran sayfada `click` `touchend`in hemen ardından gelir. Sahte zamanlayıcı gerekir.
 */
import { act } from "react";

export const SETTLE_MS = 1000;

/** Bir öğe kaydı (scroll kabarcıklanmaz; kanca belgeyi yakalama evresinde dinler). */
export function scrollPage(): void {
  document.body.dispatchEvent(new Event("scroll"));
}

export function touch(el: Element, type: "touchstart" | "touchmove" | "touchend" | "touchcancel", x = 100, y = 100, fingers = 1): void {
  const e = new Event(type, { bubbles: true, cancelable: false }); // edilgen dinleyicide duran sayfada da `cancelable: false` (ölçüldü)
  const point = { identifier: 1, target: el, clientX: x, clientY: y, pageX: x, pageY: y, force: 1 };
  const held = type === "touchend" || type === "touchcancel" ? 0 : fingers;
  Object.assign(e, { changedTouches: [point], touches: Array(held).fill(point), targetTouches: Array(held).fill(point) });
  el.dispatchEvent(e);
}

export async function pass(ms: number): Promise<void> {
  await act(async () => { jest.advanceTimersByTime(ms); });
}

/** Sayfa kendi kendine kayarken basış; `click` gelmez. */
export async function tapWhileScrolling(el: Element): Promise<void> {
  await act(async () => {
    scrollPage();
    touch(el, "touchstart");
  });
  await pass(60);
  await act(async () => touch(el, "touchend"));
  await pass(SETTLE_MS);
}

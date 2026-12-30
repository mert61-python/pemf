// Author: mertaygn, cglrgrkn
/**
 * DA-52 — bring a part of the open screen to the top of the shell's scroll area.
 *
 * The shell (AppShell) owns the only vertical scroller, so a screen cannot scroll itself. On a phone the Settings section list sits above
 * the section: choosing a section changed content below the fold and nothing visible happened. Outside the shell the call does nothing.
 */
import { createContext, useContext, useEffect, useRef } from "react";
import type { View } from "react-native";
import type { Olculebilir } from "@/utils/visibleArea";

export type ScrollArea = {
  getInnerViewRef?: () => unknown;
  scrollTo?: (to: { y: number; animated: boolean }) => void;
} | null;

/** `ifHidden`: the page only moves when the target is not entirely on screen. */
export type ScrollTo = (target: Olculebilir, options?: { ifHidden?: boolean }) => void;

/** Target above everything: the start of the page. It only ever moves the page up. */
export const PAGE_START: Olculebilir = { measureInWindow: (cb) => cb(0, -Infinity, 0, 0) };

const ScrollToContext = createContext<ScrollTo>(() => {});

export const ScrollToProvider = ScrollToContext.Provider;

export const useScrollTo = (): ScrollTo => useContext(ScrollToContext);

/**
 * A box that answers a press (refusal, error) must be seen: it used to open above or below the visible part of the page and nothing seemed to
 * happen. Put the returned ref on the box; the page moves to it once for every new `answer` object, and only when the box is off screen.
 */
export function useBringIntoView(answer: object | null) {
  const box = useRef<View>(null);
  const scrollTo = useScrollTo();
  useEffect(() => {
    if (answer) scrollTo(box.current, { ifHidden: true });
  }, [answer, scrollTo]);
  return box;
}

/** Both ends are measured in window coordinates, so the current scroll position never has to be known. */
export function scrollAreaTo(area: ScrollArea, target: Olculebilir, gap: number): void {
  const content = area?.getInnerViewRef?.() as Olculebilir;
  content?.measureInWindow?.((_cx, contentY) =>
    target?.measureInWindow?.((_x, y) => area?.scrollTo?.({ y: Math.max(0, y - contentY - gap), animated: true })),
  );
}

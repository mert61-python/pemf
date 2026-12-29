// Author: mertaygn, cglrgrkn
/**
 * DA-52 — bring a part of the open screen to the top of the shell's scroll area.
 *
 * The shell (AppShell) owns the only vertical scroller, so a screen cannot scroll itself. On a phone the Settings section list sits above
 * the section: choosing a section changed content below the fold and nothing visible happened. Outside the shell the call does nothing.
 */
import { createContext, useContext } from "react";
import type { Olculebilir } from "@/utils/visibleArea";

export type ScrollArea = {
  getInnerViewRef?: () => unknown;
  scrollTo?: (to: { y: number; animated: boolean }) => void;
} | null;

export type ScrollTo = (target: Olculebilir) => void;

/** Target above everything: the start of the page. It only ever moves the page up. */
export const PAGE_START: Olculebilir = { measureInWindow: (cb) => cb(0, -Infinity, 0, 0) };

const ScrollToContext = createContext<ScrollTo>(() => {});

export const ScrollToProvider = ScrollToContext.Provider;

export const useScrollTo = (): ScrollTo => useContext(ScrollToContext);

/** Both ends are measured in window coordinates, so the current scroll position never has to be known. */
export function scrollAreaTo(area: ScrollArea, target: Olculebilir, gap: number): void {
  const content = area?.getInnerViewRef?.() as Olculebilir;
  content?.measureInWindow?.((_cx, contentY) =>
    target?.measureInWindow?.((_x, y) => area?.scrollTo?.({ y: Math.max(0, y - contentY - gap), animated: true })),
  );
}

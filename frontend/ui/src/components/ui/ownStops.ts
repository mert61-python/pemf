// Author: mertaygn, cglrgrkn
/**
 * Ekranların kendi durdurma düğmeleri (`KendiDurdurmaIsareti hedef`): kısa ileti (`ToastProvider`, 2.4.5 #3) ve bilgisayarda açılan panel
 * (`MenuPopup`) onları örtmemek için yerlerini buradan ölçer. Yalnız ileti ve panel yer değiştirir; düğmelerin yeri, görünürlüğü ve
 * basılabilirliği buna bağlı değildir.
 */
import { useEffect } from "react";
import type { Olculebilir } from "@/utils/visibleArea";

export interface Box { top: number; height: number }
interface Side { left: number; width: number }
type Target = { current: unknown };

const targets = new Set<Target>();
/** Kısa iletinin örtmemesi gereken öteki satırlar: sonucun «Onayla / Düzelt / Reddet»i, pencerenin başlığı. */
const rows = new Set<Target>();

/** Pencerelerin sağ üstündeki X: yan çevrik telefonda üstteki ileti onun üstünde görünüyordu (YT-25). */
const closers = new Set<Target>();

export function useClosesWindow(target: Target): void {
  useEffect(() => {
    closers.add(target);
    return () => void closers.delete(target);
  }, [target]);
}

/** `drawn`: satır çizili mi. */
export function useToastAvoids(target: Target, drawn = true): void {
  useEffect(() => {
    if (!drawn) return undefined;
    rows.add(target);
    return () => void rows.delete(target);
  }, [target, drawn]);
}

export function registerOwnStop(target: Target): () => void {
  targets.add(target);
  return () => void targets.delete(target);
}

/** Şu an çizili ve ölçülebilir düğmeler. */
export const ownStopTargets = (): Olculebilir[] => measurable(targets);
export const toastAvoidTargets = (): Olculebilir[] => measurable(rows);
export const closeButtonTargets = (): Olculebilir[] => measurable(closers);
const measurable = (set: Set<Target>): Olculebilir[] =>
  [...set].map((t) => t.current as Olculebilir).filter((node) => typeof node?.measureInWindow === "function");

/** Üstte duran iletinin kaç px aşağı kayacağı: denk geldiği satırın `gap` altında başlar. Ekranın yarısını geçecekse yerinde kalır. */
export function dropBelowRows(toast: Box, found: Box[], gap: number, screen: number): number {
  let top = toast.top;
  for (const row of found.filter((r) => r.height > 0).sort((a, b) => a.top - b.top)) {
    if (row.top < top + toast.height && row.top + row.height + gap > top) top = row.top + row.height + gap;
  }
  return top + toast.height > screen / 2 ? 0 : top - toast.top;
}

/** Üstte duran iletinin sağdan kaç px kısalacağı: denk geldiği X'in `gap` solunda biter. En az `min` yer kalmayacaksa 0 (basışı zaten geçirir). */
export function endBeforeClose(toast: Box & Side, found: (Box & Side)[], gap: number, min: number): number {
  const right = toast.left + toast.width;
  const met = found.filter((b) => b.height > 0 && b.top < toast.top + toast.height && b.top + b.height > toast.top && b.left < right && b.left + b.width > toast.left);
  const end = Math.min(right, ...met.map((b) => b.left - gap));
  return end - toast.left < min ? 0 : right - end;
}

/** Düğmelerin pencere içindeki yeri; sağ kenarı `minRight`ı geçmeyen (açılan panelin solunda kalan) sayılmaz. */
export const measureOwnStops = (minRight: number): Promise<Box[]> =>
  Promise.all(ownStopTargets().map((node) => new Promise<Box>((done) => {
    node?.measureInWindow?.((x, top, width, height) => done({ top, height: x + width > minRight ? height : 0 }));
  })));

/** Açılan panelin düğmeleri örtmeyen yeri: üst yarıdaki düğmenin altından başlar, alt yarıdakinin üstünde biter. */
export function spaceBesideStops(space: { top: number; bottom: number }, stops: Box[], gap: number): { top: number; bottom: number } {
  const middle = (space.top + space.bottom) / 2;
  let { top, bottom } = space;
  for (const stop of stops.filter((s) => s.height > 0)) {
    if (stop.top + stop.height / 2 < middle) top = Math.max(top, stop.top + stop.height + gap);
    else bottom = Math.min(bottom, stop.top - gap);
  }
  return { top, bottom };
}

/**
 * İletinin kaç px yukarı kayacağı: denk geldiği her düğmenin `gap` üstünde biter (alttaki düğmeden başlanır; kaçarken ötekinin üstüne inmez).
 * Yer kalmazsa (`minTop`) 0: ileti yerinde kalır, dokunuşu geçirdiği için altındaki düğme yine basılır.
 */
export function liftOverStops(toast: Box, stops: Box[], gap: number, minTop: number): number {
  let top = toast.top;
  for (const stop of stops.filter((s) => s.height > 0).sort((a, b) => b.top - a.top)) {
    if (stop.top - gap < top + toast.height && stop.top + stop.height + gap > top) top = stop.top - gap - toast.height;
  }
  return top < minTop ? 0 : toast.top - top;
}

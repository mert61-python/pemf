// Author: mertaygn, cglrgrkn
/**
 * Ekranların kendi durdurma düğmeleri (`KendiDurdurmaIsareti hedef`) ve açık sorunun yanıt düğmeleri (`ApprovalDialogProvider`) — kısa ileti
 * (`ToastProvider`) onları örtmemek için yerlerini buradan ölçer (2.4.5 #3). Yalnız ileti yer değiştirir; düğmelerin yeri, görünürlüğü ve
 * basılabilirliği buna bağlı değildir.
 */
import type { Olculebilir } from "@/utils/visibleArea";

interface Box { top: number; height: number }
type Target = { current: unknown };

const targets = new Set<Target>();

export function registerOwnStop(target: Target): () => void {
  targets.add(target);
  return () => void targets.delete(target);
}

/** Şu an çizili ve ölçülebilir düğmeler. */
export const ownStopTargets = (): Olculebilir[] =>
  [...targets].map((t) => t.current as Olculebilir).filter((node) => typeof node?.measureInWindow === "function");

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

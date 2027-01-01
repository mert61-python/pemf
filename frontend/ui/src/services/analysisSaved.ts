// Author: mertaygn, cglrgrkn
/** Analizin kaydı ekrandan bağımsız ve geç yazılır: kişi «Değerlendir»e basıp Geçmiş'e geçmiş olabilir. Açık ekran kaydı buradan duyar (YT-23). */
const listeners = new Set<() => void>();

/** Dönen işlev dinlemeyi bitirir. */
export function onAnalysisSaved(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function announceAnalysisSaved(): void {
  listeners.forEach((listener) => listener());
}

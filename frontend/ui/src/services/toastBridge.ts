// Author: mertaygn, cglrgrkn
// F-6 (prod-readiness): service katmanının (apiClient — React hook'u KULLANAMAZ) non-blocking
// toast göndermesi için köprü. ToastProvider mount'ta `setToastHandler(showToast)` kaydeder;
// kayıtlı değilse `emitToast` false döner → çağıran bloklayan `platformAlert`'e fallback yapar.
type ToastType = "success" | "error" | "info";

let _handler: ((message: string, type?: ToastType) => void) | null = null;
let _closer: ((message: string) => void) | null = null;
const _jobErrors = new Map<string, string>();

/** `close`: ekrandaki ileti TAM bu metinse kapatır. Dönen işlev yalnız BU kaydı siler (bkz. `okBridge.setOnayIsleyici`). */
export function setToastHandler(fn: ((message: string, type?: ToastType) => void) | null, close: ((message: string) => void) | null = null): () => void {
  _handler = fn;
  _closer = close;
  return () => {
    if (_handler !== fn) return;
    _handler = null;
    _closer = null;
  };
}

/** GK6 YENİ-2 / YENİ-8: ekrandaki hata `job` işine ait — aynı iş yeniden başlayınca `closeJobError` onu kapatır. */
export function noteJobError(job: string, message: string): void {
  _jobErrors.set(job, message);
}

/** İş yeniden başladı: önceki denemesinin hatası ekranda kalmaz (uzun metinde 20 sn duruyor, başarı iletisini de yutuyordu).
 *  Yalnız o işin not edilen metni kapanır: ACİL DURDUR, "durdurma doğrulanamadı", bağlantı gibi iletiler not edilmez → ekranda kalır. */
export function closeJobError(job: string): void {
  const message = _jobErrors.get(job);
  _jobErrors.delete(job);
  if (message !== undefined) _closer?.(message);
}

/** GK6 YENİ-8: `job` başlıyor (ilk ya da yeniden). Dönen işlev iletiyi `show` ile gösterir; hataysa işe not eder.
 *  Seans başlatma / durdurma ve bağlantı denemelerinde KULLANMA: onların hatası hiçbir başarıyla kapanmaz. */
export function startJob<R>(job: string, show: (message: string, type?: ToastType) => R): (message: string, type?: ToastType) => R {
  closeJobError(job);
  return (message, type) => {
    if (type === "error") noteJobError(job, message);
    return show(message, type);
  };
}

/** Ekrandaki ileti TAM bu metinse kapanır (süren işin iletisi iş bitince ekranda kalmaz). */
export const closeToast = (message: string): void => _closer?.(message);

/** Analizlerin hepsi tek iştir: hangisi başlarsa başlasın önceki analizin hatası kapanır. */
export const ANALYSIS_JOB = "analysis";
export const closeAnalysisError = (): void => closeJobError(ANALYSIS_JOB);
/** Süren analizin hatasını başkası (`apiPost`: zaman aşımı) zaten bildirdi mi. */
export const analysisErrorNoted = (): boolean => _jobErrors.has(ANALYSIS_JOB);

/** Toast göster; handler kayıtlı+başarılıysa true, aksi (fallback gerek) false döner. */
export function emitToast(message: string, type: ToastType = "info"): boolean {
  if (_handler) {
    try {
      _handler(message, type);
      return true;
    } catch {
      /* handler patlarsa fallback'e düş */
    }
  }
  return false;
}

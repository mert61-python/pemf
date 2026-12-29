// Author: mertaygn, cglrgrkn
// F-6 (prod-readiness): service katmanının (apiClient — React hook'u KULLANAMAZ) non-blocking
// toast göndermesi için köprü. ToastProvider mount'ta `setToastHandler(showToast)` kaydeder;
// kayıtlı değilse `emitToast` false döner → çağıran bloklayan `platformAlert`'e fallback yapar.
type ToastType = "success" | "error" | "info";

let _handler: ((message: string, type?: ToastType) => void) | null = null;
let _closer: ((message: string) => void) | null = null;
let _analysisError: string | null = null;

/** `close`: ekrandaki ileti TAM bu metinse kapatır. */
export function setToastHandler(fn: ((message: string, type?: ToastType) => void) | null, close: ((message: string) => void) | null = null): void {
  _handler = fn;
  _closer = close;
}

/** GK6 YENİ-2: gösterilen hata bir ANALİZE ait — sıradaki analiz başlayınca `closeAnalysisError` onu kapatır. */
export function noteAnalysisError(message: string): void {
  _analysisError = message;
}

/** Yeni analiz başladı: önceki analizin hatası sonucun üstünde kalmaz (uzun metinde 20 sn duruyor, başarı iletisini de yutuyordu).
 *  Yalnız not edilen metin kapanır: ACİL DURDUR, "durdurma doğrulanamadı", bağlantı gibi iletiler not edilmez → ekranda kalır. */
export function closeAnalysisError(): void {
  if (_analysisError !== null) _closer?.(_analysisError);
  _analysisError = null;
}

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

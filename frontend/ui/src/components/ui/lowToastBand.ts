// Author: mertaygn, cglrgrkn
/**
 * INC-A-1 (UX-107 · Y221 / Ö.4-Y8) — telefonda ALTTA görünen tostun bandı: pencere altından tostun ÜST kenarına uzaklık (px).
 * Tost yokken / üstte gösterilirken 0. `ToastProvider` sağlar; kabuk (`AppShell`) UX-098 görünürlük ölçüsünün alt payına katar →
 * ekranın kendi ACİL DURDUR'u tostun altında kalırsa kayan ACİL DURDUR GERİ GELİR (tost onu 3–4 sn örtmesin).
 * Ayrı modül: kabuk testleri `ToastProvider`'ı sahte eder; bağlam buradan okunduğu için sağlayıcısız varsayılan (0) geçerli kalır.
 */
import { createContext, useContext } from "react";

export const AltTostBandi = createContext(0);

export function useAltTostBandi(): number {
  return useContext(AltTostBandi);
}

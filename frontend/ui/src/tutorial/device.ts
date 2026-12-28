// Author: mertaygn, cglrgrkn
import { useResponsive } from "@/hooks/useResponsive";
import type { Cihaz } from "@/tutorial/engine";

/**
 * Hangi bölümler: telefon mu, bilgisayar mı (öğretici + Gösterim AYNI karar). INC-A-63 (PLT-13): yan çevrilmiş telefon uygulaması geniş
 * görünür ama telefondur (alçak + yatay); tarayıcı / masaüstünde pencere düzeni belirler (dar pencerede ekran da telefon düzenindedir).
 */
export function useOgreticiCihazi(): Cihaz {
  const { isCompact, isNative, isLandscapePhone } = useResponsive();
  return isCompact || (isNative && isLandscapePhone) ? "telefon" : "masaustu";
}

// Author: mertaygn, cglrgrkn
import { useResponsive } from "@/hooks/useResponsive";
import { SIDE_BY_SIDE_MIN } from "@/theme/design";

/**
 * Seçilen kayıt sağ sütunda mı açılır? Yer yoksa (telefon, dar pencere) ayrı pencerede / tek başına açılır. Yerel uygulamada geniş tablette de
 * öyledir: orada sütun, liste kaydırılınca ekranda kalamaz (`Page stickySide` yalnız web) ve basılan satırın karşılığı görünmezdi.
 */
export function useSidePanel(): boolean {
  const { contentWidth, isWeb } = useResponsive();
  return isWeb && contentWidth >= SIDE_BY_SIDE_MIN;
}

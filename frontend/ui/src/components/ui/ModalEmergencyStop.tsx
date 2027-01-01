// Author: mertaygn, cglrgrkn
/**
 * PENCERENİN ACİL DURDUR'U (Y221 "ACİL DURDUR her zaman görünür"; DA-35, K-d53, GK6 YENİ-A10). Her pencere bunu içine koyar.
 * Telefon uygulamasında RN `Modal` ayrı penceredir, kabuğun ve ekranın düğmesi ALTINDA kalır → pencere kendi çubuğunu çizer. Görünürlüğe
 * yalnız `GlobalEmergencyStop` karar verir. Bazı pencereler sürüşte ayrıca kapanır (`useCloseDialogOnDrive`).
 * Web'de çizilmez: kabuğun çubuğu body portalıyla her Modal'ın üstünde ve pencere açıkken hiç gizlenmez (D1.E05); ikincisi üst üste binerdi.
 * Klavye açıkken çubuk klavyenin ÜSTÜNDE durur (sahip kararı 04-09, kabukla aynı): pencere klavyeyle daralmaz, altında kalırdı (2.4.5 GE-K1).
 * `onHeight`: çubuğun pencerenin altında kapladığı yer (çubuk yokken 0) — pencere içeriği çubuğun altında kalmasın. Web'de kabuğunki.
 */
import { useEffect } from "react";
import { Platform } from "react-native";

import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { useShellStopSpace } from "@/components/ui/openWindows";
import { useKeyboardLift } from "@/hooks/useKeyboardLift";
import { useResponsive } from "@/hooks/useResponsive";
import { spacing } from "@/theme/tokens";

export function ModalEmergencyStop({ onHeight }: { onHeight?: (space: number) => void }) {
  const { isShort } = useResponsive();
  const shellSpace = useShellStopSpace();
  const { lift } = useKeyboardLift();
  useEffect(() => {
    if (Platform.OS === "web") onHeight?.(shellSpace);
  }, [shellSpace, onHeight]);
  if (Platform.OS === "web") return null;
  return <GlobalEmergencyStop compact={isShort} bottomOffset={lift} onYukseklik={(h) => onHeight?.(h > 0 ? h + spacing.md : 0)} />;
}

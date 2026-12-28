// Author: mertaygn, cglrgrkn
/**
 * DA-35 (K-d53, Y221 "ACİL DURDUR her zaman görünür"): telefonda (native) RN `Modal` ayrı penceredir, kabuğun kayan ACİL DURDUR'u ALTINDA kalır.
 * Sürüş sırasında kapatılamayan pencereler (kabuğun menüleri = gezinme; eşleştirme rehberi = kopan cihaza dönüş yolu) kendi çubuğunu
 * bununla çizer — ötekiler sürüşte kapanır (`useSurusteKapananPencere`). Görünürlüğe yalnız `GlobalEmergencyStop` karar verir.
 * Web'de çizilmez: kabuğun çubuğu body portalıyla zaten her Modal'ın üstünde (D1.E05), ikincisi üst üste binerdi.
 * `onHeight`: çizilen yükseklik + boşluk (görünmezken 0) — pencere içeriği çubuğun altında kalmasın.
 */
import { Platform } from "react-native";

import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { useResponsive } from "@/hooks/useResponsive";
import { spacing } from "@/theme/tokens";

export function ModalEmergencyStop({ onHeight }: { onHeight?: (space: number) => void }) {
  const { isShort } = useResponsive();
  if (Platform.OS === "web") return null;
  return <GlobalEmergencyStop compact={isShort} onYukseklik={(h) => onHeight?.(h > 0 ? h + spacing.md : 0)} />;
}

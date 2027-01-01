// Author: mertaygn, cglrgrkn
/**
 * Klavyenin, telefonun alt güvenli alanının ÜSTÜNDE kapladığı yükseklik (kapalıyken ve web'de 0).
 *
 * Kenardan kenara çizimde hiçbir pencere, RN `Modal`'ınki dahil, klavyeyle daralmaz. Alta sabit duran her şey (ACİL DURDUR çubuğu, pencere kartı)
 * yerini buradan alır. Android'in bildirdiği yükseklik gezinme çubuğunu zaten saymaz; iPhone'unki alt güvenli alanı sayar → ondan düşülür, yoksa
 * boşluk iki kez eklenir.
 */
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useKeyboard } from "@/hooks/useKeyboard";

export interface KeyboardLift {
  open: boolean;
  /** `insets.bottom`a EKLENİR: klavyenin üst kenarı = `insets.bottom + lift`. */
  lift: number;
}

export function useKeyboardLift(): KeyboardLift {
  const { acik: open, yukseklik } = useKeyboard();
  const { bottom } = useSafeAreaInsets();
  return { open, lift: !open ? 0 : Platform.OS === "ios" ? Math.max(0, yukseklik - bottom) : yukseklik };
}

// Author: mertaygn, cglrgrkn
/**
 * Klavyenin, telefonun alt güvenli alanının ÜSTÜNDE kapladığı yükseklik (kapalıyken ve web'de 0).
 *
 * Kenardan kenara çizimde hiçbir pencere, RN `Modal`'ınki dahil, klavyeyle daralmaz. Alta sabit duran her şey (ACİL DURDUR çubuğu, pencere kartı)
 * yerini buradan alır. Android'in bildirdiği yükseklik gezinme çubuğunu zaten saymaz; iPhone'unki alt güvenli alanı sayar → ondan düşülür, yoksa
 * boşluk iki kez eklenir. Yüzen klavye yer kaplamaz (Android eksi yükseklik bildirir) → 0.
 *
 * KAPANIŞ: Android «kapandı» haberini klavye daha kayarken, kapanışın BAŞINDA verir. Yerleşim o an inseydi ACİL DURDUR kayan klavyenin altında
 * kalırdı → yer, kayma bitene dek korunur.
 */
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useKeyboard } from "@/hooks/useKeyboard";

export interface KeyboardLift {
  open: boolean;
  /** `insets.bottom`a EKLENİR: klavyenin üst kenarı = `insets.bottom + lift`. */
  lift: number;
}

/** Android klavyesinin aşağı kayması, payıyla. */
export const HIDE_MS = 300;
const CLOSED: KeyboardLift = { open: false, lift: 0 };

export function useKeyboardLift(): KeyboardLift {
  const { acik: open, yukseklik } = useKeyboard();
  const { bottom } = useSafeAreaInsets();
  const lift = open ? Math.max(0, Platform.OS === "ios" ? yukseklik - bottom : yukseklik) : 0;
  const [held, setHeld] = useState(CLOSED);
  useEffect(() => {
    if (open) {
      setHeld({ open, lift });
      return undefined;
    }
    const slid = setTimeout(() => setHeld(CLOSED), HIDE_MS);
    return () => clearTimeout(slid);
  }, [open, lift]);
  return open ? { open, lift } : Platform.OS === "android" ? held : CLOSED;
}

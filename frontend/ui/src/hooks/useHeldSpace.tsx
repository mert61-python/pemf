// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 (3. adım) — kullanıcının ✕ ile kapattığı satırın yeri boş kalır. Satır kalkınca altındaki her şey yukarı kayıyor, ACİL DURDUR ya da
 * bir Başlat düğmesi parmağın altına geliyordu (çift basışın ikincisi oraya gidiyordu). Yer, satır yeniden çizilene ya da `release` olana
 * dek (seans başladı: o yerde seans kartı var) aynı yükseklikte durur; kendiliğinden kapanmaz, yoksa kayma yalnız gecikirdi.
 * `measure`i satırın kabına ver, ✕'te `hold()` çağır, satır yokken `space`i çiz.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";

export function useHeldSpace(release: boolean): { measure: (e: LayoutChangeEvent) => void; hold: () => void; space: ReactNode } {
  const measured = useRef(0);
  const [height, setHeight] = useState(0);
  const measure = useCallback((e: LayoutChangeEvent) => { measured.current = e.nativeEvent.layout.height; }, []);
  const hold = useCallback(() => setHeight(measured.current), []);
  useEffect(() => { if (release) setHeight(0); }, [release]);
  return { measure, hold, space: height > 0 && !release ? <View style={{ height }} testID="held-space" /> : null };
}

// Author: mertaygn, cglrgrkn
/**
 * Klavyenin üstünde kalan alan: çocukları klavyenin altına inmez. Kabuk, pencereler, eşleştirme rehberi ve giriş ekranı bunu kullanır; uygulamada
 * klavye için başka yer açma yolu yoktur (kapı: `useKeyboard.test.ts`).
 *
 * Boşluk, ACİL DURDUR çubuğuyla AYNI kaynaktan gelir (`useKeyboardLift`): ikisi birlikte kalkar, birlikte iner. RN'nin `KeyboardAvoidingView`'ı
 * yalnız SONRAKİ klavye haberini dinler; klavye açıkken çizilen pencerede yer açmaz, kart altta kalırdı (2.4.5 GE-3). Boşluk pencerenin ALTINDAN
 * ölçülür: üstteki tanıtım bandı hesaba girmez (DA-37). Web'de boşluk yoktur.
 */
import { View, type ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useKeyboardLift } from "@/hooks/useKeyboardLift";

export function KeyboardRoom({ style, ...rest }: ViewProps) {
  const { open, lift } = useKeyboardLift();
  const { bottom } = useSafeAreaInsets();
  return <View {...rest} style={[style, open ? { paddingBottom: bottom + lift } : null]} />;
}

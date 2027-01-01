// Author: mertaygn, cglrgrkn
/**
 * Klavyenin üstünde kalan alan: çocukları klavyenin altına inmez. Kabuk dışındaki her yüzey (pencereler, eşleştirme rehberi, giriş ekranı) bunu kullanır.
 *
 * Boşluk, ACİL DURDUR çubuğuyla AYNI kaynaktan gelir (`useKeyboardLift`): ikisi birlikte kalkar, birlikte iner. RN'nin `KeyboardAvoidingView`'ı
 * yalnız SONRAKİ klavye haberini dinler; klavye açıkken çizilen pencerede yer açmaz, kart altta kalırdı (2.4.5 GE-3). Web'de boşluk yoktur.
 */
import type { ReactNode } from "react";
import { type StyleProp, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useKeyboardLift } from "@/hooks/useKeyboardLift";

export function KeyboardRoom({ style, testID, children }: { style?: StyleProp<ViewStyle>; testID?: string; children: ReactNode }) {
  const { open, lift } = useKeyboardLift();
  const { bottom } = useSafeAreaInsets();
  return <View style={[style, open ? { paddingBottom: bottom + lift } : null]} testID={testID}>{children}</View>;
}

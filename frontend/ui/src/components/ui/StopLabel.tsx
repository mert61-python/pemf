// Author: mertaygn, cglrgrkn
import { StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle } from "react-native";
import { CircleX } from "lucide-react-native";
import { colors } from "@/theme/tokens";

/**
 * ACİL DURDUR düğmelerinin içi: çizgi simge + yazı (tasarım, parça 9). Düğmenin yeri, boyu ve davranışı çağıranındır; simge yazının satır
 * yüksekliğini geçmez, düğme büyümez. Yazı kısaltılmaz ve satır sınırı almaz (Y222): sığmazsa alt satıra iner, "(7 bobin)" ortasından bölünmez.
 */
export function StopLabel({ text, textStyle, ...rest }: { text: string; textStyle: StyleProp<TextStyle> } & Pick<TextProps, "numberOfLines" | "adjustsFontSizeToFit">) {
  const { fontSize = 14 } = StyleSheet.flatten(textStyle) as { fontSize?: number };
  return (
    <View style={s.row}>
      <CircleX style={s.icon} color={colors.onStop} size={Math.round(fontSize * 1.15)} />
      <Text style={[textStyle, s.text]} {...rest}>{text.replace(/\((\d+) /, "($1\u00a0")}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, maxWidth: "100%" },
  icon: { flexShrink: 0 }, // web'de svg yazının yanında ezilir
  text: { flexShrink: 1 },
});

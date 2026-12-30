// Author: mertaygn, cglrgrkn
/**
 * Örnek yazılı giriş kutusu: `TextField` ile `SearchField`in ortak kutusu. Samsung'da kutunun kendi örnek yazısı telefonun el yazısı tipiyle
 * çiziliyordu (yazılan değer doğru tipte) → Android'de örneği ekran çizer. Kutunun örneği saydam kalır: ekran okuyucu onu okur.
 */
import type { Ref } from "react";
import { Platform, StyleSheet, Text, TextInput, type TextInputProps, View } from "react-native";
import { colors } from "@/theme/tokens";

interface Props extends Omit<TextInputProps, "placeholderTextColor" | "defaultValue"> {
  inputRef?: Ref<TextInput>;
}

export function ExampleInput({ inputRef, style, ...input }: Props) {
  if (Platform.OS !== "android") return <TextInput {...input} ref={inputRef} style={style} placeholderTextColor={colors.textTertiary} />;
  const { fontFamily, fontSize, fontWeight, paddingVertical } = StyleSheet.flatten(style) ?? {};
  return (
    <View style={styles.frame}>
      <TextInput {...input} ref={inputRef} style={[style, styles.input]} placeholderTextColor="transparent" />
      {input.placeholder && !input.value ? (
        <View style={[styles.example, input.multiline && styles.exampleTall]} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Text style={[styles.exampleText, { fontFamily, fontSize, fontWeight, paddingVertical }]} numberOfLines={input.multiline ? undefined : 1}>{input.placeholder}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, minWidth: 0 },
  // Kutunun `flex: 1`i satırda ENDİR; çerçevenin içinde yükseklik olurdu.
  input: { flexGrow: 0, flexShrink: 1, flexBasis: "auto" },
  example: { ...StyleSheet.absoluteFill, justifyContent: "center" },
  exampleTall: { justifyContent: "flex-start" },
  exampleText: { color: colors.textTertiary },
});

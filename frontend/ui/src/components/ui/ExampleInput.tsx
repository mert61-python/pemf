// Author: mertaygn, cglrgrkn
/**
 * Örnek yazılı giriş kutusu: `TextField` ile `SearchField`in ortak kutusu. Samsung'da kutunun kendi örnek yazısı telefonun el yazısı tipiyle
 * çiziliyordu (yazılan değer uygulamanın yazı tipindeydi) → Android'de örneği ekran çizer; 2.4.6'dan beri ikisi de telefonun yazı tipidir.
 * Kutunun örneği saydam kalır: ekran okuyucu onu okur.
 * `disableFullscreenUI`: Android yan çevrik telefonda yazarken kendi tam ekran düzenleyicisini açar; uygulamanın hiçbir öğesi, ACİL DURDUR da,
 * görünmezdi (GE-1). Kapı: `TextInput.GE1.noFullscreenEditor.test.ts`.
 */
import type { Ref } from "react";
import { Platform, StyleSheet, Text, TextInput, type TextInputProps, View } from "react-native";
import { colors } from "@/theme/tokens";

interface Props extends Omit<TextInputProps, "placeholderTextColor" | "defaultValue"> {
  inputRef?: Ref<TextInput>;
}

export function ExampleInput({ inputRef, style, ...input }: Props) {
  if (Platform.OS !== "android") return <TextInput {...input} disableFullscreenUI ref={inputRef} style={style} placeholderTextColor={colors.textTertiary} />;
  // Kutunun `flex: 1`i satırda ENDİR ve çerçeveye geçer; kutuda kalsa yükseklik olur, uzun yazıda kutu büyümezdi.
  const own = { ...StyleSheet.flatten(style), flex: undefined };
  const { fontFamily, fontSize, fontWeight, paddingVertical } = own;
  return (
    <View style={styles.frame}>
      <TextInput {...input} disableFullscreenUI ref={inputRef} style={own} placeholderTextColor="transparent" />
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
  example: { ...StyleSheet.absoluteFill, justifyContent: "center" },
  exampleTall: { justifyContent: "flex-start" },
  exampleText: { color: colors.textTertiary },
});

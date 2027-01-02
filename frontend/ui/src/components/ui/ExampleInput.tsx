// Author: mertaygn, cglrgrkn
/**
 * Örnek yazılı giriş kutusu: `TextField` ile `SearchField`in ortak kutusu. Örneği her yerde kutunun kendisi çizer: örnek de yazılan değer de
 * telefonun yazı tipindedir (Y871), ekranın ayrıca çizmesine gerek yoktur.
 * `disableFullscreenUI`: Android yan çevrik telefonda yazarken kendi tam ekran düzenleyicisini açar; uygulamanın hiçbir öğesi, ACİL DURDUR da,
 * görünmezdi (GE-1). Kapı: `TextInput.GE1.noFullscreenEditor.test.ts`.
 */
import type { Ref } from "react";
import { TextInput, type TextInputProps } from "react-native";
import { colors } from "@/theme/tokens";

interface Props extends Omit<TextInputProps, "placeholderTextColor"> {
  inputRef?: Ref<TextInput>;
}

export function ExampleInput({ inputRef, ...input }: Props) {
  return <TextInput {...input} disableFullscreenUI ref={inputRef} placeholderTextColor={colors.textTertiary} />;
}

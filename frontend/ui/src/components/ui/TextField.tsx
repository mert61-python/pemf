// Author: mertaygn, cglrgrkn
/**
 * TextField — etiketli giriş kutusu (tasarım s. 5). Etiket her zaman kutunun ÜSTÜNDE yazar; örnek yazı etiketin yerini tutmaz.
 *
 *   <TextField label="Süre" unit="dk" value={…} onChangeText={…} keyboardType="numeric" error={gecersiz ? "Süre en az 1 dakika olmalı." : undefined} />
 *
 * Kalan her `TextInput` özelliği (klavye türü, `secureTextEntry`, `multiline`, `maxLength`, `onSubmitEditing` …) olduğu gibi geçer.
 */
import { ReactNode, Ref, useState } from "react";
import { Platform, StyleSheet, Text, TextInput, type TextInputProps, View } from "react-native";
import { CircleAlert } from "lucide-react-native";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface TextFieldProps extends Omit<TextInputProps, "style" | "placeholderTextColor" | "accessibilityHint"> {
  label: string;
  /** Kutunun sağında yazan birim; ekran okuyucu etiketle birlikte okur. */
  unit?: string;
  /** Ne yanlış ve nasıl düzelir. Kutu kırmızı kenar alır. */
  error?: string;
  /** Etiket sütun başlığında yazıyorsa kutunun üstünde yinelenmez; sesli okumada kalır. */
  hideLabel?: boolean;
  /** Yalnız kırmızı kenar: nedeni başka yerde (satırın altında) yazıyor. */
  invalid?: boolean;
  /** Kutunun altındaki açıklama; hata varken yerini hataya bırakır. */
  hint?: string;
  icon?: ReactNode;
  /** Kutunun içinde sağda: parola göster, temizle. */
  right?: ReactNode;
  inputRef?: Ref<TextInput>;
  /** Parçaların kimliği; `testID` giriş kutusunundur. */
  partIDs?: { label?: string; hint?: string; error?: string };
}

/** Odak kutunun kenarında gösterilir; tarayıcının kendi çerçevesi üstüne ikinci bir kutu çiziyordu (genişliği 0 yapmak onu kaldırmaz). */
const NO_BROWSER_RING = Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null;

export function TextField({
  label, unit, error, hideLabel, invalid = !!error, hint, icon, right, inputRef, accessibilityLabel, editable = true, multiline, onFocus, onBlur, partIDs, ...input
}: TextFieldProps) {
  const s = useDesignStyles(createStyles);
  const [focused, setFocused] = useState(false);
  return (
    <View style={s.field}>
      {hideLabel ? null : <Text style={s.label} testID={partIDs?.label}>{label}</Text>}
      <View style={[s.box, multiline && s.boxTall, !editable && s.boxLocked, invalid && s.boxError, focused && s.boxFocused]}>
        {icon ? tintIcon(icon, colors.textTertiary, s.icon.width) : null}
        <TextInput
          {...input}
          {...(invalid ? { "aria-invalid": true } : null)}
          ref={inputRef}
          editable={editable}
          multiline={multiline}
          style={[s.input, multiline && s.inputTall, !editable && s.inputLocked, NO_BROWSER_RING]}
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={accessibilityLabel ?? (unit ? `${label} (${unit})` : label)}
          accessibilityHint={error ?? hint}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        />
        {unit ? <Text style={s.unit}>{unit}</Text> : null}
        {right}
      </View>
      {error ? (
        <View style={s.errorRow} accessible accessibilityRole="alert">
          <CircleAlert color={colors.dangerText} size={s.errorIcon.width} />
          <Text style={s.error} testID={partIDs?.error}>{error}</Text>
        </View>
      ) : hint ? <Text style={s.hint} testID={partIDs?.hint}>{hint}</Text> : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    field: { gap: d.space.sm - 2, minWidth: 0 },
    label: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500" },
    box: {
      flexDirection: "row",
      alignItems: "center",
      gap: d.space.sm,
      minHeight: d.control.input,
      paddingHorizontal: d.space.md,
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.control,
      backgroundColor: colors.background,
    },
    boxTall: { alignItems: "flex-start", minHeight: Math.round(d.control.input * 2.4) },
    boxLocked: { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
    boxError: { borderColor: colors.dangerLine },
    // Kenar 1 → 2 olurken yazı yerinden oynamaz.
    boxFocused: { borderColor: colors.accent, borderWidth: 2, paddingHorizontal: d.space.md - 1 },
    icon: { width: d.control.icon },
    input: {
      flex: 1,
      minWidth: 0,
      minHeight: d.control.min,
      paddingVertical: d.space.xs,
      paddingHorizontal: 0,
      color: colors.text,
      fontSize: d.type.body + 1,
      fontWeight: "500",
    },
    inputTall: { paddingVertical: d.space.md, minHeight: Math.round(d.control.input * 2.4) - 2, textAlignVertical: "top" },
    inputLocked: { color: colors.textSecondary },
    unit: { color: colors.textTertiary, fontSize: d.type.small, fontWeight: "500" },
    errorRow: { flexDirection: "row", alignItems: "center", gap: d.space.sm - 2 },
    errorIcon: { width: d.type.small + 3 },
    error: { flexShrink: 1, color: colors.dangerText, fontSize: d.type.small },
    hint: { color: colors.textTertiary, fontSize: d.type.small },
  });

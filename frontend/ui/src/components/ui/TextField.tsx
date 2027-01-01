// Author: mertaygn, cglrgrkn
/**
 * TextField — etiketli giriş kutusu (tasarım s. 5). Etiket her zaman kutunun ÜSTÜNDE yazar; örnek yazı etiketin yerini tutmaz.
 *
 *   <TextField label="Süre" unit="dk" value={…} onChangeText={…} keyboardType="numeric" error={gecersiz ? "Süre en az 1 dakika olmalı." : undefined} />
 *
 * Kalan her `TextInput` özelliği (klavye türü, `secureTextEntry`, `multiline`, `maxLength`, `onSubmitEditing` …) olduğu gibi geçer.
 */
import { ReactNode, Ref, useState } from "react";
import { Platform, StyleSheet, Text, type TextInput, type TextInputProps, View } from "react-native";
import { CircleAlert } from "lucide-react-native";
import { ExampleInput } from "@/components/ui/ExampleInput";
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
  /** "isteğe bağlı": etiketin yanında ince yazar, ekran okuyucu ipucu olarak okur. */
  optionalText?: string;
  icon?: ReactNode;
  /** Kutunun içinde sağda: parola göster, temizle. */
  right?: ReactNode;
  /** Göster / gizle düğmesi kutunun DIŞINDA: Edge kendi gözünü de çizip ikinci bir düğme göstermesin (`scripts/postexport-web.js`). */
  ownReveal?: boolean;
  inputRef?: Ref<TextInput>;
  /** Parçaların kimliği; `testID` giriş kutusunundur. */
  partIDs?: { label?: string; hint?: string; error?: string };
}

/** Odak kutunun kenarında gösterilir; tarayıcının kendi çerçevesi üstüne ikinci bir kutu çiziyordu (genişliği 0 yapmak onu kaldırmaz). */
const NO_BROWSER_RING = Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null;

export function TextField({
  label, unit, error, hideLabel, invalid = !!error, hint, optionalText, icon, right, ownReveal, inputRef, accessibilityLabel, editable = true, multiline, onFocus, onBlur, partIDs, ...input
}: TextFieldProps) {
  const s = useDesignStyles(createStyles);
  const [focused, setFocused] = useState(false);
  return (
    <View style={s.field}>
      {hideLabel ? null : (
        <Text style={s.label} testID={partIDs?.label}>
          {label}
          {optionalText ? <Text style={s.optional}>{` (${optionalText})`}</Text> : null}
        </Text>
      )}
      <View style={[s.box, multiline && s.boxTall, !editable && s.boxLocked, focused && s.boxFocused, invalid && s.boxError]}>
        {icon ? tintIcon(icon, colors.textTertiary, s.icon.width) : null}
        <ExampleInput
          {...input}
          {...(invalid ? { "aria-invalid": true } : null)}
          inputRef={inputRef}
          editable={editable}
          multiline={multiline}
          style={[s.input, multiline && s.inputTall, !editable && s.inputLocked, NO_BROWSER_RING]}
          accessibilityLabel={accessibilityLabel ?? (unit ? `${label} (${unit})` : label)}
          accessibilityHint={error ?? hint ?? optionalText}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        />
        {unit ? <Text style={s.unit}>{unit}</Text> : null}
        {right}
        {ownReveal && Platform.OS === "web" ? <View testID="own-reveal" /> : null}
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
    optional: { color: colors.textTertiary, fontWeight: "400" },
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
    // Kenar 1 → 2 olurken yazı yerinden oynamaz.
    boxFocused: { borderColor: colors.accent, borderWidth: 2, paddingHorizontal: d.space.md - 1 },
    // Odaktaki hatalı kutu da kırmızıdır (s. 17): eksik kutuya kendiliğinden gidilince uyarı kaybolmaz; odağı kalın kenar gösterir.
    boxError: { borderColor: colors.dangerLine },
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
    error: { flex: 1, color: colors.dangerText, fontSize: d.type.small },
    hint: { color: colors.textTertiary, fontSize: d.type.small },
  });

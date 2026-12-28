// Author: mertaygn, cglrgrkn
/**
 * Chip + ChipRow — seçilebilir etiket ilkeli.  [S3 adım 4, 2026-09-04 responsive denetimi]
 * =======================================================================================
 * ÖLÇÜLEN DURUM: uygulamada 11 ayrı çip stili vardı (gözlem tepkileri, AI geçmişi filtreleri,
 * sensör bobin seçimi, kontrol ekranı ön ayarları…). Hepsi `paddingVertical: spacing.xs` ile
 * kuruluydu → 320 px telefonda çip yüksekliği 26-30 px, erişilebilirlik tabanı 40 px.
 * Yan yana dizildiklerinde aralarındaki boşluk da 4 px olduğu için komşu çipe basılıyordu.
 *
 * SÖZLEŞME:
 *  1. Yükseklik ÖLÇEKTEN BAĞIMSIZ en az `touch.min` (44) — UX-076 (Y562): çipler de birincil hedef tabanında
 *     (40 px tabanla hedef çipleri çağıran stiliyle 25 px'e iniyordu; ölçü istem 134).
 *  2. GÖRSEL DEĞİŞİKLİK YOK ilkesi: `style` / `activeStyle` / `textStyle` / `activeTextStyle`
 *     geçişiyle mevcut renkler aynen taşınır; göç = stil objesini prop'a taşımak.
 *  3. `accessibilityState.selected` + web için `aria-pressed` seçili durumu ekran okuyucuya bildirir (renk tek başına yetmez); `active`
 *     verilmeyen çip seçim taşımaz, "basılı değil" diye okunmaz.
 *  4. Satır boşluğu `spacing.sm` (8) — ChipRow bunu tek yerden verir.
 *  5. SHP-11 (Y551): RENK VERMEYEN çağıran için VARSAYILAN görünüş (tasarım s. 5) — pasif panel rengi + `controlLine` kenar, seçili
 *     `accentSoft` zemin + sarı kenar + ONAY İMİ: seçim yalnız renkle anlatılmaz. Eskiden varsayılan yoktu: koyu zeminde SİYAH yazı, çerçevesiz,
 *     seçili belli değil (Sensörler "Zaman"). Renk veren çağıran (`style` / `textStyle`) AYNEN kalır — varsayılan yalnız
 *     o prop VERİLMEDİYSE uygulanır (aktif varsayılan da yalnız `activeStyle` / `activeTextStyle` yoksa).
 *
 * ⚠️ Taban ölçü stil dizisinde SONRA gelir: çağıran rengi ezer, dokunma tabanını ezemez.
 */
import { ReactNode } from "react";
import { StyleProp, StyleSheet, Text, TextStyle, TouchableOpacity, View, ViewStyle } from "react-native";
import { Check } from "lucide-react-native";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";

export interface ChipProps {
  label: string;
  active?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  activeStyle?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  activeTextStyle?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
  disabled?: boolean;
  /** Etiketin solunda ikon/nokta. */
  left?: ReactNode;
  testID?: string;
}

export function Chip({
  label,
  active,
  onPress,
  style,
  activeStyle,
  textStyle,
  activeTextStyle,
  accessibilityLabel,
  disabled,
  left,
  testID,
}: ChipProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      aria-pressed={active}
      testID={testID}
      style={[
        styles.cip,
        style === undefined && styles.varsayilan,
        style === undefined && activeStyle === undefined && active && styles.varsayilanAktif,
        style,
        active && activeStyle,
        styles.olcu,
      ]}
    >
      {left ?? (active && style === undefined && activeStyle === undefined ? <Check color={colors.accent} size={16} /> : null)}
      <Text
        style={[
          styles.metin,
          textStyle === undefined && styles.varsayilanMetin,
          textStyle === undefined && activeTextStyle === undefined && active && styles.varsayilanAktifMetin,
          textStyle,
          active && activeTextStyle,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

/** Çip satırı — sarmalı ve 8 px boşluğu tek yerden verir (komşu hedefe basma riski). */
export function ChipRow({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.satir, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  cip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
  },
  // Taban SONRA uygulanır → çağıranın stili yüksekliği düşüremez.
  olcu: { minHeight: touch.min }, // UX-076: ≥ 44 (40 idi)
  // SHP-11: renk vermeyen çağıranın varsayılanı.
  varsayilan: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.controlLine },
  varsayilanAktif: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  varsayilanMetin: { color: colors.text },
  varsayilanAktifMetin: { color: colors.text },
  metin: { fontSize: typography.small, fontWeight: "600" },
  satir: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});

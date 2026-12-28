// Author: mertaygn, cglrgrkn
/**
 * Ana Ekran'ın yapışkan ACİL DURDUR'u — ESKİ `rs()` ölçekli değerler BİLEREK burada durur: düğmenin yeri ve boyu yeni ölçü basamağına geçmez
 * (Y221, Y551); yalnız rengi ve simgesi yeni görünüme uyar.
 */
import { StyleSheet } from "react-native";
import { colors, spacing, typography } from "@/theme/tokens";

export const homeStopStyles = StyleSheet.create({
  // dokunma-hedefi: muaf (eski dolgu + 1 px kenar; yüksekliği ölçülerek korunur, küçültülmez)
  button: {
    backgroundColor: colors.stop,
    borderRadius: 10,
    padding: spacing.md,
    alignItems: "center",
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.dangerLine,
    minHeight: 48,
    justifyContent: "center",
  },
  text: { color: colors.onStop, fontWeight: "800", fontSize: typography.small, textAlign: "center" },
});

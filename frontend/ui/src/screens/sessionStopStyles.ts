// Author: mertaygn, cglrgrkn
/**
 * Seans ekranının yapışkan "ACİL DURDUR — TÜM BOBİNLER" düğmesi — ESKİ `rs()` ölçekli değerler BİLEREK burada durur: düğmenin boyu yeni ölçü
 * basamağına geçmez (Y221, Y551); yalnız rengi ve simgesi yeni görünüme uyar.
 */
import { StyleSheet } from "react-native";
import { colors, spacing, typography } from "@/theme/tokens";

export const sessionStopStyles = StyleSheet.create({
  // dokunma-hedefi: muaf (eski dolgu + 2 px kenar; yüksekliği ölçülerek korunur, küçültülmez)
  button: { backgroundColor: colors.stop, borderRadius: 14, padding: spacing.lg, alignItems: "center", borderWidth: 2, borderColor: colors.stop },
  /** Bobin çalışmazken koyu kırmızı; kenarı parlak kalır ki kapalı düğme sanılmasın. */
  idle: { backgroundColor: colors.stopIdle, borderColor: colors.stopIdleLine },
  text: { color: colors.onStop, fontWeight: "800", fontSize: typography.body, letterSpacing: 0.3, textAlign: "center" },
});

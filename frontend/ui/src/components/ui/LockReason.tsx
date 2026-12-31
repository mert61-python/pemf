// Author: mertaygn, cglrgrkn
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronDown, Lock } from "lucide-react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

/**
 * Kapalı düğmenin nedeni: kilit simgesi + ne yapılacağı, düğmenin hemen yanında (tasarım s. 20, 26, 144). `onPress` verilirse satır basılabilir:
 * eksik olanı tamamlayan yeri açar ("Önce hasta seçin." → son kayıtlar).
 */
export function LockReason({ text, onPress, testID }: { text: string; onPress?: () => void; testID?: string }) {
  const s = useDesignStyles(createStyles);
  const line = (
    <>
      {/* Uzun cümlede simge ezilmesin. */}
      <View style={s.fixed}><Lock color={colors.textSecondary} size={s.icon.width} /></View>
      <Text style={s.text}>{text}</Text>
      {onPress ? <ChevronDown color={colors.textSecondary} size={s.icon.width} /> : null}
    </>
  );
  return onPress ? (
    <Pressable style={[s.row, s.target]} onPress={onPress} accessibilityRole="button" testID={testID}>{line}</Pressable>
  ) : (
    <View style={s.row} testID={testID}>{line}</View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    target: { minHeight: d.control.min },
    icon: { width: d.type.row },
    fixed: { flexShrink: 0 },
    text: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body },
  });

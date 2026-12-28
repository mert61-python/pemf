// Author: mertaygn, cglrgrkn
import { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

/** Ad — değer satırı ("Frekans … 50 Hz"). Sığmayınca değer alta iner, kesilmez. Birkaçı `List` içine konursa araları çizilir. */
export function ValueRow({ label, value, testID }: { label: string; value: ReactNode; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.row} testID={testID}>
      <Text style={s.label}>{label}</Text>
      {typeof value === "string" || typeof value === "number" ? <Text style={s.value}>{value}</Text> : value}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", columnGap: d.space.lg, rowGap: 2, paddingVertical: d.space.md },
    label: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body },
    value: { flexShrink: 1, minWidth: 0, marginLeft: "auto", textAlign: "right", color: colors.text, fontSize: d.type.body, fontWeight: "600", fontVariant: ["tabular-nums"] },
  });

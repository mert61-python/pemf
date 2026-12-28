// Author: mertaygn, cglrgrkn
/** Petri sonucunun kuyuları (tasarım s. 97): plakadaki yerleşimle aynı altı sütun. Bulgulu kuyu yalnız renkle ayrılmaz: çerçevesi, adı kalın, sesli okumada sınıfı söylenir. */
import { StyleSheet, Text, View } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface WellCell {
  key: string;
  name: string;
  /** Sesli okunan sınıf ("Kanser"). */
  label: string;
  flagged: boolean;
}

export function WellGrid({ cells, testID }: { cells: WellCell[]; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.grid} testID={testID}>
      {cells.map((c) => (
        <View key={c.key} style={s.slot}>
          <View style={[s.cell, c.flagged && s.flagged]} accessible accessibilityLabel={`${c.name} · ${c.label}`}>
            <Text style={[s.name, c.flagged && s.flaggedName]}>{c.name}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** "Kuyu 24 · Kanser 0 · Sağlıklı 24": yan yana sayımlar. */
export function CountRow({ items, testID }: { items: { label: string; value: string | number }[]; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.counts} testID={testID}>
      {items.map(({ label, value }) => (
        <Text key={label} style={s.count}>{label} <Text style={s.countValue}>{value}</Text></Text>
      ))}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    grid: { flexDirection: "row", flexWrap: "wrap", margin: -d.space.xs / 2 },
    slot: { width: "16.66%", padding: d.space.xs / 2 },
    cell: { alignItems: "center", justifyContent: "center", minHeight: d.type.body * 2, borderWidth: 1, borderColor: colors.controlLine, borderRadius: radius.control },
    flagged: { borderWidth: 2, borderColor: colors.warnLine, backgroundColor: colors.warnSoft },
    name: { color: colors.text, fontSize: d.type.small, fontWeight: "500" },
    flaggedName: { color: colors.warn, fontWeight: "700" },
    counts: { flexDirection: "row", flexWrap: "wrap", columnGap: d.space.lg, rowGap: d.space.xs },
    count: { color: colors.textSecondary, fontSize: d.type.body - 1 },
    countValue: { color: colors.text, fontWeight: "700", fontVariant: ["tabular-nums"] },
  });

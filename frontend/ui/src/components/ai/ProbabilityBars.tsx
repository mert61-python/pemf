// Author: mertaygn, cglrgrkn
/** Olasılık çubukları (tasarım s. 49, 51, 103): ad · çubuk · yüzde. İlk sıradaki kalın yazar; oranı renk değil SAYI söyler. */
import { StyleSheet, Text, View } from "react-native";
import { NumberBadge } from "@/components/ai/NumberedFindings";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export interface ProbabilityItem {
  key: string;
  label: string;
  /** 0–1. */
  value: number;
  /** Yüzdenin yazılışı ("%36"). */
  text: string;
  strong?: boolean;
  /** Görüntüdeki numarası. */
  badge?: string;
}

export function ProbabilityBars({ items, title, testID }: { items: ProbabilityItem[]; title?: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.list} testID={testID}>
      {title ? <Text style={s.title}>{title}</Text> : null}
      {items.map(({ key, label, value, text, strong, badge }) => (
        <View key={key} style={s.row} accessible accessibilityLabel={[badge, label, text].filter(Boolean).join(" ")}>
          <View style={s.labelBox}>
            {badge ? <NumberBadge label={badge} /> : null}
            <Text style={[s.label, strong && s.strong]}>{label}</Text>
          </View>
          <View style={s.track}><View style={[s.fill, { width: `${Math.round(Math.min(Math.max(value, 0), 1) * 100)}%` }]} /></View>
          <Text style={s.percent}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    list: { gap: d.space.md },
    title: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500" },
    row: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    labelBox: { flexBasis: "36%", flexShrink: 1, flexDirection: "row", alignItems: "center", gap: d.space.sm },
    label: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body - 1 },
    strong: { color: colors.text, fontWeight: "600" },
    track: { flex: 1, minWidth: 48, height: d.space.sm + 2, borderRadius: 3, overflow: "hidden", backgroundColor: colors.surfaceSelected },
    fill: { height: "100%", backgroundColor: colors.data },
    percent: { minWidth: d.type.body * 3, textAlign: "right", color: colors.text, fontSize: d.type.body - 1, fontWeight: "600", fontVariant: ["tabular-nums"] },
  });

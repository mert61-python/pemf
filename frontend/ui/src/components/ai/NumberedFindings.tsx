// Author: mertaygn, cglrgrkn
/** Görüntüde numara, adı yanda (tasarım s. 53, 57, 99, 101): `FindingMarks` görüntünün üstüne, `FindingList` sonuç panelinin içine çizilir. */
import { StyleSheet, Text, View } from "react-native";
import { List } from "@/components/ui/ListRow";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { type FindingMark, placeMarks } from "@/utils/numberedFindings";

export function FindingMarks({ marks, image, shown, testID }: { marks: FindingMark[]; image: { w: number; h: number }; shown: { width: number; height: number }; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID={testID}>
      {placeMarks(marks, image, shown, s.badge.minWidth).map((m) => (
        <View key={m.id} style={StyleSheet.absoluteFill}>
          {m.frame ? <View style={[s.frame, m.frame]} /> : null}
          <View style={[s.badge, s.onImage, m.badge]}><Text style={s.badgeText} maxFontSizeMultiplier={1}>{m.label}</Text></View>
        </View>
      ))}
    </View>
  );
}

export interface FindingRow {
  key: string;
  /** Görüntüdeki numaraları; görüntüde yeri olmayan satırda boş. */
  labels: string[];
  name: string;
  value: string;
  /** Adın altındaki ikinci satır. */
  note?: string;
  testID?: string;
}

export function FindingList({ rows, testID }: { rows: FindingRow[]; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <List testID={testID}>
      {rows.map(({ key, labels, name, value, note, testID: id }) => (
        <View key={key} style={s.row} accessible accessibilityLabel={[labels.join(", "), name, value, note].filter(Boolean).join(" · ")} testID={id}>
          {labels.map((l) => <View key={l} style={s.badge}><Text style={s.badgeText}>{l}</Text></View>)}
          <View style={s.name}>
            <Text style={s.nameText}>{name}</Text>
            {note ? <Text style={s.note}>{note}</Text> : null}
          </View>
          <Text style={s.value}>{value}</Text>
        </View>
      ))}
    </List>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    frame: { position: "absolute", borderWidth: 2, borderColor: colors.accent, borderRadius: radius.panel },
    badge: { minWidth: d.type.small + 9, height: d.type.small + 9, paddingHorizontal: 4, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
    onImage: { position: "absolute" },
    badgeText: { color: colors.onAccent, fontSize: d.type.small - 1, fontWeight: "700", fontVariant: ["tabular-nums"] },
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm, paddingVertical: d.space.md },
    name: { flexGrow: 1, flexShrink: 1, flexBasis: 120, gap: 2 },
    nameText: { color: colors.text, fontSize: d.type.body - 1 },
    note: { color: colors.textSecondary, fontSize: d.type.small },
    value: { marginLeft: "auto", color: colors.text, fontSize: d.type.body - 1, fontWeight: "600", fontVariant: ["tabular-nums"] },
  });

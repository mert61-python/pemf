// Author: mertaygn, cglrgrkn
/** Görüntüde numara, adı yanda (tasarım s. 53, 57, 99, 101): `FindingMarks` görüntünün üstüne, `FindingList` sonuç panelinin içine çizilir. */
import { Image, StyleSheet, Text, View } from "react-native";
import { List } from "@/components/ui/ListRow";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors, radius } from "@/theme/tokens";
import { closeUpRegion, type FindingMark, placeMarks } from "@/utils/numberedFindings";

/** `frames` false: çerçeveler görüntüye çizilmiş gelir (hücreler) ya da gerekmez (maske); yalnız numara konur. */
export function FindingMarks({ marks, image, shown, frames = true, testID }: { marks: FindingMark[]; image: { w: number; h: number }; shown: { width: number; height: number }; frames?: boolean; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID={testID}>
      {placeMarks(marks, image, shown, s.badge.minWidth).map((m) => (
        <View key={m.id} style={StyleSheet.absoluteFill}>
          {frames && m.frame ? <View style={[s.frame, m.frame]} /> : null}
          <View style={[s.badge, s.onImage, m.quiet && s.quiet, m.badge]}><Text style={[s.badgeText, m.quiet && s.quietText]} maxFontSizeMultiplier={1}>{m.label}</Text></View>
        </View>
      ))}
    </View>
  );
}

/** Fotoğrafın `area` çevresi kutuyu doldurur, işaretler ona göre konur: plaka fotoğrafta küçükken adlar üst üste binmesin. */
export function FindingCloseUp({ uri, area, marks, image, shown, testID }: { uri: string; area: number[]; marks: FindingMark[]; image: { w: number; h: number }; shown: { width: number; height: number }; testID?: string }) {
  const { x, y, w, h } = closeUpRegion(area, image);
  const [kx, ky] = [shown.width / w, shown.height / h];
  const moved = marks.map((m) => ({ ...m, center: [m.center[0] - x, m.center[1] - y], box: m.box && [m.box[0] - x, m.box[1] - y, m.box[2] - x, m.box[3] - y] }));
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]} pointerEvents="none">
      <Image source={{ uri }} accessible={false} resizeMode="stretch" style={{ position: "absolute", left: -x * kx, top: -y * ky, width: image.w * kx, height: image.h * ky }} testID={`${testID}-foto`} />
      <FindingMarks marks={moved} image={{ w, h }} shown={shown} testID={testID} />
    </View>
  );
}

/** Listede ve çubuklarda görüntüdekiyle aynı numara. */
export function NumberBadge({ label }: { label: string }) {
  const s = useDesignStyles(createStyles);
  return <View style={s.badge}><Text style={s.badgeText}>{label}</Text></View>;
}

export interface FindingRow {
  key: string;
  /** Görüntüdeki numaraları; görüntüde yeri olmayan satırda boş. */
  labels: string[];
  name: string;
  value?: string;
  /** Adın altındaki ikinci satır. */
  note?: string;
  /** Görüntüdeki çerçevesinin rengi; `#RRGGBB` değilse işaret çizilmez. */
  color?: string;
  testID?: string;
}

export function FindingList({ rows, testID }: { rows: FindingRow[]; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <List testID={testID}>
      {rows.map(({ key, labels, name, value, note, color, testID: id }) => (
        <View key={key} style={s.row} accessible accessibilityLabel={[labels.join(", "), name, value, note].filter(Boolean).join(" · ")} testID={id}>
          {labels.map((l) => <NumberBadge key={l} label={l} />)}
          {color && /^#[0-9a-f]{6}$/i.test(color) ? <View testID="hucre-rengi" style={[s.swatch, { backgroundColor: color }]} /> : null}
          <View style={s.name}>
            <Text style={s.nameText}>{name}</Text>
            {note ? <Text style={s.note}>{note}</Text> : null}
          </View>
          {value ? <Text style={s.value}>{value}</Text> : null}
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
    quiet: { backgroundColor: colors.scrim },
    quietText: { color: colors.text },
    badgeText: { color: colors.onAccent, fontSize: d.type.small - 1, fontWeight: "700", fontVariant: ["tabular-nums"] },
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm, paddingVertical: d.space.md },
    swatch: { width: d.type.small, height: d.type.small, borderRadius: 3 },
    name: { ...fillWrapRow(120), gap: 2 },
    nameText: { color: colors.text, fontSize: d.type.body - 1 },
    note: { color: colors.textSecondary, fontSize: d.type.small },
    value: { marginLeft: "auto", color: colors.text, fontSize: d.type.body - 1, fontWeight: "600", fontVariant: ["tabular-nums"] },
  });

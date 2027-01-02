// Author: mertaygn, cglrgrkn
/**
 * Yan yana birkaç ana sayı (tasarım s. 60): geniş ekranda tek sıra, dar ekranda ikişer. Sayı büyük, birimi küçük yazılır.
 * `stale`: değer son bilinendir (bağlantı yok) → soluk çizilir.
 */
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Panel } from "@/components/ui/Panel";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { type Design, SIDE_BY_SIDE_MIN } from "@/theme/design";
import { longestWordWidth } from "@/theme/fonts";
import { colors } from "@/theme/tokens";

export interface Stat {
  label: string;
  value: string;
  unit?: string;
  stale?: boolean;
}

export function StatStrip({ items, testID }: { items: readonly Stat[]; testID?: string }) {
  const s = useDesignStyles(createStyles);
  const { fontScale } = useWindowDimensions();
  const d = useDesign();
  const { contentWidth } = useResponsive();
  const wide = contentWidth >= SIDE_BY_SIDE_MIN * fontScale;
  /** İkişer dizilişte yazı kartın kenarına dayanmaz, sığmayan yazı iki satıra iner. Pay yalnız en uzun sözcüğün yerini almaz: 320 px'te en büyük yazıda
   *  "Tamamlanma" ortadan bölünmez. */
  const rightPad = (label: string) =>
    Math.max(0, Math.min(d.layout.pad, Math.floor(contentWidth / 2) - 1 - d.layout.pad - longestWordWidth(label, d.type.body, fontScale)));
  return (
    <Panel flush testID={testID}>
      <View style={s.strip}>
        {items.map(({ label, value, unit, stale }, i) => (
          <View
            key={label}
            style={[s.cell, wide ? s.cellWide : [s.cellHalf, { paddingRight: rightPad(label) }], wide && i > 0 && s.divided]}
            accessible
            accessibilityLabel={`${label}: ${unit ? `${value} ${unit}` : value}`}
          >
            <Text style={s.label}>{label}</Text>
            <Text style={[s.value, stale && s.stale]}>
              {value}
              {unit ? <Text style={s.unit}> {unit}</Text> : null}
            </Text>
          </View>
        ))}
      </View>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    strip: { flexDirection: "row", flexWrap: "wrap" },
    cell: { minWidth: 0, gap: d.space.xs, paddingHorizontal: d.phone ? d.layout.pad : d.space.xl, paddingVertical: d.phone ? d.space.md : d.space.lg },
    cellWide: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
    cellHalf: { width: "50%" },
    divided: { borderLeftWidth: 1, borderLeftColor: colors.line },
    label: { color: colors.textSecondary, fontSize: d.type.body },
    value: { color: colors.text, fontSize: d.phone ? d.type.section + d.space.sm : d.type.figure, fontWeight: "700", letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
    stale: { color: colors.textTertiary },
    unit: { color: colors.textSecondary, fontSize: d.phone ? d.type.body : d.type.section, fontWeight: "500" },
  });

// Author: mertaygn, cglrgrkn
/**
 * Yan yana birkaç ana sayı (tasarım s. 60): geniş ekranda tek sıra, dar ekranda ikişer. Sayı büyük, birimi küçük yazılır.
 * `stale`: değer son bilinendir (bağlantı yok) → soluk çizilir.
 */
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Panel } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { type Design, SIDE_BY_SIDE_MIN } from "@/theme/design";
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
  const wide = useResponsive().contentWidth >= SIDE_BY_SIDE_MIN * fontScale;
  return (
    <Panel flush testID={testID}>
      <View style={s.strip}>
        {items.map(({ label, value, unit, stale }, i) => (
          <View
            key={label}
            style={[s.cell, wide ? s.cellWide : s.cellHalf, wide && i > 0 && s.divided]}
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
    // Sağ boşluk yazıya kalır: 320 px'te en büyük yazıda "Tamamlanma" ortadan bölünmez.
    cellHalf: { width: "50%", paddingRight: 0 },
    divided: { borderLeftWidth: 1, borderLeftColor: colors.line },
    label: { color: colors.textSecondary, fontSize: d.type.body },
    value: { color: colors.text, fontSize: d.phone ? d.type.section + d.space.sm : d.type.figure, fontWeight: "700", letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
    stale: { color: colors.textTertiary },
    unit: { color: colors.textSecondary, fontSize: d.phone ? d.type.body : d.type.section, fontWeight: "500" },
  });

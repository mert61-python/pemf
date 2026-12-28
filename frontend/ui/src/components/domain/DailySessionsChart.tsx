// Author: mertaygn, cglrgrkn
/**
 * Son 7 gün — seans sayısı (tasarım s. 60, 148). Eksen çizilmez: seans tam sayıdır, sayısı çubuğun üstünde yazar; seanssız gün "0" yazar.
 * Tarihler sığmayınca yalnız günü yazılır, ay başlığa geçer.
 */
import { useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Panel } from "@/components/ui/Panel";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { barHeight, type DayCount, dayLabel, monthSpan } from "@/utils/sessionReport";

/** "21.12" sığar mı: beş karakter, rakam başına ≈ 0,62 em, iki yanda ikişer px. */
export const dateFits = (slot: number, fontPx: number): boolean => slot >= 5 * 0.62 * fontPx + 4;

export function DailySessionsChart({ days }: { days: readonly DayCount[] }) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const { fontScale } = useWindowDimensions();
  const { contentWidth } = useResponsive();
  const [width, setWidth] = useState(contentWidth - 2 * d.layout.pad);
  const full = dateFits(width / days.length, d.type.small * fontScale);
  const labels = days.map((x) => dayLabel(x.date));
  const max = Math.max(...days.map((x) => x.count));
  const total = t("ana.kpi.toplamRozet", { n: days.reduce((sum, x) => sum + x.count, 0) });
  return (
    <Panel
      title={full ? t("ana.kpi.sonYediGun") : t("ana.kpi.sonYediGunKisa")}
      action={<Text style={s.note}>{full ? total : monthSpan(labels) || total}</Text>}
      testID="report-days"
    >
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View style={s.plot}>
          {days.map((x, i) => (
            <View key={i} style={s.slot} accessible accessibilityLabel={`${labels[i].spoken}: ${t("seans.gecmis.toplamSeans", { count: x.count })}`}>
              <Text style={s.count}>{x.count}</Text>
              <View style={[s.bar, { height: barHeight(x.count, max, s.full.height) }]} testID={`report-day-bar-${i}`} />
            </View>
          ))}
        </View>
        <View style={s.dates} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {labels.map((l, i) => <Text key={i} style={s.date}>{full ? l.text : l.short}</Text>)}
        </View>
      </View>
    </Panel>
  );
}

const fullHeight = (d: Design): number => Math.round(d.control.row * (d.phone ? 1.7 : 2.5));

const createStyles = (d: Design) =>
  StyleSheet.create({
    note: { color: colors.textSecondary, fontSize: d.phone ? d.type.small : d.type.body },
    // En çok seanslı günün çubuğu; üstündeki sayı buna eklenir. Seanssız haftada da aynı yer durur.
    full: { height: fullHeight(d) },
    plot: { flexDirection: "row", alignItems: "flex-end", minHeight: fullHeight(d) + d.type.body + d.space.md, borderBottomWidth: 1, borderBottomColor: colors.line },
    slot: { flex: 1, minWidth: 0, alignItems: "center", gap: d.space.xs },
    count: { color: colors.text, fontSize: d.type.body, fontWeight: "600", fontVariant: ["tabular-nums"] },
    bar: { width: "50%", maxWidth: d.control.input, backgroundColor: colors.data, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
    dates: { flexDirection: "row", paddingTop: d.space.sm },
    date: { flex: 1, minWidth: 0, textAlign: "center", color: colors.textSecondary, fontSize: d.type.small, fontVariant: ["tabular-nums"] },
  });

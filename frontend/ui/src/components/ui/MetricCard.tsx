// Author: mertaygn, cglrgrkn
import { StyleSheet, Text, View } from "react-native";
import { Card } from "@/components/ui/Card";
import { colors, spacing, typography, rf, rs } from "@/theme/tokens";
import { localeUpperCase } from "@/utils/localeUpperCase";

interface MetricCardProps {
  label: string;
  value: string;
  tone?: string;
}

export function MetricCard({ label, value, tone = colors.data }: MetricCardProps) {
  return (
    <Card style={styles.card}>
      <View style={[styles.marker, { backgroundColor: tone }]} />
      {/* #119: tek doğru-etiketli duyuru (etiket+değer birlikte); ayrı Text düğümleri a11y'de bölünmesin. */}
      <Text style={styles.label} accessibilityElementsHidden importantForAccessibility="no">{localeUpperCase(label)}</Text>
      <Text style={styles.value} accessibilityLabel={`${label}: ${value}`}>{value}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    minHeight: rs(112),
  },
  marker: {
    borderRadius: 2,
    height: rs(3),
    width: rs(46),
  },
  label: {
    color: colors.textMuted,
    fontSize: typography.caption,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  value: {
    color: colors.text,
    fontSize: rf(27),
    fontWeight: "800",
    letterSpacing: -0.3,
    fontVariant: ["tabular-nums"],
  },
});

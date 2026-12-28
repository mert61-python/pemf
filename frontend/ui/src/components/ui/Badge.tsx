// Author: mertaygn, cglrgrkn
import { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export type BadgeTone = "neutral" | "good" | "warn" | "danger";

const TONES: Record<BadgeTone, { background: string; text: string }> = {
  neutral: { background: colors.surfaceSelected, text: colors.text },
  good: { background: colors.goodSoft, text: colors.good },
  warn: { background: colors.warnSoft, text: colors.warn },
  danger: { background: colors.dangerSoft, text: colors.dangerText },
};

/** Durum rozeti (Tamamlandı, Durduruldu, Yarıda kesildi). Basılmaz; durumu renk değil YAZI söyler, renk yardımcıdır. */
export function Badge({ label, tone = "neutral", icon, testID }: { label: string; tone?: BadgeTone; icon?: ReactNode; testID?: string }) {
  const s = useDesignStyles(createStyles);
  const { background, text } = TONES[tone];
  return (
    <View style={s.place}>
      <View style={[s.badge, { backgroundColor: background }]} testID={testID}>
        {icon ? tintIcon(icon, text, s.icon.width) : null}
        <Text style={[s.label, { color: text }]}>{label}</Text>
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    // Sütunda enine uzamaz, satırda ortada durur.
    place: { flexDirection: "row", flexShrink: 1 },
    badge: { flexDirection: "row", alignItems: "center", gap: d.space.sm - 2, minHeight: d.type.small * 2, paddingHorizontal: d.space.sm + 2, paddingVertical: 2, borderRadius: radius.pill, flexShrink: 1 },
    icon: { width: d.type.small + 2 },
    label: { flexShrink: 1, fontSize: d.type.small, fontWeight: "600" },
  });

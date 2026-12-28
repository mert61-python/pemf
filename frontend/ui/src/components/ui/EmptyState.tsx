// Author: mertaygn, cglrgrkn
import { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** Geniş ekranda panel ekranı doldurur: üst çubuk, araç satırı, altındaki satır ve kabuğun alt boşluğu dışında kalan yer. Boş ekran kaymaz. */
const AROUND = 345;
const MIN_HEIGHT = 260;

/** Boş liste: ne olduğu, ne yapılacağı ve oraya götüren TEK düğme (tasarım s. 120, 167). `warn`: liste boş değil, okunamadı (s. 166) —
 *  belirdiği an ekran okuyucuya duyurulur. */
export function EmptyState({ icon, title, text, action, warn, testID }: {
  icon: ReactNode; title: string; text?: string; action?: ReactNode; warn?: boolean; testID?: string;
}) {
  const s = useDesignStyles(createStyles);
  const { phone } = useDesign();
  const { height } = useResponsive();
  return (
    <View style={[s.panel, { minHeight: phone ? MIN_HEIGHT : Math.max(MIN_HEIGHT, height - AROUND) }]} accessibilityRole={warn ? "alert" : undefined} testID={testID}>
      {tintIcon(icon, warn ? colors.warn : colors.textTertiary, s.icon.width)}
      <Text style={s.title}>{title}</Text>
      {text ? <Text style={s.text}>{text}</Text> : null}
      {action ? <View style={s.action}>{action}</View> : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    panel: {
      alignItems: "center",
      justifyContent: "center",
      gap: d.space.sm,
      padding: d.space.xl,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.panel,
      backgroundColor: colors.surface,
    },
    icon: { width: d.control.slot },
    title: { color: colors.text, fontSize: d.type.row, fontWeight: "600", textAlign: "center" },
    text: { color: colors.textSecondary, fontSize: d.type.body, textAlign: "center" },
    action: { marginTop: d.space.sm, maxWidth: "100%" },
  });

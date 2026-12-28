// Author: mertaygn, cglrgrkn
import { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** Boş liste: ne olduğu, ne yapılacağı ve oraya götüren TEK düğme (tasarım s. 120, 167). */
export function EmptyState({ icon, title, text, action, testID }: { icon: ReactNode; title: string; text?: string; action?: ReactNode; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.panel} testID={testID}>
      {tintIcon(icon, colors.textTertiary, s.icon.width)}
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
      minHeight: d.phone ? 260 : 420,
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

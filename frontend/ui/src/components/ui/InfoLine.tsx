// Author: mertaygn, cglrgrkn
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Info } from "lucide-react-native";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

/** Çerçevesiz, simgeli küçük açıklama: kutuların, listenin ya da düğmelerin altında. Belirince duyurulması gereken uyarı `Notice`tir. */
export function InfoLine({ text, icon = <Info />, warn, testID }: { text: string; icon?: ReactNode; warn?: boolean; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.line}>
      {tintIcon(icon, warn ? colors.warn : colors.textSecondary, s.icon.width)}
      <Text style={[s.text, warn && s.warn]} testID={testID}>{text}</Text>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    line: { flexDirection: "row", alignItems: "flex-start", gap: d.space.sm },
    icon: { width: d.type.row },
    text: { flex: 1, color: colors.textSecondary, fontSize: d.type.small },
    warn: { color: colors.warn },
  });

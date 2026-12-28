// Author: mertaygn, cglrgrkn
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

/**
 * Ayar satırı (tasarım s. 64–70, 149): solda ad ve açıklama, sağda onu değiştiren düğme ya da anahtar. `stack`: telefonda düğmeler yazının
 * altına iner ve satırı doldurur; anahtar her zaman yazının yanındadır.
 */
export function SettingRow({ title, text, stack, children, testID }: { title?: string; text?: string; stack?: boolean; children: ReactNode; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={[s.row, stack && s.stack]} testID={testID}>
      <View style={[s.words, stack && s.wordsStacked]}>
        {title ? <Text style={s.title}>{title}</Text> : null}
        {text ? <Text style={s.text}>{text}</Text> : null}
      </View>
      <View style={[s.controls, stack && s.controlsStacked]}>{children}</View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: d.space.lg, minHeight: d.control.min },
    stack: d.phone ? { flexDirection: "column", alignItems: "stretch", gap: d.space.md } : { flexWrap: "wrap" },
    words: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, gap: 2 },
    // Düğmeler ada 240 px'ten az yer bırakacaksa alta iner.
    // `flex: 0` tarayıcıda yüksekliği sıfırlar, düğme yazının üstüne biner.
    wordsStacked: d.phone ? { flexGrow: 0, flexShrink: 0, flexBasis: "auto" } : { minWidth: 240 },
    title: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    text: { color: colors.textSecondary, fontSize: d.type.small },
    controls: { flexShrink: 0 },
    controlsStacked: d.phone ? { gap: d.space.sm } : { flexShrink: 1, flexDirection: "row", flexWrap: "wrap", gap: d.space.md },
  });

// Author: mertaygn, cglrgrkn
/** Kedim'in üç sorusu, hayvan seçiliyken (tasarım s. 111, telefon s. 153): geniş ekranda soru cümlesi, telefonda simge + tek sözcük. */
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface QuestionItem<K extends string> {
  key: K;
  label: string;
  /** Telefonda yazan kısa ad; ekran okuyucu yine soruyu okur. */
  shortLabel: string;
  icon: LucideIcon;
  testID?: string;
}

/** `label`: üç sorunun ortak adı ("Pamuk nasıl?"), ekran okuyucu için. */
export function QuestionCards<K extends string>({ items, value, onChange, label, testID }: { items: QuestionItem<K>[]; value: K; onChange: (key: K) => void; label: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  const { phone } = useDesign();
  return (
    <View style={phone ? s.bar : s.row} accessibilityRole="tablist" accessibilityLabel={label} testID={testID}>
      {items.map(({ key, label: question, shortLabel, icon: Icon, testID: id }) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            style={phone ? [s.tab, selected && s.tabSelected] : [s.card, selected && s.cardSelected]}
            onPress={() => onChange(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            aria-selected={selected} // tarayıcıya `accessibilityState` ulaşmaz
            accessibilityLabel={question}
            testID={id}
          >
            <Icon color={selected ? colors.accent : colors.textSecondary} size={phone ? s.tabIcon.width : s.icon.width} />
            <Text style={phone ? s.tabText : s.cardText}>{phone ? shortLabel : question}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", gap: d.layout.gap },
    card: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: d.space.md,
      minHeight: d.control.row,
      paddingVertical: d.space.md,
      paddingHorizontal: d.layout.pad,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.panel,
      backgroundColor: colors.surface,
    },
    cardSelected: { borderColor: colors.accent, backgroundColor: colors.surfaceSelected },
    icon: { width: d.type.section + 6 },
    cardText: { flex: 1, color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    bar: { flexDirection: "row", gap: d.space.xs, padding: d.space.xs, borderWidth: 1, borderColor: colors.line, borderRadius: radius.panel, backgroundColor: colors.surface },
    tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, minHeight: d.control.main, padding: d.space.xs, borderRadius: radius.control },
    tabSelected: { backgroundColor: colors.surfaceSelected },
    tabIcon: { width: d.control.icon + 2 },
    tabText: { color: colors.text, fontSize: d.type.body, fontWeight: "500", textAlign: "center" },
  });

// Author: mertaygn, cglrgrkn
import { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface TabItem<K extends string> {
  key: K;
  label: string;
  icon?: ReactNode;
  /** Sesli okumada etiketten farklı ad; verilmezse etiket. */
  accessibilityLabel?: string;
  testID?: string;
}

/** Ekran içi sekme (Hazır ayar · Manuel · AI Pro). Sığmayan sekme ikinci satıra iner; adı kesilmez, yana kaydırılmaz. */
export function Tabs<K extends string>({ items, value, onChange, testID }: { items: TabItem<K>[]; value: K; onChange: (key: K) => void; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.bar} accessibilityRole="tablist" testID={testID}>
      {items.map(({ key, label, icon, accessibilityLabel, testID: id }) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            style={[s.tab, selected && s.tabSelected]}
            onPress={() => onChange(key)}
            accessibilityRole="tab"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ selected }}
            testID={id}
          >
            {icon ? tintIcon(icon, selected ? colors.accent : colors.textSecondary, s.icon.width) : null}
            <Text style={[s.label, selected && s.labelSelected]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    bar: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: d.space.xs,
      padding: d.space.xs,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.panel,
      backgroundColor: colors.surface,
    },
    tab: {
      flexGrow: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: d.space.sm,
      minHeight: d.control.min,
      paddingHorizontal: d.space.md,
      paddingVertical: d.space.xs,
      borderRadius: radius.control,
    },
    tabSelected: { backgroundColor: colors.surfaceSelected },
    icon: { width: d.control.icon },
    label: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body, fontWeight: "500", textAlign: "center" },
    labelSelected: { color: colors.text, fontWeight: "600" },
  });

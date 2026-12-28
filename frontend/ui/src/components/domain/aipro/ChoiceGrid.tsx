// Author: mertaygn, cglrgrkn
/** Eşit genişlikte seçenek düğmeleri: hedef organ, sürüş frekansı. Sığmayan sütun alt satıra iner. */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface ChoiceItem<K> {
  key: K;
  label: string;
  accessibilityLabel?: string;
  testID?: string;
}

export interface ChoiceGridProps<K> {
  items: ChoiceItem<K>[];
  value: K;
  onChange: (key: K) => void;
  columns: number;
  /** `radio`: sürerken kapanan tek seçim · `button`: basınca iş yapan seçim (organ sunucuya gider). */
  role?: "radio" | "button";
  accessibilityLabel?: string;
  disabled?: boolean;
}

export function ChoiceGrid<K extends string | number>({ items, value, onChange, columns, role = "radio", accessibilityLabel, disabled }: ChoiceGridProps<K>) {
  const s = useDesignStyles(createStyles);
  const width = `${Math.floor(100 / columns) - 4}%` as const;
  return (
    <View style={s.grid} accessibilityRole={role === "radio" ? "radiogroup" : undefined} accessibilityLabel={accessibilityLabel}>
      {items.map((item) => {
        const selected = item.key === value;
        return (
          <Pressable
            key={item.key}
            style={[s.option, { flexBasis: width }, selected && s.selected, disabled && s.disabled]}
            onPress={() => onChange(item.key)}
            disabled={disabled}
            accessibilityRole={role}
            accessibilityState={role === "radio" ? { checked: selected, disabled: !!disabled } : { selected, disabled: !!disabled }}
            accessibilityLabel={item.accessibilityLabel ?? item.label}
            testID={item.testID}
          >
            <Text style={[s.label, selected && s.labelSelected, disabled && s.labelDisabled]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    grid: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
    option: {
      flexGrow: 1,
      minHeight: d.control.min,
      minWidth: d.control.min,
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: d.space.xs,
      paddingHorizontal: d.space.sm,
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.control,
      backgroundColor: colors.surface,
    },
    selected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    disabled: { borderColor: colors.line, backgroundColor: colors.surfaceAlt },
    label: { color: colors.text, fontSize: d.type.body, fontWeight: "500", textAlign: "center" },
    labelSelected: { fontWeight: "600" },
    labelDisabled: { color: colors.textSecondary },
  });

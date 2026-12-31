// Author: mertaygn, cglrgrkn
/** Analizden önce seçilenler: ikili / çoklu seçim şeridi ("Dikey | Yatay") ve onay kutusu satırı ("Isı haritası üret"). */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface SegmentItem<K> {
  key: K;
  label: string;
  /** Sesli okumada farklı ad ("Yara yönü: Dikey"). */
  accessibilityLabel?: string;
  testID?: string;
}

export interface SegmentedProps<K> {
  items: SegmentItem<K>[];
  /** null = henüz seçilmedi. */
  value: K | null;
  onChange: (key: K) => void;
  /** Şeridin solunda yazar; ekran okuyucu öbeğin adı olarak okur. */
  label?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  /** Bulunduğu kabın genişliğini doldurur; seçenekler eşit genişliktedir. */
  block?: boolean;
  testID?: string;
}

/** Tek seçimli şerit. Sığmayan seçenek alt satıra iner, adı kesilmez. */
export function Segmented<K extends string | number | boolean>({ items, value, onChange, label, accessibilityLabel, disabled, block, testID }: SegmentedProps<K>) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.group} testID={testID}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={[s.bar, block && s.stretch]} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel ?? label}>
        {items.map((item) => {
          const selected = item.key === value;
          return (
            <Pressable
              key={String(item.key)}
              style={[s.segment, block && s.equal, selected && s.segmentSelected]}
              disabled={disabled}
              onPress={() => onChange(item.key)}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected, disabled: !!disabled }}
              aria-checked={selected} // tarayıcıya `accessibilityState` ulaşmaz
              accessibilityLabel={item.accessibilityLabel ?? item.label}
              testID={item.testID}
            >
              <Text style={[s.segmentText, selected && s.segmentTextSelected]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export interface CheckRowProps {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  testID?: string;
}

export function CheckRow({ label, hint, checked, onChange, accessibilityLabel, disabled, testID }: CheckRowProps) {
  const s = useDesignStyles(createStyles);
  return (
    <Pressable
      style={s.check}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: !!disabled }}
      aria-checked={checked} // tarayıcıya `accessibilityState` ulaşmaz
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={hint}
      testID={testID}
    >
      <View style={[s.box, checked && s.boxChecked]}>{checked ? <Check color={colors.onAccent} size={s.boxIcon.width} strokeWidth={3} /> : null}</View>
      <View style={s.checkText}>
        <Text style={s.checkLabel}>{label}</Text>
        {hint ? <Text style={s.checkHint}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    group: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm, flexShrink: 1 },
    label: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500" },
    bar: {
      flexDirection: "row",
      flexWrap: "wrap",
      flexShrink: 1,
      gap: 2,
      padding: 2,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.control + 2,
      backgroundColor: colors.surface,
    },
    segment: { maxWidth: "100%", alignItems: "center", justifyContent: "center", minHeight: d.control.min, minWidth: d.control.min, paddingVertical: d.space.xs, paddingHorizontal: d.space.md, borderRadius: radius.control },
    stretch: { flexGrow: 1 },
    equal: { flexGrow: 1, flexBasis: "40%" },
    segmentSelected: { backgroundColor: colors.surfaceSelected },
    segmentText: { color: colors.textSecondary, fontSize: d.type.body - 1, fontWeight: "500", textAlign: "center" },
    segmentTextSelected: { color: colors.text, fontWeight: "600" },
    check: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.min },
    box: { width: d.control.icon + 3, height: d.control.icon + 3, borderRadius: 4, borderWidth: 2, borderColor: colors.controlLine, alignItems: "center", justifyContent: "center" },
    boxChecked: { backgroundColor: colors.accent, borderColor: colors.accent },
    boxIcon: { width: d.type.small + 1 },
    checkText: { flex: 1, gap: 2 },
    checkLabel: { color: colors.text, fontSize: d.type.body - 1 },
    checkHint: { color: colors.textSecondary, fontSize: d.type.small },
  });

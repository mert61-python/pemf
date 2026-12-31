// Author: mertaygn, cglrgrkn
import { ReactNode, useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Lock } from "lucide-react-native";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { LockedItem } from "@/hooks/useLock";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface TabItem<K extends string> {
  key: K;
  label: string;
  /** Telefonda simgenin altında, dar pencerede yanında yazan kısa ad; sesli okumada her zaman `label`. Verilirse sekmeler tek sırada kalır. */
  shortLabel?: string;
  icon?: ReactNode;
  /** Sesli okumada etiketten farklı ad; verilmezse etiket. */
  accessibilityLabel?: string;
  disabled?: boolean;
  /** Bu hesapta kapalı: gri + kilit simgesi; basınca sekme açılmaz, nedeni söylenir. `opens` ise (eski sonuçlar, süren iş) yine açılır. */
  locked?: LockedItem | null;
  opens?: boolean;
  testID?: string;
}

/** Simge üstte sekmenin, yazı büyütülmemişken en dar eni. */
const STACKED_TAB_MIN = 64;
/** Bir harfin yazı boyuna oranı: adların tek sıraya sığıp sığmadığı çizmeden kestirilir. */
const LETTER = 0.55;

/** Ekran içi sekme (Hazır ayar · Manuel · AI Pro). Sığmayan sekme ikinci satıra iner; adı kesilmez, yana kaydırılmaz. */
export function Tabs<K extends string>({ items, value, onChange, label: barLabel, keepFocus, testID }: {
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  /** Sekme satırının sesli okunan adı. */
  label?: string;
  /** Sekmeler açılan ekranın içinde yeniden kurulduysa tarayıcıda klavye odağı seçili sekmede kalır (odak başka yere geçtiyse dokunulmaz). */
  keepFocus?: boolean;
  testID?: string;
}) {
  const s = useDesignStyles(createStyles);
  const d = useDesign();
  const { fontScale } = useWindowDimensions();
  const { contentWidth } = useResponsive();
  const [width, setWidth] = useState(0);
  const fits = (names: string[]) => width === 0
    || names.reduce((sum, n) => sum + n.length * d.type.body * LETTER * fontScale + s.icon.width + s.tab.gap + 2 * s.tab.paddingHorizontal + d.space.xs, 0) <= width;
  const stacked = items.some((i) => i.shortLabel) && (d.phone || !fits(items.map((i) => i.shortLabel ?? i.label)));
  const short = stacked || !fits(items.map((i) => i.label));
  const oneRow = STACKED_TAB_MIN * fontScale * items.length + d.space.xl <= contentWidth;
  const selectedTab = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS === "web" && keepFocus && document.activeElement === document.body) selectedTab.current?.focus();
  }, [keepFocus]);
  return (
    <View style={s.bar} accessibilityRole="tablist" accessibilityLabel={barLabel} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} testID={testID}>
      {items.map(({ key, label, shortLabel, icon, disabled, locked, opens, accessibilityLabel = label, testID: id }) => {
        const selected = key === value;
        const symbol = locked ? <Lock /> : icon;
        return (
          <Pressable
            key={key}
            ref={selected ? selectedTab : undefined}
            style={[s.tab, stacked && (oneRow ? s.stacked : s.stackedHalf), selected && s.tabSelected]}
            onPress={locked && !opens ? locked.explain : () => onChange(key)}
            disabled={disabled}
            accessibilityRole="tab"
            accessibilityLabel={locked ? locked.named(accessibilityLabel) : accessibilityLabel}
            accessibilityHint={locked?.text}
            accessibilityState={{ selected, disabled: !!disabled }}
            testID={id}
          >
            {symbol ? tintIcon(symbol, locked ? colors.textTertiary : selected ? colors.accent : colors.textSecondary, s.icon.width) : null}
            <Text style={[s.label, stacked && s.shortLabel, selected && s.labelSelected, (disabled || locked) && s.labelDisabled]}>{(short && shortLabel) || label}</Text>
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
      maxWidth: "100%", // sarılan satırdaki çubuk kabından taşmaz, sekmesi alta iner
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
      minWidth: d.control.min,
      maxWidth: "100%",
      minHeight: d.control.min,
      paddingHorizontal: d.phone ? d.space.sm : d.space.md,
      paddingVertical: d.space.xs,
      borderRadius: radius.control,
    },
    stacked: { flexDirection: "column", flexBasis: 0, minWidth: 0, gap: 2, paddingHorizontal: 2, paddingVertical: d.space.sm - 2 },
    stackedHalf: { flexDirection: "column", flexBasis: "40%", gap: 2, paddingVertical: d.space.sm - 2 },
    tabSelected: { backgroundColor: colors.surfaceSelected },
    icon: { width: d.control.icon },
    label: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body, fontWeight: "500", textAlign: "center" },
    shortLabel: { fontSize: d.type.small },
    labelSelected: { color: colors.text, fontWeight: "600" },
    labelDisabled: { color: colors.textTertiary },
  });

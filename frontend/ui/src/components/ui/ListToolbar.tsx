// Author: mertaygn, cglrgrkn
/**
 * Listenin araç satırı (tasarım s. 14, 35, 142, 143): kapsam sekmeleri · arama · düğmeler. Geniş ekranda tek satır; telefonda arama ile düğmeler
 * ilk satırda, sekmeler altında ve düğmeler yalnız simge; yan çevrik telefonda hepsi tek satır, düğmeler yine simge (s. 162).
 * `sections`: ekranın bölümleri ("Seanslar | Yapay zekâ"), telefonda en üstte.
 *
 *   <ListToolbar tabs={<Tabs … />} search={<SearchField label={…} placeholder={…} value={…} onChangeText={…} />}
 *     actions={<ToolbarButton label={t("hasta.liste.sec")} icon={<ListChecks />} onPress={…} />} />
 */
import { ReactNode } from "react";
import { Platform, StyleSheet, TextInput, View } from "react-native";
import { Search } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { type Design, SIDE_BY_SIDE_MIN } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** Bundan dar içerikte yazılı düğmeler aramanın yanına sığmaz. */
export const TOOLBAR_COMPACT = 600;

/** Yan çevrik telefon: satır geniş ama ekran kısa → liste iki sütun, araç satırı tek satır (s. 162). */
export function useLandscapeList(): boolean {
  const { isLandscapePhone, contentWidth } = useResponsive();
  return isLandscapePhone && contentWidth >= TOOLBAR_COMPACT && contentWidth < SIDE_BY_SIDE_MIN;
}

export function ListToolbar({ sections, tabs, search, actions }: { sections?: ReactNode; tabs?: ReactNode; search?: ReactNode; actions?: ReactNode }) {
  const s = useDesignStyles(createStyles);
  const compact = useResponsive().contentWidth < TOOLBAR_COMPACT;
  if (!compact) return <View style={[s.row, s.wrap]}>{sections}{tabs}{search}{actions}</View>;
  return (
    <View style={s.stack}>
      {sections}
      {search || actions ? <View style={s.row}>{search}{actions}</View> : null}
      {tabs}
    </View>
  );
}

const NO_BROWSER_RING = Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null;

export function SearchField({ label, placeholder, value, onChangeText, testID }: {
  label: string; placeholder: string; value: string; onChangeText: (text: string) => void; testID?: string;
}) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.search}>
      <Search color={colors.textTertiary} size={s.icon.width} />
      <TextInput
        style={[s.input, NO_BROWSER_RING]}
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        value={value}
        onChangeText={onChangeText}
        testID={testID}
      />
    </View>
  );
}

/** Yazılı düğme; telefonda aynı iş yalnız simgeyle (adını ekran okuyucu söyler). */
export function ToolbarButton({ label, accessibilityLabel, icon, primary, onPress, disabled, expanded, testID }: {
  label: string; accessibilityLabel?: string; icon: ReactNode; primary?: boolean; onPress: () => void; disabled?: boolean; expanded?: boolean; testID?: string;
}) {
  const s = useDesignStyles(createStyles);
  const landscape = useLandscapeList();
  const compact = useResponsive().contentWidth < TOOLBAR_COMPACT || landscape;
  if (!compact) {
    return (
      <Button label={label} accessibilityLabel={accessibilityLabel} icon={icon} variant="secondary" onPress={onPress} disabled={disabled} expanded={expanded} testID={testID} />
    );
  }
  return (
    <IconButton label={accessibilityLabel ?? label} onPress={onPress} disabled={disabled} expanded={expanded} style={[s.iconButton, primary && s.iconPrimary]} testID={testID}>
      {tintIcon(icon, primary ? colors.onAccent : colors.text, s.icon.width)}
    </IconButton>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    stack: { gap: d.space.md },
    row: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    wrap: { flexWrap: "wrap" },
    search: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 200,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: d.space.sm,
      minHeight: d.control.input,
      paddingHorizontal: d.space.md,
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.control,
      backgroundColor: colors.background,
    },
    icon: { width: d.control.icon },
    input: { flex: 1, minWidth: 0, minHeight: d.control.min, paddingVertical: d.space.xs, paddingHorizontal: 0, color: colors.text, fontSize: d.type.body },
    iconButton: { width: d.control.input, height: d.control.input, borderWidth: 1, borderColor: colors.controlLine, borderRadius: radius.control },
    iconPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  });

// Author: mertaygn, cglrgrkn
/**
 * Listenin araç satırı (tasarım s. 14, 35, 142, 143): kapsam sekmeleri · arama · düğmeler. Geniş ekranda tek satır; telefonda arama ile düğmeler
 * ilk satırda, sekmeler altında ve düğmeler yalnız simge; yan çevrik telefonda hepsi tek satır, düğmeler yine simge (s. 162).
 * `sections`: ekranın bölümleri ("Seanslar | Yapay zekâ"), telefonda en üstte.
 *
 *   <ListToolbar tabs={<Tabs … />} search={<SearchField label={…} placeholder={…} value={…} onChangeText={…} />}
 *     actions={<ToolbarButton label={t("hasta.liste.sec")} icon={<ListChecks />} onPress={…} />} />
 */
import { ReactNode, useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { Search } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { ExampleInput } from "@/components/ui/ExampleInput";
import { IconButton } from "@/components/ui/IconButton";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { LockedItem } from "@/hooks/useLock";
import { useResponsive } from "@/hooks/useResponsive";
import { type Design, SIDE_BY_SIDE_MIN } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** Bundan dar içerikte yazılı düğmeler aramanın yanına sığmaz. */
export const TOOLBAR_COMPACT = 600;
/** Bundan dar içerikte (320 px telefon) simge düğmelerinin yanında arama ezilir: arama kendi satırında. */
const TOOLBAR_NARROW = 300;

/** Yan çevrik telefon: satır geniş ama ekran kısa → liste iki sütun, araç satırı tek satır (s. 162). */
export function useLandscapeList(): boolean {
  const { isLandscapePhone, contentWidth } = useResponsive();
  return isLandscapePhone && contentWidth >= TOOLBAR_COMPACT && contentWidth < SIDE_BY_SIDE_MIN;
}

export function ListToolbar({ sections, tabs, search, actions }: { sections?: ReactNode; tabs?: ReactNode; search?: ReactNode; actions?: ReactNode }) {
  const s = useDesignStyles(createStyles);
  const { contentWidth } = useResponsive();
  if (contentWidth >= TOOLBAR_COMPACT) return <View style={[s.row, s.wrap]}>{sections}{tabs}{search}{actions}</View>;
  return (
    <View style={s.stack}>
      {sections}
      {contentWidth < TOOLBAR_NARROW && search && actions ? (
        <>
          <View style={s.row}>{search}</View>
          <View style={s.row}>{actions}</View>
        </>
      ) : search || actions ? <View style={s.row}>{search}{actions}</View> : null}
      {tabs}
    </View>
  );
}

/** Bir harfin yazı boyuna göre ortalama eni. */
const CHARACTER_WIDTH = 0.5;

const NO_BROWSER_RING = Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null;

/** Yer tutucu kutuya sığmıyorsa (telefon, büyütülmüş yazı) yarım yazılmaz, "Ara…" yazar; neyin arandığını ekran okuyucuya `label` söyler. */
export function SearchField({ label, placeholder, value, onChangeText, testID }: {
  label: string; placeholder: string; value: string; onChangeText: (text: string) => void; testID?: string;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const d = useDesign();
  const { fontScale } = useWindowDimensions();
  const oneRow = useResponsive().contentWidth < TOOLBAR_COMPACT;
  const [width, setWidth] = useState<number | null>(null);
  const room = width === null ? null : width - d.control.icon - d.space.sm - 2 * d.space.md;
  const fits = room === null ? !d.phone : placeholder.length * d.type.body * fontScale * CHARACTER_WIDTH <= room; // ölçülene dek (bir kare) telefonda kısası
  return (
    <View style={[s.search, oneRow && s.searchInRow]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Search color={colors.textTertiary} size={s.icon.width} />
      <ExampleInput
        style={[s.input, NO_BROWSER_RING]}
        accessibilityLabel={label}
        placeholder={fits ? placeholder : t("hasta.kapi.araYer")}
        value={value}
        onChangeText={onChangeText}
        testID={testID}
      />
    </View>
  );
}

/** Yazılı düğme; telefonda aynı iş yalnız simgeyle (adını ekran okuyucu söyler). */
export function ToolbarButton({ label, accessibilityLabel, icon, primary, onPress, disabled, locked, expanded, testID }: {
  label: string; accessibilityLabel?: string; icon: ReactNode; primary?: boolean; onPress: () => void; disabled?: boolean; locked?: LockedItem | null; expanded?: boolean; testID?: string;
}) {
  const s = useDesignStyles(createStyles);
  const landscape = useLandscapeList();
  const compact = useResponsive().contentWidth < TOOLBAR_COMPACT || landscape;
  if (!compact) {
    return (
      <Button label={label} accessibilityLabel={accessibilityLabel} icon={icon} variant="secondary" onPress={onPress} disabled={disabled} locked={locked} expanded={expanded} testID={testID} />
    );
  }
  const filled = primary && !locked;
  return (
    <IconButton label={accessibilityLabel ?? label} onPress={onPress} disabled={disabled} locked={locked} expanded={expanded} style={[s.iconButton, filled && s.iconPrimary]} testID={testID}>
      {tintIcon(icon, filled ? colors.onAccent : colors.text, s.icon.width)}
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
      minWidth: 160, // sarabilen çubukta (tablet) arama kutusu bundan dar kalacaksa düğmeler alta iner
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
    searchInRow: { minWidth: 96 }, // telefonun tek satırı sarmaz: kutu daralır, düğmeler ekranın kenar payını aşmaz
    icon: { width: d.control.icon },
    input: { flex: 1, minWidth: 0, minHeight: d.control.min, paddingVertical: d.space.xs, paddingHorizontal: 0, color: colors.text, fontSize: d.type.body },
    iconButton: { width: d.control.input, height: d.control.input, borderWidth: 1, borderColor: colors.controlLine, borderRadius: radius.control },
    iconPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  });

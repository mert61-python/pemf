// Author: mertaygn, cglrgrkn
/**
 * Telefonda listenin süzgeci (tasarım s. 143): kapsam ve tür seçenekleri aramanın yanındaki tek düğmenin menüsünde durur, listenin önünde satır
 * tutmaz. Varsayılandan farklı seçim gizli kalmaz: `FilterChip` olarak listenin üstünde yazar, dokununca kalkar.
 */
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { EllipsisVertical, ListFilter, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { ActionMenu, type MenuAction } from "@/components/ui/ActionMenu";
import { IconButton } from "@/components/ui/IconButton";
import { ToolbarButton } from "@/components/ui/ListToolbar";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** `more`: süzgeçle birlikte listenin öteki işleri de bu menüdeyse düğme "⋮" olur; adı budur (hayvan sahibi, s. 121). */
export function FilterMenu({ items, more, testID }: { items: MenuAction[]; more?: string; testID: string }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const button = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const label = more ?? t("kabuk.suzgec.ad");
  const trigger = { label, onPress: () => setOpen(true), expanded: open, testID };
  return (
    <View ref={button} collapsable={false}>
      {more ? <IconButton {...trigger}><EllipsisVertical color={colors.text} size={s.icon.width} /></IconButton> : <ToolbarButton {...trigger} icon={<ListFilter />} />}
      <ActionMenu visible={open} onClose={() => setOpen(false)} anchor={button} title={label} items={items} testID={`${testID}-menu`} />
    </View>
  );
}

/** Etkin süzgeç: ne süzüldüğü yazar, bütünü kaldırma düğmesidir. */
export function FilterChip({ label, accessibilityLabel, onRemove, testID }: { label: string; accessibilityLabel?: string; onRemove: () => void; testID?: string }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  return (
    <Pressable style={s.chip} onPress={onRemove} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? t("kabuk.suzgec.kaldir", { ad: label })} testID={testID}>
      <Text style={s.label} numberOfLines={1}>{label}</Text>
      <X color={colors.accent} size={s.icon.width} />
    </Pressable>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    chip: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: d.space.sm,
      maxWidth: "100%",
      minHeight: d.control.min,
      paddingHorizontal: d.space.md,
      borderWidth: 1,
      borderColor: colors.accent,
      borderRadius: radius.control,
      backgroundColor: colors.accentSoft,
    },
    label: { flexShrink: 1, color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    icon: { width: d.control.icon },
  });

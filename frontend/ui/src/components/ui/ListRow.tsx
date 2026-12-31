// Author: mertaygn, cglrgrkn
/**
 * Liste satırı — hasta, örnek, seans, sonuç, telefon… hep AYNI satır (tasarım s. 5).
 *
 *   <Panel title="Son hastalar" flush>
 *     <List>
 *       <ListRow title="Boncuk" subtitle="Kedi · Tekir" icon={<Cat />} selected onPress={…} trailing={<Button variant="secondary" label="Seans" … />} />
 *     </List>
 *   </Panel>
 *
 * Satıra basış ile sağdaki düğme AYRI hedeftir (düğme içinde düğme olmaz). Yer daralınca sağdaki düğme alta iner, ad kesilmez.
 * Seçim kipinde `checked` verilir: satırın BÜTÜNÜ onay kutusudur, başına kutu gelir. Ayrıntısı kendi altında açılan satır `expanded` alır.
 * Uzun listede `FlatList` + `ItemSeparatorComponent={ListDivider}`. Yüklenirken `ListSkeleton`: dönen simge değil, gelecek satırların yeri.
 */
import { Children, Fragment, ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Check, ChevronDown, ChevronRight, Lock } from "lucide-react-native";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import { useLargeText } from "@/hooks/useLargeText";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors, radius } from "@/theme/tokens";

/** Çocuk satırların arasına bölme çizgisi koyar. */
export function List({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View testID={testID}>
      {Children.toArray(children).map((row, i) => (
        <Fragment key={i}>
          {i > 0 ? <ListDivider /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

export function ListDivider() {
  const s = useDesignStyles(createStyles);
  return <View style={s.divider} />;
}

export interface ListRowProps {
  title: string;
  subtitle?: string;
  /** Yuvarlak yuvadaki çizgi simge. */
  icon?: ReactNode;
  /** Yuva yerine: fotoğraf, onay kutusu. */
  leading?: ReactNode;
  /** Ad ile sağ düğme arası: rozet, tarih, süre sütunları. */
  meta?: ReactNode;
  /** Satırdan AYRI hedef: düğme, menü. */
  trailing?: ReactNode;
  /** Bölünmesi istenmeyen uzun ad (e-posta adresi): yer önce adındır, sığmazsa `trailing`, yetmezse `meta` alt satıra iner. Yazısı büyütülmüş
   *  telefonda `meta` taşıyan her satır böyledir; yoksa tarihin yanında ada bir harflik yer kalıyordu. */
  longTitle?: boolean;
  /** Satır başka bir sayfa açıyor. */
  chevron?: boolean;
  selected?: boolean;
  /** Seçim kipi: verilirse satır onay kutusu olur (işaretli / işaretsiz). */
  checked?: boolean;
  /** Ayrıntısı satırın altında açılıyor: açık mı? */
  expanded?: boolean;
  /** Şimdi açılamaz: soluklaşmaz, yazısı ikincil renge döner. Nedeni listenin üstünde yazar. */
  disabled?: boolean;
  /** Bu hesapta kapalı satır: ad ikincil renkte, okun yerinde kilit. Basınca ne olacağını `onPress` belirler. */
  locked?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}

export function ListRow({
  title, subtitle, icon, leading, meta, trailing, longTitle, chevron, checked, expanded, selected = checked ?? expanded ?? false, disabled, locked, onPress, accessibilityLabel, accessibilityHint, testID,
}: ListRowProps) {
  const s = useDesignStyles(createStyles);
  const large = useLargeText();
  const nameFirst = longTitle || (large && !!meta);
  const Chevron = locked ? Lock : expanded ? ChevronDown : ChevronRight;
  const state = checked !== undefined ? { checked } : expanded !== undefined ? { expanded } : { selected };
  const text = (
    <View style={[s.text, nameFirst ? s.fromContent : s.fill]}>
      <Text style={[s.title, (locked || (disabled && !selected)) && s.titleDisabled]}>{title}</Text>
      {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
    </View>
  );
  const content = (
    <>
      {checked === undefined ? null : (
        <View style={[s.box, checked && s.boxChecked]}>{checked ? <Check color={colors.onAccent} size={s.boxIcon.width} strokeWidth={3} /> : null}</View>
      )}
      {leading ?? (icon ? (
        <View style={[s.slot, selected && s.slotSelected]}>{tintIcon(icon, colors.textSecondary, s.slotIcon.width)}</View>
      ) : null)}
      {nameFirst ? <View style={[s.fromContent, s.wrap]}>{text}{meta}</View> : <>{text}{meta}</>}
      {chevron || locked ? <Chevron color={colors.textTertiary} size={s.slotIcon.width} /> : null}
    </>
  );
  return (
    <View style={[s.row, selected && s.rowSelected]}>
      {selected ? <View style={s.marker} pointerEvents="none" /> : null}
      {onPress ? (
        <Pressable
          style={[s.main, nameFirst ? s.fromContent : s.fill]}
          onPress={onPress}
          disabled={disabled}
          accessibilityRole={checked === undefined ? "button" : "checkbox"}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={accessibilityHint}
          accessibilityState={{ ...state, disabled }}
          aria-current={"selected" in state && selected ? "true" : undefined}
          testID={testID}
        >
          {content}
        </Pressable>
      ) : (
        <View style={[s.main, nameFirst ? s.fromContent : s.fill]} accessibilityLabel={accessibilityLabel} testID={testID}>{content}</View>
      )}
      {trailing}
    </View>
  );
}

/** Listeyi bölen başlık şeridi: gün, tür. */
export function ListGroupHeader({ title, testID }: { title: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return <Text style={s.group} accessibilityRole="header" testID={testID}>{title}</Text>;
}

/** Beklerken gelecek satırların yeri. Hareketsizdir (SHP-17: sonsuz nabız yok); ekran okuyucu `label`ı duyar. */
export function ListSkeleton({ rows = 3, label, testID }: { rows?: number; label: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} testID={testID}>
      <List>
        {Array.from({ length: rows }, (_, i) => (
          <View key={i} style={[s.row, s.main, s.fill]}>
            <View style={s.slot} />
            <View style={[s.text, s.fill]}>
              <View style={[s.bar, i % 2 ? s.barShort : null]} />
              <View style={s.barThin} />
            </View>
          </View>
        ))}
      </List>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    divider: { height: 1, backgroundColor: colors.line },
    row: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      alignContent: "center",
      gap: d.space.md,
      minHeight: d.control.row,
      paddingVertical: d.space.sm,
      paddingHorizontal: d.layout.pad,
    },
    rowSelected: { backgroundColor: colors.surfaceSelected },
    marker: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.accent },
    // Ad 160 px'in altına sıkışacaksa `trailing` alt satıra iner.
    main: { minWidth: 160, minHeight: d.control.min, flexDirection: "row", alignItems: "center", gap: d.space.md },
    fill: { flex: 1 },
    // Eni içeriğinden gelir (`fill` ile birlikte verilmez): sığmayan komşusu alt satıra iner, içerik ancak tek başına sığmazsa daralır.
    fromContent: fillWrapRow(),
    wrap: { flexShrink: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: d.space.md, rowGap: d.space.xs },
    slot: {
      width: d.control.slot,
      height: d.control.slot,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceSelected,
      alignItems: "center",
      justifyContent: "center",
    },
    box: {
      width: d.control.icon + 3,
      height: d.control.icon + 3,
      borderRadius: 4,
      borderWidth: 2,
      borderColor: colors.controlLine,
      alignItems: "center",
      justifyContent: "center",
    },
    boxChecked: { backgroundColor: colors.accent, borderColor: colors.accent },
    boxIcon: { width: d.type.small + 1 },
    slotSelected: { backgroundColor: colors.surface },
    slotIcon: { width: d.control.icon + 3 },
    text: { minWidth: 0, gap: 2 },
    title: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    titleDisabled: { color: colors.textSecondary },
    subtitle: { color: colors.textSecondary, fontSize: d.type.small },
    group: {
      color: colors.textSecondary,
      fontSize: d.type.small,
      fontWeight: "600",
      paddingTop: d.space.md,
      paddingBottom: d.space.sm,
      paddingHorizontal: d.layout.pad,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
    },
    bar: { height: d.space.md, width: "28%", borderRadius: 4, backgroundColor: colors.surfaceSelected, marginBottom: d.space.xs },
    barShort: { width: "20%" },
    barThin: { height: d.space.sm, width: "42%", borderRadius: 4, backgroundColor: colors.surfaceSelected },
  });

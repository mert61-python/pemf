// Author: mertaygn, cglrgrkn
/**
 * Panel + Section — ekranın iki kabı (tasarım s. 5).
 *
 *   <Panel title="Son hastalar" action={<Button variant="link" label="Tümü" … />} flush>   // flush: gövde dolgusu yok (liste)
 *   <Panel title="Doz" footer={<Button label="Kaydet" … />}>…</Panel>
 *   <Section title="Bobin seçimi" hint="Kabin sensörü 3. bobinin altında">…</Section>        // panelin İÇİNDEKİ bölüm: çerçevesiz
 *
 *   <Page sideFirst side={<Panel title="Hasta Düzenle" onClose={…} footer={…}>…</Panel>}>…</Page>                          // sağda açılan form
 *
 * Panel içinde panel / kart kullanılmaz; alt bölüm `Section`dır.
 */
import { ReactNode } from "react";
import { Platform, StyleProp, StyleSheet, Text, View, ViewStyle } from "react-native";
import { CloseButton } from "@/components/ui/CloseButton";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors, radius } from "@/theme/tokens";

export interface PanelProps {
  title?: string;
  icon?: ReactNode;
  /** Başlık şeridinin sağı. */
  action?: ReactNode;
  /** `action` tek simgedir ("⋮"): başlık uzunsa simge alt satıra inmez, başlık kendi yerinde iki satıra iner. */
  actionInline?: boolean;
  /** Verilirse başlıkta X çizilir. */
  onClose?: () => void;
  /** Alt şerit: düğmeler. */
  footer?: ReactNode;
  /** Uzun form: içerik ekrana sığmayınca alt şerit görünen alanın dibinde kalır. Telefonda panelin sonunda durur: dipte alt menü var, şerit onun arkasında kalırdı. */
  pinFooter?: boolean;
  /** Gövde dolgusuz: içinde `List` ya da görüntü varsa. */
  flush?: boolean;
  children?: ReactNode;
  /** Yalnız yerleşim (flex, genişlik); renk / köşe / dolgu verilmez. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Panel({ title, icon, action, actionInline, onClose, footer, pinFooter, flush, children, style, testID }: PanelProps) {
  const s = useDesignStyles(createStyles);
  const { phone } = useDesign();
  return (
    <View style={[s.panel, flush && (pinFooter && CLIP_PINNED ? CLIP_PINNED : s.clip), style]} testID={testID}>
      {title || action || onClose ? (
        <View style={s.header}>
          {icon ? tintIcon(icon, colors.textSecondary, s.iconBox.width) : null}
          <Text style={[s.title, actionInline && s.titleBesideIcon]} accessibilityRole="header">{title}</Text>
          {action ? <View style={s.action}>{action}</View> : null}
          {onClose ? <CloseButton onPress={onClose} testID={testID ? `${testID}-close` : undefined} /> : null}
        </View>
      ) : null}
      <View style={flush ? null : s.body}>{children}</View>
      {footer ? <View style={[s.footer, pinFooter && !phone && PINNED]}>{footer}</View> : null}
    </View>
  );
}

/** Gölge, içerik şeridin altında sürerken panelin alt kenarını çizer; en dipte panelin kendi kenarının üstüne düşer. */
const PINNED = Platform.OS === "web"
  ? ({ position: "sticky", bottom: 1, zIndex: 1, backgroundColor: colors.surface, boxShadow: `0 1px 0 ${colors.line}`, borderBottomLeftRadius: radius.panel, borderBottomRightRadius: radius.panel } as unknown as ViewStyle)
  : null;

/** `hidden` paneli kaydırma kabı yapar: şerit ekranın değil panelin dibine yapışır, uzun listenin altında kalırdı (2.4.5 #36). */
const CLIP_PINNED = Platform.OS === "web" ? ({ overflow: "clip" } as unknown as ViewStyle) : null;

export interface SectionProps {
  title: string;
  hint?: string;
  action?: ReactNode;
  children?: ReactNode;
  testID?: string;
}

export function Section({ title, hint, action, children, testID }: SectionProps) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.section} testID={testID}>
      <View style={s.sectionHeader}>
        <Text style={s.sectionTitle} accessibilityRole="header">{title}</Text>
        {action}
      </View>
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
      {children}
    </View>
  );
}

const barHeight = (d: Design) => (d.phone ? 50 : d.control.min + d.space.md);

const createStyles = (d: Design) =>
  StyleSheet.create({
    panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.panel, minWidth: 0 },
    // Kenara dayanan satır / görüntü köşeyi taşmasın.
    clip: { overflow: "hidden" },
    header: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      alignContent: "center", // tek satırlık başlık, sarabilen şeritte üste yapışmasın
      columnGap: d.space.md,
      rowGap: 0, // iki satıra inince arayı ve kenar payını başlığın dolgusu ile `action` boyu verir (GK6 YENİ-A13)
      minHeight: barHeight(d),
      paddingVertical: d.space.xs,
      paddingHorizontal: d.layout.pad,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
    },
    iconBox: { width: d.control.icon },
    title: { flexGrow: 1, flexShrink: 1, minWidth: 0, paddingVertical: d.space.sm, color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    titleBesideIcon: { flexBasis: 0 },
    action: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", alignContent: "center", gap: d.space.md, flexShrink: 1, maxWidth: "100%", minHeight: barHeight(d) - 2 * d.space.xs - 1 },
    body: { padding: d.layout.pad, gap: d.space.lg },
    footer: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: d.space.md,
      paddingVertical: d.space.lg,
      paddingHorizontal: d.layout.pad,
      borderTopWidth: 1,
      borderTopColor: colors.line,
    },
    section: { gap: d.space.md, minWidth: 0 },
    sectionHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    sectionTitle: { ...fillWrapRow(), color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    hint: { color: colors.textSecondary, fontSize: d.type.small },
  });

// Author: mertaygn, cglrgrkn
/**
 * ModuleWorkspace — yapay zekâ modüllerinin ortak düzeni (tasarım s. 43–59, 96–107, telefon s. 145).
 *
 *   ┌ açıklama ……………… [Dosya seç] [Değerlendir] ┐  ┌ Sonuç / İpuçları ┐
 *   │ seçenekler (yara yönü, objektif …)          │  │                  │
 *   │ görüntü ya da boş alan                      │  │                  │
 *   │ alt şerit (ısı haritası onayı, ölçü kutusu) │  │                  │
 *   └─────────────────────────────────────────────┘  └──────────────────┘
 *
 * Geniş ekranda düğmeler başlık şeridinde; telefonda görüntünün ALTINDA, sığanlar yan yana (başparmağın yanında; yazı büyüyünce alt alta). Tek sütunda sonuç gelince
 * (`resultFirst`) yan sütun ÜSTE çıkar: cevap kaydırmadan görünür. Hangi düğmenin sarı olduğuna modül karar verir — ekranda bir tane.
 */
import { Children, Fragment, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ArrowRight, type LucideIcon } from "lucide-react-native";
import type { MenuAction } from "@/components/ui/ActionMenu";
import { Button, type ButtonProps } from "@/components/ui/Button";
import { MenuButton } from "@/components/ui/MenuButton";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useGaleriYuksekligi } from "@/hooks/useStageHeight";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** `menu`: birkaç iş tek düğmede (`MenuButton`). */
export type ModuleAction = ButtonProps & { menu?: MenuAction[] };
const drawAction = ({ menu, ...a }: ModuleAction) => (menu ? <MenuButton {...a} menu={menu} /> : <Button {...a} />);

export interface ModuleWorkspaceProps {
  /** Modülün tek cümlesi. */
  description?: string;
  /** Sırasıyla düğmeler; `false` olan çizilmez. */
  actions?: (ModuleAction | false | null | undefined)[];
  /** Düğmeler geniş ekranda da görüntünün altında (Kedim: başlık şeridi yok). */
  actionsBelow?: boolean;
  /** Görüntüden ÖNCE seçilenler. */
  controls?: ReactNode;
  /** Görüntü, boş alan ya da form. */
  children: ReactNode;
  /** Görüntünün altındaki şeritler. */
  footer?: ReactNode;
  /** Sol panelin altında duran öteki paneller. */
  below?: ReactNode;
  /** Sağ sütun. */
  side: ReactNode;
  resultFirst?: boolean;
  testID?: string;
}

export function ModuleWorkspace({ description, actions = [], actionsBelow, controls, children, footer, below, side, resultFirst, testID }: ModuleWorkspaceProps) {
  const s = useDesignStyles(createStyles);
  const { phone } = useDesign();
  const under = phone || actionsBelow;
  const shown = actions.filter((a): a is ModuleAction => !!a);
  const buttons = shown.length ? (
    <View style={s.actions}>
      {shown.map((a) => (under
        ? <View key={a.testID ?? a.label} style={s.actionCell}>{drawAction({ ...a, size: "lg", block: true })}</View>
        : <Fragment key={a.testID ?? a.label}>{drawAction(a)}</Fragment>))}
    </View>
  ) : null;
  return (
    <Page side={side} sideFirst={resultFirst} testID={testID}>
      <View style={s.panel}>
        {description || (buttons && !under) ? (
          <View style={[s.header, !under && s.headerWithActions]}>
            <Text style={s.description}>{description}</Text>
            {under ? null : buttons}
          </View>
        ) : null}
        {controls ? <View style={s.strip}>{controls}</View> : null}
        <View style={s.stage}>
          {children}
          {under ? buttons : null}
        </View>
        {Children.toArray(footer).map((strip, i) => <View key={i} style={s.footer}>{strip}</View>)}
      </View>
      {below}
    </Page>
  );
}

export interface EmptyStageProps {
  icon: LucideIcon;
  /** Yoksa açıklama düğmelerin altına iner (Kedim: simge → düğme → ne olacağı). */
  title?: string;
  hint: string;
  /** Alanın içindeki düğmeler (ses kaydı, ev sahibinde kamera). */
  children?: ReactNode;
  testID?: string;
}

/** Görüntü seçilmeden önceki yer: ne eksik, ne yapılacak. Yüksekliği gelecek görüntününkiyle aynı mertebededir → sonuç gelince ekran zıplamaz.
 *  Telefonda düğmeler alanın ALTINDAYSA boyu yazısı kadardır: görüntü boyundayken kamera ve galeri düğmeleri ekranın dışında kalıyordu (2.4.5). */
export function EmptyStage({ icon: Icon, title, hint, children, testID }: EmptyStageProps) {
  const s = useDesignStyles(createStyles);
  const { phone, type } = useDesign();
  const height = Math.round(useGaleriYuksekligi() * (phone ? 0.72 : 0.9));
  return (
    <View style={[s.empty, phone && !children ? null : { minHeight: height }]} testID={testID}>
      <Icon color={colors.textTertiary} size={type.figure} strokeWidth={1.75} />
      {title ? (
        <View style={s.emptyText}>
          <Text style={s.emptyTitle}>{title}</Text>
          <Text style={s.emptyHint}>{hint}</Text>
        </View>
      ) : null}
      {children ? <View style={s.emptyActions}>{children}</View> : null}
      {title ? null : <Text style={s.emptyHint}>{hint}</Text>}
    </View>
  );
}

/** Yan sütundaki madde listesi: nasıl çekilir, ne gelir. */
export function TipsPanel({ title, items, testID }: { title: string; items: string[]; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <Panel title={title} testID={testID}>
      <View style={s.tips}>
        {items.map((item) => (
          <View key={item} style={s.tip}>
            <View style={s.dot} />
            <Text style={s.tipText}>{item}</Text>
          </View>
        ))}
      </View>
    </Panel>
  );
}

/** "Sıradaki adım: Fotoğraf hazır. Değerlendir'e basın …" */
export function NextStepPanel({ title, text, testID }: { title: string; text: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <Panel title={title} testID={testID}>
      <View style={s.next}>
        {tintIcon(<ArrowRight />, colors.accent, s.nextIcon.width)}
        <Text style={s.tipText}>{text}</Text>
      </View>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.panel, minWidth: 0, overflow: "hidden" },
    header: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: d.space.md,
      paddingVertical: d.space.md,
      paddingHorizontal: d.layout.pad,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
    },
    headerWithActions: { minHeight: d.control.main + d.space.md * 2 },
    description: { flexGrow: 1, flexShrink: 1, flexBasis: 200, color: colors.textSecondary, fontSize: d.type.body - 1, lineHeight: Math.round(d.type.body * 1.4) },
    // Sarı (52) ile çerçeveli (44) düğme yan yana aynı boyda durur.
    // Dört düğmeli modülde (petri, fantom) dar bilgisayar penceresi: satır kabına sığar, sığmayan düğme alta iner.
    actions: { flexDirection: "row", flexWrap: "wrap", flexShrink: 1, maxWidth: "100%", alignItems: "stretch", gap: d.space.sm },
    // Yan yana duranlar aynı boydadır (`lg`). Taban genişlik yazının kendisi: sığan düğmeler satırı paylaşır, sığmayan alta iner ve satırı doldurur.
    actionCell: { flexGrow: 1, flexShrink: 1, flexBasis: "auto" },
    strip: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md, paddingVertical: d.space.md, paddingHorizontal: d.layout.pad },
    stage: { padding: d.space.md, gap: d.space.md },
    footer: { gap: d.space.sm, paddingVertical: d.space.md, paddingHorizontal: d.layout.pad, borderTopWidth: 1, borderTopColor: colors.line },
    empty: {
      alignItems: "center",
      justifyContent: "center",
      gap: d.space.md,
      padding: d.space.lg,
      borderWidth: 1.5,
      borderStyle: "dashed",
      borderColor: colors.controlLine,
      borderRadius: radius.control,
      backgroundColor: colors.background,
    },
    emptyText: { alignItems: "center", gap: d.space.xs },
    emptyTitle: { color: colors.text, fontSize: d.type.body, fontWeight: "600", textAlign: "center" },
    emptyHint: { color: colors.textSecondary, fontSize: d.type.small, textAlign: "center" },
    emptyActions: { alignSelf: d.phone ? "stretch" : "center", flexDirection: d.phone ? "column" : "row", flexWrap: d.phone ? "nowrap" : "wrap", justifyContent: "center", gap: d.space.sm, marginTop: d.space.xs },
    tips: { gap: d.space.sm },
    tip: { flexDirection: "row", gap: d.space.sm },
    dot: { width: 4, height: 4, borderRadius: 2, marginTop: Math.round(d.type.body * 0.6), backgroundColor: colors.textTertiary },
    tipText: { flex: 1, color: colors.text, fontSize: d.type.body - 1, lineHeight: Math.round(d.type.body * 1.4) },
    next: { flexDirection: "row", gap: d.space.md },
    nextIcon: { width: d.control.icon },
  });

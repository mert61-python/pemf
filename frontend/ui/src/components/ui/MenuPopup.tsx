// Author: mertaygn, cglrgrkn
/**
 * MenuPopup — kabuğun açılan menüsü (profil, bildirimler, "Daha Fazla"): bilgisayarda düğmenin altında, sağ üstte; telefonda alttan yaprak.
 *
 *   <MenuPopup visible={open} onClose={close} title={t("kabuk.profil.degistir")}><MenuItem … /></MenuPopup>
 *
 * Telefon uygulamasında RN Modal ayrı penceredir ve kabuğun ACİL DURDUR'unu örter → her menü kendi çubuğunu çizer (`ModalEmergencyStop`,
 * DA-35). Çubuğun kapladığı yer menünün altında boş bırakılır, son satır altında kalmasın.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Lock, type LucideIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CloseButton } from "@/components/ui/CloseButton";
import { ModalEmergencyStop } from "@/components/ui/ModalEmergencyStop";
import { ModalToast } from "@/components/ui/ModalToast";
import { measureOwnStops, spaceBesideStops, type Box } from "@/components/ui/ownStops";
import { onBack, TapGuardLayer, useClosingWindow } from "@/components/ui/TapGuardLayer";
import { useWindowTurn } from "@/hooks/useWindowTurn";
import { useDesignStyles } from "@/hooks/useDesign";
import type { LockedItem } from "@/hooks/useLock";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export interface MenuPopupProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Başlık satırının altındaki düğmeler (bildirimler). */
  actions?: ReactNode;
  testID?: string;
}

export function MenuPopup({ visible, onClose, title, children, actions, testID }: MenuPopupProps) {
  const insets = useSafeAreaInsets();
  const { shellKind, width, height } = useResponsive();
  const s = useDesignStyles(createStyles);
  const [stopSpace, setStopSpace] = useState(0);
  const closing = useClosingWindow(visible);
  const turn = useWindowTurn(visible, closing);
  const sheet = shellKind === "bottom";
  // Bilgisayarda panel, ekranın kendi ACİL DURDUR'unun sağ yarısını örtüyordu → onun altından başlar.
  const edge = insets.right + s.topBar.paddingRight;
  const minRight = width - edge - s.card.maxWidth;
  const [stops, setStops] = useState<Box[]>([]);
  useEffect(() => {
    if (!visible || sheet) return undefined;
    let current = true;
    void measureOwnStops(minRight).then((found) => { if (current) setStops(found); });
    return () => { current = false; };
  }, [visible, sheet, minRight, height]);
  const { top, bottom } = spaceBesideStops(
    { top: insets.top + s.topBar.minHeight, bottom: height - insets.bottom - s.topBar.paddingBottom - stopSpace }, stops, s.topBar.paddingBottom,
  );
  return (
    <Modal visible={turn.visible} onDismiss={turn.onDismiss} transparent animationType={sheet ? "slide" : "fade"} onRequestClose={closing ? undefined : onBack(onClose)}>
      <TapGuardLayer closing={closing}>
        {/* dokunma-hedefi: muaf (perde — hedef değil, dışına dokununca kapanır) */}
        <Pressable style={[s.backdrop, sheet ? s.backdropSheet : { paddingTop: top, paddingRight: edge }]} onPress={onClose}>
          {/* dokunma-hedefi: muaf (kart — menünün içindeki boşluğa dokunmak kapatmaz) */}
          <Pressable
            onPress={() => {}}
            testID={testID}
            style={[
              s.card,
              !sheet && actions ? s.wideCard : null,
              sheet
                ? [s.sheet, { maxWidth: width, maxHeight: Math.round(height * 0.85), paddingBottom: insets.bottom + s.topBar.paddingBottom + stopSpace }]
                : { maxWidth: Math.min(s.card.maxWidth, width - 2 * s.topBar.paddingRight), maxHeight: bottom - top },
            ]}
          >
            <View style={s.header}>
              <Text style={sheet ? s.sheetTitle : actions ? s.panelTitle : s.title} accessibilityRole="header">{title}</Text>
              {!sheet ? actions : null}
              {sheet ? <CloseButton onPress={onClose} /> : null}
            </View>
            <ScrollView style={s.body} showsVerticalScrollIndicator={false}>{children}</ScrollView>
            {sheet && actions ? <View style={s.actions}>{actions}</View> : null}
          </Pressable>
        </Pressable>
      </TapGuardLayer>
      <ModalToast />
      <ModalEmergencyStop onHeight={setStopSpace} />
    </Modal>
  );
}

export interface MenuItemProps {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  selected?: boolean;
  /** Kapalı satır: nedeni adının yanında yazar, dokunuş almaz. */
  disabled?: boolean;
  /** Bu hesapta kapalı: gri + sağda kilit; basınca nedeni söylenir. */
  locked?: LockedItem | null;
  trailing?: ReactNode;
  accessibilityLabel?: string;
  /** Yalnız `false` olunca seçili / seçili değil bilgisi okunmaz (rota ya da seçenek olmayan satır). */
  selectable?: boolean;
  current?: boolean;
  testID?: string;
}

export function MenuItem({ label, icon: Icon, onPress, selected = false, disabled, locked, trailing, accessibilityLabel, selectable = false, current, testID }: MenuItemProps) {
  const s = useDesignStyles(createStyles);
  return (
    <Pressable
      onPress={locked ? locked.explain : onPress}
      disabled={disabled}
      style={[s.item, selected && s.itemSelected]}
      accessibilityRole="button"
      accessibilityLabel={locked ? locked.named(accessibilityLabel ?? label) : accessibilityLabel ?? label}
      accessibilityHint={locked?.text}
      accessibilityState={selectable ? { selected } : disabled === undefined ? undefined : { disabled }}
      aria-current={current ? "page" : undefined}
      testID={testID}
    >
      <Icon size={s.itemIcon.width} color={selected ? colors.accent : colors.textSecondary} />
      <Text style={[s.itemLabel, selected && s.itemLabelSelected, (disabled || locked) && s.itemLabelDisabled]}>{label}</Text>
      {locked ? <Lock size={s.itemIcon.width} color={colors.textTertiary} /> : trailing}
    </Pressable>
  );
}

export function MenuDivider() {
  const s = useDesignStyles(createStyles);
  return <View style={s.divider} />;
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    /** Üst çubuğun yüksekliği ve menünün kenar payları. */
    topBar: { minHeight: d.layout.topBar - d.space.xs, paddingRight: d.layout.edge, paddingBottom: d.space.md },
    backdrop: { flex: 1, alignItems: "flex-end" },
    backdropSheet: { justifyContent: "flex-end", alignItems: "stretch", backgroundColor: colors.scrim },
    card: {
      minWidth: d.layout.side - d.space.xxl * 4,
      maxWidth: d.layout.side,
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.controlLine,
      overflow: "hidden",
    },
    /** Düğmeli menü (bildirimler, tasarım s. 71): liste boşken de sağ sütun genişliğinde. */
    wideCard: { width: d.layout.side },
    sheet: { minWidth: 0, backgroundColor: colors.surface, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
    header: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.main, paddingLeft: d.space.lg, paddingRight: d.space.sm },
    title: { flex: 1, color: colors.textSecondary, fontSize: d.type.small, fontWeight: "600" },
    panelTitle: { flex: 1, color: colors.text, fontSize: d.type.section, fontWeight: "600" },
    sheetTitle: { flex: 1, color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    body: { flexShrink: 1, flexGrow: 0 },
    actions: { flexDirection: "row", gap: d.space.sm, paddingTop: d.space.md, paddingHorizontal: d.space.lg, borderTopWidth: 1, borderTopColor: colors.line },
    item: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.input, paddingVertical: d.space.xs, paddingHorizontal: d.space.lg },
    itemSelected: { backgroundColor: colors.surfaceSelected },
    itemIcon: { width: d.control.icon },
    itemLabel: { flex: 1, color: colors.text, fontSize: d.type.body },
    itemLabelSelected: { fontWeight: "600" },
    itemLabelDisabled: { color: colors.textTertiary },
    divider: { height: 1, backgroundColor: colors.line, marginVertical: d.space.xs },
  });
